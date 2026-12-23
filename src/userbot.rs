//! Telegram user client (MTProto): login and reading the configured sources.
//!
//! Privacy: the client only ever reads the chats named in `config.toml` (by polling their history).
//! The live update stream, which would carry every chat of the account, is dropped unread.

use crate::listing::{Listing, Photo as ListingPhoto};
use crate::session;
use anyhow::{Context, Result, anyhow, bail};
use grammers_client::session::storages::MemorySession;
use grammers_client::session::types::PeerRef;
use grammers_client::media::{Media, Photo};
use grammers_client::message::Message;
use grammers_client::client::PasswordToken;
use grammers_client::session::Session as _;
use grammers_client::{Client, InvocationError, SenderPool, tl};
use std::collections::HashMap;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;

pub struct Userbot {
    pub client: Client,
    session: Arc<MemorySession>,
    session_path: PathBuf,
    api_id: i32,
}

/// One chat we read: a channel or a bot's private chat with us.
pub struct Source {
    pub name: String,
    peer: PeerRef,
    pub is_channel: bool,
}

impl Userbot {
    pub fn connect(api_id: i32, session_path: PathBuf) -> Result<Self> {
        let session = Arc::new(session::load(&session_path)?);
        let SenderPool { runner, handle, .. } = SenderPool::new(Arc::clone(&session), api_id);
        tokio::spawn(runner.run());
        Ok(Userbot { client: Client::new(handle), session, session_path, api_id })
    }

    pub fn save(&self) -> Result<()> {
        session::save(&self.session, &self.session_path)
    }

    pub async fn ensure_authorized(&self) -> Result<()> {
        if !self.client.is_authorized().await? {
            bail!("Telegram user session missing or expired: run `telegram-lviv-flat-rent-bot login`");
        }
        Ok(())
    }

    /// Interactive login: phone, code from Telegram, 2FA password (hidden input).
    /// An empty code asks Telegram to resend it another way (usually SMS, then a call).
    /// Raw TL calls instead of `request_login_code`/`sign_in`: grammers keeps the code hash private,
    /// and `auth.resendCode` needs it.
    pub async fn login(&self, api_hash: &str) -> Result<()> {
        if self.client.is_authorized().await? {
            println!("Already logged in.");
            return self.save();
        }
        let phone = prompt("Phone (international format, e.g. +380...): ")?;
        let mut sent = self.send_code(&phone, api_hash).await?;
        loop {
            describe_sent(&sent);
            let code = prompt("Code (empty = resend another way): ")?;
            if code.is_empty() {
                let req = tl::functions::auth::ResendCode {
                    phone_number: phone.clone(),
                    phone_code_hash: sent.phone_code_hash.clone(),
                    reason: None,
                };
                sent = match self.client.invoke(&req).await? {
                    tl::enums::auth::SentCode::Code(c) => c,
                    _ => bail!("unexpected resendCode answer"),
                };
                continue;
            }
            let req = tl::functions::auth::SignIn {
                phone_number: phone.clone(),
                phone_code_hash: sent.phone_code_hash.clone(),
                phone_code: Some(code),
                email_verification: None,
            };
            match self.client.invoke(&req).await {
                Ok(tl::enums::auth::Authorization::Authorization(_)) => break,
                Ok(tl::enums::auth::Authorization::SignUpRequired(_)) => {
                    bail!("this phone has no Telegram account: sign up in the app first")
                }
                Err(e) if e.is("SESSION_PASSWORD_NEEDED") => {
                    let pw: tl::types::account::Password =
                        self.client.invoke(&tl::functions::account::GetPassword {}).await?.into();
                    let pt = PasswordToken::new(pw);
                    let hint = pt.hint().unwrap_or("none").to_string();
                    let pw = rpassword::prompt_password(format!("2FA password (hint: {hint}): "))?;
                    self.client.check_password(pt, pw.trim()).await.map_err(|e| anyhow!("{e}"))?;
                    break;
                }
                Err(e) if e.is("PHONE_CODE_INVALID") => println!("Invalid code, try again."),
                Err(e) => bail!("sign in: {e}"),
            }
        }
        self.save()?;
        println!("Logged in. Session saved to {}", self.session_path.display());
        Ok(())
    }

