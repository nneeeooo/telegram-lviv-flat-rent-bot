//! Bot API notifier: sends text or a photo album to one chat.

use anyhow::{Result, bail};
use reqwest::multipart::{Form, Part};
use serde::Deserialize;
use serde_json::json;
use std::time::Duration;

pub struct Bot {
    http: reqwest::Client,
    base: String,
}

#[derive(Deserialize)]
struct Resp {
    ok: bool,
    description: Option<String>,
    parameters: Option<RespParams>,
    result: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct RespParams {
    retry_after: Option<u64>,
}

#[derive(Deserialize)]
struct UpdatesResp {
    ok: bool,
    result: Option<Vec<Update>>,
    description: Option<String>,
}

/// Incoming update; only text messages matter (commands).
#[derive(Deserialize)]
pub struct Update {
    pub update_id: i64,
    pub message: Option<Message>,
}

#[derive(Deserialize)]
pub struct Message {
    pub chat: Chat,
    pub text: Option<String>,
    pub reply_to_message: Option<ReplyMessage>,
}

#[derive(Deserialize)]
pub struct ReplyMessage {
    pub text: Option<String>,
    pub caption: Option<String>,
    pub reply_markup: Option<InlineKeyboard>,
}

#[derive(Deserialize)]
pub struct InlineKeyboard {
    #[serde(default)]
    pub inline_keyboard: Vec<Vec<InlineButton>>,
}

#[derive(Deserialize)]
pub struct InlineButton {
    pub url: Option<String>,
}

#[derive(Deserialize)]
pub struct Chat {
    pub id: i64,
}

/// A photo to send: uploaded bytes, or a public URL Telegram fetches itself.
pub enum PhotoData {
    Bytes(Vec<u8>),
    Url(String),
}

enum Body<'a> {
    Json(serde_json::Value),
    /// Rebuilt per attempt: a multipart form can be sent only once.
    Photos { chat: i64, caption: &'a str, photos: &'a [PhotoData] },
}

impl Bot {
    pub fn new(token: &str) -> Self {
        let http = reqwest::Client::builder().timeout(Duration::from_secs(60)).build().expect("http client");
        Bot { http, base: format!("https://api.telegram.org/bot{token}") }
    }

    /// Text message; Telegram shows the link preview of the first URL.
    pub async fn send(&self, chat: i64, text: &str) -> Result<()> {
        self.call("sendMessage", Body::Json(json!({"chat_id": chat, "text": text}))).await.map(|_| ())
    }

    /// Text message with a single row of inline URL buttons and link preview disabled.
    pub async fn send_buttons(&self, chat: i64, text: &str, buttons: &[(String, String)]) -> Result<()> {
        let mut payload = json!({
            "chat_id": chat,
            "text": text,
            "disable_web_page_preview": true
        });
        if !buttons.is_empty() {
            let row: Vec<_> = buttons.iter().map(|(label, url)| json!({"text": label, "url": url})).collect();
            payload["reply_markup"] = json!({"inline_keyboard": [row]});
        }
        self.call("sendMessage", Body::Json(payload)).await.map(|_| ())
    }

    /// Send a text message and return its `message_id` (for live progress edits).
    pub async fn send_id(&self, chat: i64, text: &str) -> Result<i64> {
        let res = self.call("sendMessage", Body::Json(json!({"chat_id": chat, "text": text}))).await?;
        res.and_then(|v| v["message_id"].as_i64())
            .ok_or_else(|| anyhow::anyhow!("sendMessage: missing message_id"))
    }

    pub async fn edit(&self, chat: i64, msg_id: i64, text: &str) -> Result<()> {
        self.call("editMessageText", Body::Json(json!({"chat_id": chat, "message_id": msg_id, "text": text})))
            .await
            .map(|_| ())
    }

    pub async fn delete(&self, chat: i64, msg_id: i64) -> Result<()> {
        self.call("deleteMessage", Body::Json(json!({"chat_id": chat, "message_id": msg_id})))
            .await
            .map(|_| ())
    }

    /// Command menu shown by Telegram's menu button.
    pub async fn set_commands(&self, cmds: &[(&str, &str)]) -> Result<()> {
        let list: Vec<serde_json::Value> = cmds.iter().map(|(c, d)| json!({"command": c, "description": d})).collect();
        self.call("setMyCommands", Body::Json(json!({"commands": list}))).await.map(|_| ())
    }