    /// `auth.sendCode`; on 303 (phone lives on another DC) switch home DC and retry, as grammers does.
    async fn send_code(&self, phone: &str, api_hash: &str) -> Result<tl::types::auth::SentCode> {
        let req = tl::functions::auth::SendCode {
            phone_number: phone.to_string(),
            api_id: self.api_id,
            api_hash: api_hash.to_string(),
            settings: tl::types::CodeSettings {
                allow_flashcall: false,
                current_number: false,
                allow_app_hash: false,
                allow_missed_call: false,
                allow_firebase: false,
                logout_tokens: None,
                token: None,
                app_sandbox: None,
                unknown_number: false,
            }
            .into(),
        };
        let res = match self.client.invoke(&req).await {
            Err(InvocationError::Rpc(e)) if e.code == 303 => {
                let dc = e.value.context("303 without DC id")? as i32;
                self.session.set_home_dc_id(dc).await?;
                self.client.invoke(&req).await?
            }
            r => r?,
        };
        match res {
            tl::enums::auth::SentCode::Code(c) => Ok(c),
            _ => bail!("unexpected sendCode answer"),
        }
    }

    pub async fn resolve(&self, name: &str, is_channel: bool) -> Result<Source> {
        let peer = self.client.resolve_username(name).await?.with_context(|| format!("@{name} not found"))?;
        let peer = peer.to_ref().await.map_err(|e| anyhow!("{e}"))?.with_context(|| format!("@{name}: no access hash"))?;
        Ok(Source { name: name.to_string(), peer, is_channel })
    }

    /// Messages newer than `after` (or at/after `since` if `after` is None), oldest first.
    /// When both are None (first run), returns the latest `first_run` ones.
    pub async fn fetch(
        &self,
        src: &Source,
        after: Option<i64>,
        since: Option<i64>,
        first_run: usize,
    ) -> Result<Vec<Listing>> {
        // Safety cap for long offline catch-ups so a stale state never loops forever.
        const MAX_CATCHUP_MESSAGES: usize = 2000;
        let mut it = self.client.iter_messages(src.peer).limit(MAX_CATCHUP_MESSAGES);
        let (mut out, mut albums) = (Vec::new(), Albums::default());
        while let Some(m) = it.next().await? {
            if let Some(a) = after {
                if i64::from(m.id()) <= a {
                    break;
                }
            } else if let Some(ts) = since {
                if m.date().as_second() < ts {
                    break;
                }
            } else if out.len() >= first_run {
                break;
            }
            out.extend(albums.take(src, &m));
        }
        out.reverse();
        Ok(out)
    }

    /// All incoming messages posted at or after `since` (unix seconds), oldest first.
    pub async fn fetch_since(&self, src: &Source, since: i64) -> Result<Vec<Listing>> {
        let mut it = self.client.iter_messages(src.peer);
        let (mut out, mut albums) = (Vec::new(), Albums::default());
        while let Some(m) = it.next().await? {
            if m.date().as_second() < since {
                break;
            }
            out.extend(albums.take(src, &m));
        }
        out.reverse();
        Ok(out)
    }

    /// Up to `max` newest incoming messages, newest first.
    pub async fn newest(&self, src: &Source, max: usize) -> Result<Vec<Listing>> {
        let mut it = self.client.iter_messages(src.peer).limit(max);
        let (mut out, mut albums) = (Vec::new(), Albums::default());
        while let Some(m) = it.next().await? {
            out.extend(albums.take(src, &m));
        }
        Ok(out)
    }

    /// Stream up to `max_messages` newest messages and stop immediately when `l.url` matches `target_url`.
    pub async fn find_by_url(&self, src: &Source, target_url: &str, max_messages: usize) -> Result<Option<Listing>> {
        let want = target_url.trim_end_matches('/');
        let mut it = self.client.iter_messages(src.peer).limit(max_messages);
        let mut albums = Albums::default();
        while let Some(m) = it.next().await? {
            if let Some(l) = albums.take(src, &m) {
                if l.url.trim_end_matches('/') == want {
                    return Ok(Some(l));
                }
            }
        }
        Ok(None)
    }

    /// Fetch one specific message by id (plus its album photos, if any).
    pub async fn fetch_by_id(&self, src: &Source, target_id: i64) -> Result<Option<Listing>> {
        let start = (target_id as i32).saturating_add(12);
        let mut it = self.client.iter_messages(src.peer).offset_id(start).limit(25);
        let mut albums = Albums::default();
        while let Some(m) = it.next().await? {
            let id = i64::from(m.id());
            if let Some(l) = albums.take(src, &m) {
                if l.id == target_id {
                    return Ok(Some(l));
                }
            }
            if id < target_id {
                break;
            }
        }
        Ok(None)
    }

    /// Photo bytes (largest size Telegram keeps, ~100-300 KB).
    pub async fn download(&self, photo: &Photo) -> Result<Vec<u8>> {
        let mut it = self.client.iter_download(photo);
        let mut bytes = Vec::new();
        while let Some(chunk) = it.next().await? {
            bytes.extend(chunk);
        }
        Ok(bytes)
    }
}

/// Photos collected per flat (up to full Telegram album of 10 for Gemini inspection; delivery sends up to 5).
pub const MAX_PHOTOS: usize = 10;