    /// Long-poll for messages sent to the bot (waits up to 50 s; the HTTP timeout is 60 s).
    pub async fn updates(&self, offset: i64) -> Result<Vec<Update>> {
        let r: UpdatesResp = self
            .http
            .post(format!("{}/getUpdates", self.base))
            .json(&json!({"offset": offset, "timeout": 50, "allowed_updates": ["message"]}))
            .send()
            .await?
            .json()
            .await?;
        match (r.ok, r.result) {
            (true, Some(u)) => Ok(u),
            _ => bail!("getUpdates: {}", r.description.unwrap_or_default()),
        }
    }

    /// One photo or an album (2..=10) with `caption` under it.
    pub async fn send_photos(&self, chat: i64, caption: &str, photos: &[PhotoData]) -> Result<()> {
        let method = if photos.len() == 1 { "sendPhoto" } else { "sendMediaGroup" };
        self.call(method, Body::Photos { chat, caption, photos }).await.map(|_| ())
    }

    /// Single photo with caption + inline URL buttons (Telegram only supports reply_markup on 1 photo, not albums).
    pub async fn send_photo_buttons(
        &self,
        chat: i64,
        caption: &str,
        photo: &PhotoData,
        buttons: &[(String, String)],
    ) -> Result<()> {
        let mut form = photo_form(chat, caption, std::slice::from_ref(photo));
        if !buttons.is_empty() {
            let row: Vec<_> = buttons.iter().map(|(label, url)| json!({"text": label, "url": url})).collect();
            form = form.text("reply_markup", json!({"inline_keyboard": [row]}).to_string());
        }
        let r: Resp = self
            .http
            .post(format!("{}/sendPhoto", self.base))
            .multipart(form)
            .send()
            .await?
            .json()
            .await?;
        if r.ok {
            Ok(())
        } else {
            bail!("sendPhoto: {}", r.description.unwrap_or_default())
        }
    }

    /// POST a method; on 429 waits `retry_after` once and retries.
    async fn call(&self, method: &str, body: Body<'_>) -> Result<Option<serde_json::Value>> {
        for _ in 0..2 {
            let req = self.http.post(format!("{}/{method}", self.base));
            let req = match &body {
                Body::Json(v) => req.json(v),
                Body::Photos { chat, caption, photos } => req.multipart(photo_form(*chat, caption, photos)),
            };
            let r: Resp = req.send().await?.json().await?;
            if r.ok {
                return Ok(r.result);
            }
            match r.parameters.and_then(|p| p.retry_after) {
                Some(s) => tokio::time::sleep(Duration::from_secs(s)).await,
                None => bail!("{method}: {}", r.description.unwrap_or_default()),
            }
        }
        bail!("{method}: still rate-limited")
    }
}

fn photo_form(chat: i64, caption: &str, photos: &[PhotoData]) -> Form {
    let part = |b: &Vec<u8>, i: usize| Part::bytes(b.clone()).file_name(format!("p{i}.jpg")).mime_str("image/jpeg").unwrap();
    let form = Form::new().text("chat_id", chat.to_string());
    if photos.len() == 1 {
        let form = if caption.is_empty() { form } else { form.text("caption", caption.to_string()) };
        return match &photos[0] {
            PhotoData::Bytes(b) => form.part("photo", part(b, 0)),
            PhotoData::Url(u) => form.text("photo", u.clone()),
        };
    }
    // Album: caption on the first item shows under the whole album (omitted when empty).
    let media: Vec<_> = photos
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let src = match p {
                PhotoData::Bytes(_) => format!("attach://p{i}"),
                PhotoData::Url(u) => u.clone(),
            };
            let mut m = json!({"type": "photo", "media": src});
            if i == 0 && !caption.is_empty() {
                m["caption"] = json!(caption);
            }
            m
        })
        .collect();
    photos.iter().enumerate().fold(form.text("media", json!(media).to_string()), |f, (i, p)| match p {
        PhotoData::Bytes(b) => f.part(format!("p{i}"), part(b, i)),
        PhotoData::Url(_) => f,
    })
}