/// Telegram sends an album as one message per photo sharing a `grouped_id`; the caption sits on the
/// lowest id. Reading newest first, the bare photos come before their caption: park them until it arrives.
#[derive(Default)]
struct Albums(HashMap<i64, Vec<(i32, Photo)>>);

impl Albums {
    /// Listing for this message, or None if it is a bare album photo (kept for its caption) or our own.
    fn take(&mut self, src: &Source, m: &Message) -> Option<Listing> {
        // In a bot chat our own messages (commands) are outgoing; skip them.
        if m.outgoing() {
            return None;
        }
        let photo = match m.media() {
            Some(Media::Photo(p)) => Some(p),
            _ => None,
        };
        if let Some(g) = m.grouped_id().filter(|_| m.text().is_empty()) {
            if let Some(p) = photo {
                self.0.entry(g).or_default().push((m.id(), p));
            }
            // Skip bare album videos/documents without stealing buffered photos from the caption.
            return None;
        }
        let mut photos: Vec<(i32, Photo)> = photo.map(|p| (m.id(), p)).into_iter().collect();
        if let Some(g) = m.grouped_id() {
            photos.extend(self.0.remove(&g).unwrap_or_default());
        }
        photos.sort_by_key(|(id, _)| *id);
        Some(src.listing(m, photos.into_iter().map(|(_, p)| ListingPhoto::Telegram(p)).take(MAX_PHOTOS).collect()))
    }
}

impl Source {
    fn listing(&self, m: &Message, photos: Vec<ListingPhoto>) -> Listing {
        let url = if self.is_channel {
            format!("https://t.me/{}/{}", self.name, m.id())
        } else {
            // Bot chats have no public per-message link: use the listing's own link if the bot gives one.
            message_url(m).unwrap_or_else(|| format!("https://t.me/{}", self.name))
        };
        // Extract phone from any source (channels, Dom.ria via @homierentbot, or OLX text descriptions).
        let phone = crate::parse::phone(m.text());
        // Viktor runs the channel; the bot relays OLX / Dom.ria.
        let source = if self.is_channel { "⭐️ Viktor" } else { crate::listing::badge(&url, "🧢 OLX") };
        // The bot's text has no ad title; for OLX the title survives in the link. A street named only
        // there still counts; a street in the text wins.
        let place = match crate::zone::place(m.text()) {
            crate::zone::Place::Street(s) => Some(crate::zone::Place::Street(s)),
            _ => crate::zone::street_from_olx_url(&url).map(crate::zone::Place::Street),
        };
        Listing {
            id: m.id().into(),
            url,
            text: m.text().to_string(),
            photos,
            send_album: true,
            published_unix: Some(m.date().as_second()),
            phone,
            source,
            place,
            ..Default::default()
        }
    }
}

/// First URL of an inline button or a hidden text link.
fn message_url(m: &Message) -> Option<String> {
    use grammers_client::tl::enums::{
        InlineButtonType, KeyboardInlineButton, KeyboardInlineButtonRow, MessageEntity, ReplyMarkup,
    };
    if let Some(ReplyMarkup::ReplyInlineMarkup(k)) = m.reply_markup() {
        for KeyboardInlineButtonRow::Row(row) in k.rows {
            for KeyboardInlineButton::Button(b) in row.buttons {
                if let InlineButtonType::Url(u) = b.r#type {
                    return Some(u.url);
                }
            }
        }
    }
    m.fmt_entities()?.iter().find_map(|e| match e {
        MessageEntity::TextUrl(t) => Some(t.url.clone()),
        _ => None,
    })
}

fn prompt(msg: &str) -> Result<String> {
    print!("{msg}");
    std::io::stdout().flush()?;
    let mut line = String::new();
    std::io::stdin().read_line(&mut line)?;
    Ok(line.trim().to_string())
}

/// Tells where Telegram sent the login code.
fn describe_sent(sent: &tl::types::auth::SentCode) {
    use tl::enums::auth::SentCodeType as T;
    let how = match &sent.r#type {
        T::App(_) => "to your Telegram app (chat \"Telegram\" on a logged-in device)".to_string(),
        T::Sms(_) | T::SmsWord(_) | T::SmsPhrase(_) => "by SMS".to_string(),
        T::Call(_) => "by phone call".to_string(),
        T::FlashCall(_) | T::MissedCall(_) => "by missed call (code = last digits of caller)".to_string(),
        T::EmailCode(e) => format!("by email to {}", e.email_pattern),
        T::FragmentSms(f) => format!("via Fragment: {}", f.url),
        _ => "another way (not supported here)".to_string(),
    };
    println!("Code sent {how}.");
    if let Some(next) = &sent.next_type {
        let wait = sent.timeout.map(|t| format!(" after {t}s")).unwrap_or_default();
        println!("Empty code resends it as {next:?}{wait}.");
    }
}
