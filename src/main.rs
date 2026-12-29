//! Lviv flat-rent watcher: reads Telegram channels/bots, filters offers, notifies the configured chats.
//!
//! `telegram-lviv-flat-rent-bot login`                 — one-time interactive login of the user account.
//! `telegram-lviv-flat-rent-bot`                       — watch sources and send matching flats.
//! `telegram-lviv-flat-rent-bot backfill <days> [--send]` — replay recent channel posts (stats; `--send` sends).

mod agy;
mod analyze;
mod config;
mod filter;
mod listing;
mod lun;
mod olx;
mod parse;
mod rates;
mod session;
mod state;
mod tg;
mod userbot;
mod web_sync;
mod zone;

use anyhow::{Context, Result};
use filter::Skip;
use listing::Listing;
use rates::Rates;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Duration, Instant};

/// Posts checked per source on the very first run.
const FIRST_RUN: usize = 3;
const RATES_EVERY: Duration = Duration::from_secs(12 * 3600);
/// LUN is a website: poll every minute.
const LUN_EVERY: Duration = Duration::from_secs(60);

fn env(name: &str) -> Result<String> {
    std::env::var(name).with_context(|| format!("{name} not set"))
}

/// Card for a post that passes the filter and was not sent before.
fn evaluate(l: &Listing, cfg: &config::Config, rates: Option<Rates>, st: &mut state::State) -> Result<String, Skip> {
    let p = l.facts.clone().unwrap_or_else(|| parse::parse(&l.text));
    let place = l.place.clone().unwrap_or_else(|| zone::place(&l.text));
    filter::decide(&l.text, &p, &place, &cfg.filter, rates)?;
    let seen_text = st.seen_before(l.key.as_deref().unwrap_or(&l.text));
    // The same dom.ria / rieltor ad reaches us via @homierentbot and LUN: one link, one card.
    let seen_url = !l.url.starts_with("https://t.me/") && st.seen_before(&l.url);
    if seen_text || seen_url {
        return Err(Skip::Duplicate);
    }
    Ok(l.card(&p, &place, rates))
}

/// Single editable checklist message per chat while a confirmed matching flat is processed;
/// completed steps flip `⏳` -> `✅`, and the message is deleted right before sending the final card.
struct Progress<'a> {
    bot: &'a tg::Bot,
    msgs: Vec<(i64, i64)>,
    done: Vec<String>,
}

impl<'a> Progress<'a> {
    async fn start(bot: &'a tg::Bot, chats: &[i64], done_line: &str, active_line: &str) -> Self {
        let done = vec![done_line.to_string()];
        let text = format!("✅ {done_line}\n⏳ {active_line}");
        let mut msgs = Vec::new();
        for &chat in chats {
            if let Ok(id) = bot.send_id(chat, &text).await {
                msgs.push((chat, id));
            }
        }
        Self { bot, msgs, done }
    }

    async fn step(&mut self, completed_line: &str, next_active: Option<&str>) {
        self.done.push(completed_line.to_string());
        let mut lines: Vec<String> = self.done.iter().map(|l| format!("✅ {l}")).collect();
        if let Some(active) = next_active {
            lines.push(format!("⏳ {active}"));
        }
        let text = lines.join("\n");
        for &(chat, id) in &self.msgs {
            self.bot.edit(chat, id, &text).await.ok();
        }
    }

    async fn clear(self) {
        for (chat, id) in self.msgs {
            self.bot.delete(chat, id).await.ok();
        }
    }
}

/// Download up to 10 listing photos as raw bytes for Gemini visual inspection.
async fn download_photos(user: &userbot::Userbot, http: &reqwest::Client, l: &Listing) -> Vec<Vec<u8>> {
    let mut out = Vec::new();
    for p in l.photos.iter().take(10) {
        match p {
            listing::Photo::Telegram(tp) => match user.download(tp).await {
                Ok(b) if !b.is_empty() => out.push(b),
                Ok(_) => {}
                Err(e) => eprintln!("photo of {}: {e:#}", l.id),
            },
            listing::Photo::Url(u) => match http.get(u).timeout(Duration::from_secs(15)).send().await {
                Ok(r) if r.status().is_success() => {
                    if let Ok(b) = r.bytes().await {
                        if !b.is_empty() {
                            out.push(b.to_vec());
                        }
                    }
                }
                Ok(r) => eprintln!("photo url {} -> {}", l.id, r.status()),
                Err(e) => eprintln!("photo url {}: {e:#}", l.id),
            },
        }
    }
    out
}

#[allow(clippy::too_many_arguments)]
async fn evaluate_with_agy(
    l: &Listing,
    cfg: &config::Config,
    rates: Option<Rates>,
    st: &mut state::State,
    agy: Option<&agy::Client>,
    user: &userbot::Userbot,
    http: &reqwest::Client,
    bot: &tg::Bot,
    progress_chats: &[i64],
) -> Result<web_sync::Evaluated, Skip> {
    let mut p = l.facts.clone().unwrap_or_else(|| parse::parse(&l.text));
    let mut place = l.place.clone().unwrap_or_else(|| zone::place(&l.text));
    let mut phone = l.phone.clone();

    let text_fp = state::fingerprint(l.key.as_deref().unwrap_or(&l.text));
    let url_dup = !l.url.starts_with("https://t.me/") && st.sent.contains(&state::fingerprint(&l.url));
    if st.sent.contains(&text_fp) || url_dup {
        return Err(Skip::Duplicate);
    }

    // Fast-fail in priority order before any deeper parsing / agy call:
    // 1) price, 2) location (LUN GPS outside zone; free-text streets/landmarks checked via zone + agy), 3) floor, 4) rooms.
    if let (Some(price), Some(rates)) = (p.price, rates) {
        if rates.to_uah(price) > cfg.filter.max_price_uah {
            return Err(Skip::Price);
        }
    }
    if l.facts.is_some() && place == zone::Place::Outside {
        return Err(Skip::Outside);
    }
    if let Some((floor, total)) = p.floor {
        if floor > cfg.filter.max_floor {
            return Err(Skip::Floor);
        }
        if total == Some(floor) {
            return Err(Skip::TopFloor);
        }
    }
    if p.rooms.is_some_and(|r| !cfg.filter.rooms.contains(&r)) {
        return Err(Skip::Rooms);
    }

    let mut text_notes: Vec<String> = Vec::new();
    let regex_passes = filter::decide(&l.text, &p, &place, &cfg.filter, rates).is_ok();
    // When regex already passed AND the flat has photos, skip the separate text agy call:
    // analyze_photos() will fill remaining missing fields + inspect photos in one single call.
    let need_text_agy = !(regex_passes && !l.photos.is_empty());
    if let Some(client) = agy {
        if need_text_agy
            && !l.text.trim().is_empty()
            && !filter::is_seeker(&l.text)
            && !p.rented
            && !p.not_flat
            && agy::should_fallback(&l.text, &p, &place, phone.as_deref(), &l.url)
        {
            let missing = listing::missing_fields(&p, &place, phone.as_deref(), &l.url);
            let now = now_unix();
            let reused = agy::active_session(st.agy_session_id.as_deref(), st.agy_session_started_unix, now)
                .map(str::to_string);
            match client.analyze(&l.text, &missing, reused.as_deref()).await {
                Ok((res, conv_id)) => {
                    if reused.is_none() {
                        if let Some(id) = conv_id {
                            st.agy_session_id = Some(id);
                            st.agy_session_started_unix = Some(now);
                        }
                    }
                    text_notes = res.notes.clone();
                    agy::merge(&mut p, &mut place, &mut phone, res)?;
                }
                Err(e) => {
                    if reused.is_some() {
                        st.agy_session_id = None;
                        st.agy_session_started_unix = None;
                    }
                    eprintln!("agy {}: {e:#}", l.id);
                }
            }
        }
    }

    filter::decide(&l.text, &p, &place, &cfg.filter, rates)?;
    let seen_text = st.seen_before(l.key.as_deref().unwrap_or(&l.text));
    let seen_url = !l.url.starts_with("https://t.me/") && st.seen_before(&l.url);
    if seen_text || seen_url {
        return Err(Skip::Duplicate);
    }

    // Location & filters confirmed: fetch real OLX description (catches підселення / removed ads)
    // BEFORE showing progress or running photo inspection.
    let mut full_text = l.text.clone();
    let mut coords = l.coords;
    if l.url.contains("olx.") {
        match olx::fetch(http, &l.url).await {
            Ok(ad) => {
                if !ad.active {
                    return Err(Skip::Rented);
                }
                if !ad.title.is_empty() || !ad.description.is_empty() {
                    full_text = format!("{}\n\n{}\n{}", l.text, ad.title, ad.description);
                    let ep = parse::parse(&full_text);
                    if ep.not_flat {
                        return Err(Skip::NotFlat);
                    }
                    if ep.rented {
                        return Err(Skip::Rented);
                    }
                    if p.heating == parse::Heating::Unknown {
                        p.heating = ep.heating;
                    }
                    if p.seller == parse::Seller::Unknown {
                        p.seller = ep.seller;
                    }
                    if p.area.is_none() {
                        p.area = ep.area;
                    }
                    if phone.is_none() {
                        phone = parse::phone(&full_text);
                    }
                }
                if coords.is_none() {
                    coords = ad.coords;
                }
            }
            Err(e) => eprintln!("olx {}: {e:#}", l.id),
        }
    }

    if coords.is_none() {
        if let zone::Place::Street(ref street) = place {
            if let Some(house) = zone::house_number(&full_text, street, &l.url) {
                coords = zone::geocode_lviv(http, street, &house).await;
            }
        }
    }

    let mut review = None;
    if let Some(client) = agy {
        if !l.photos.is_empty() {
            let mut progress = Progress::start(bot, progress_chats, "Локація та фільтри ок", "Завантажую фото…").await;
            let bytes = download_photos(user, http, l).await;
            if !bytes.is_empty() {
                progress
                    .step(
                        &format!("Фото завантажено ({} шт.)", bytes.len()),
                        Some("Перевіряю фото через Gemini…"),
                    )
                    .await;
                match client.analyze_photos(&bytes, &full_text).await {
                    Ok(r) => {
                        if r.not_flat {
                            progress.clear().await;
                            return Err(Skip::NotFlat);
                        }
                        if r.rented {
                            progress.clear().await;
                            return Err(Skip::Rented);
                        }
                        agy::merge_photo_fields(&mut p, &mut phone, &r);
                        progress.step("Перевірка фото завершена", None).await;
                        review = Some(r);
                    }
                    Err(e) => eprintln!("agy photos {}: {e:#}", l.id),
                }
            }
            progress.clear().await;
        }
    }

    let published_unix = l.published_unix.unwrap_or_else(now_unix);
    let card = l.card_full(
        &p,
        &place,
        phone.as_deref(),
        rates,
        review.as_ref(),
        &text_notes,
        coords,
        Some(cfg.filter.max_price_uah),
        Some(published_unix),
    );
    let buttons = l.buttons(&place, coords);
    Ok(web_sync::Evaluated {
        card,
        buttons,
        parsed: p,
        place,
        coords,
        phone,
        review,
        text_notes,
        max_price_uah: cfg.filter.max_price_uah,
        published_unix,
        rates,
    })
}

/// Max photos attached to one delivered Telegram album (Telegram max is 10).
const DELIVERY_MAX_PHOTOS: usize = 10;

/// Send a card to every chat:
/// - 1 photo + short card (<=1000 chars): single `sendPhoto` with caption + inline buttons.
/// - 2..=10 photos: `sendMediaGroup` album (up to 10 photos; Telegram forbids inline buttons on albums),
///   followed immediately by card text + inline buttons (`[source]` + `[🗺️ Maps]`).
#[allow(clippy::too_many_arguments)]
async fn deliver(
    user: &userbot::Userbot,
    http: Option<&reqwest::Client>,
    bot: &tg::Bot,
    chats: &[i64],
    l: &Listing,
    card: &str,
    buttons: &[(String, String)],
    evaluated: Option<&web_sync::Evaluated>,
) -> Result<()> {
    let mut photos = Vec::new();
    if l.send_album {
        for p in l.photos.iter().take(DELIVERY_MAX_PHOTOS) {
            match p {
                listing::Photo::Url(u) => photos.push(tg::PhotoData::Url(u.clone())),
                listing::Photo::Telegram(p) => match user.download(p).await {
                    Ok(b) => photos.push(tg::PhotoData::Bytes(b)),
                    Err(e) => eprintln!("photo of {}: {e:#}", l.id),
                },
            }
        }
    }
    let mut last_err = None;
    let mut delivered = 0;
    for &chat in chats {
        let sent = if photos.len() == 1 && card.chars().count() <= 1000 {
            match bot.send_photo_buttons(chat, card, &photos[0], buttons).await {
                Ok(()) => Ok(()),
                Err(e) => {
                    eprintln!("photo of {} to {chat}: {e:#}", l.id);
                    bot.send_buttons(chat, card, buttons).await
                }
            }
        } else {
            if !photos.is_empty() {
                if let Err(e) = bot.send_photos(chat, "", &photos).await {
                    eprintln!("album of {} to {chat}: {e:#}", l.id);
                }
            }
            bot.send_buttons(chat, card, buttons).await
        };
        match sent {
            Ok(()) => delivered += 1,
            Err(e) => {
                eprintln!("card {} to {chat}: {e:#}", l.id);
                last_err = Some(e);
            }
        }
    }
    match (delivered, last_err) {
        (0, Some(e)) => Err(e),
        _ => {
            if let (Some(http), Some(ev)) = (http, evaluated) {
                web_sync::push_to_web(http, l, ev, &photos).await;
            }
            Ok(())
        }
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let state_dir = PathBuf::from(std::env::var("STATE_DIR").unwrap_or_else(|_| "state".into()));
    if std::env::args().nth(1).as_deref() == Some("analyze") {
        let sample = std::env::args().nth(2).context("usage: analyze <sample.json>")?;
        return analyze::run(&sample, &state_dir);
    }
    let api_id: i32 = env("TG_API_ID")?.trim().parse().context("TG_API_ID must be a number")?;
    let user = userbot::Userbot::connect(api_id, state_dir.join("tg-session.json"))?;
    let args: Vec<String> = std::env::args().collect();

    if args.get(1).map(String::as_str) == Some("login") {
        return user.login(env("TG_API_HASH")?.trim()).await;
    }

    let token = env("TELEGRAM_BOT_TOKEN")?;
    // One or more recipients, comma-separated: "343065165,123456789".
    let chats: Vec<i64> = env("TELEGRAM_CHAT_ID")?
        .split(',')
        .map(|s| s.trim().parse().with_context(|| format!("TELEGRAM_CHAT_ID: {s:?} is not a chat id")))
        .collect::<Result<_>>()?;
    let mut cfg = config::Config::load(&std::env::var("CONFIG_PATH").unwrap_or_else(|_| "config.toml".into()))?;
    let default_price = cfg.filter.max_price_uah;
    let poll = Duration::from_secs(std::env::var("POLL_SECS").ok().and_then(|s| s.parse().ok()).unwrap_or(60));
    let bot = tg::Bot::new(&token);
    let http = reqwest::Client::new();
    let agy = agy::Client::from_env(http.clone());
    let mut rates = Rates::fetch(&http).await.inspect_err(|e| eprintln!("PrivatBank rates: {e:#}")).ok();
    let mut rates_at = Instant::now();

    user.ensure_authorized().await?;

    if args.get(1).map(String::as_str) == Some("backfill") {
        let days: i64 = args.get(2).and_then(|s| s.parse().ok()).context("usage: backfill <days> [--send]")?;
        let send = args.iter().any(|a| a == "--send");
        let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_secs() as i64 - days * 86400;
        // Throwaway state: backfill never touches the watcher's progress or sent list.
        let mut st = state::State::default();
        let names = cfg.sources.channels.iter().map(|n| (n, true)).chain(cfg.sources.bots.iter().map(|n| (n, false)));
        for (name, is_channel) in names {
            let src = user.resolve(name, is_channel).await?;
            let all = user.fetch_since(&src, since).await?;
            // `--dump`: raw texts to state/sample-<source>.json, for tuning the parser.
            if args.iter().any(|a| a == "--dump") {
                let texts: Vec<_> = all.iter().filter(|l| !l.text.trim().is_empty()).map(|l| (l.id, &l.url, &l.text)).collect();
                state::write_atomic(&state_dir.join(format!("sample-{name}.json")), &serde_json::to_vec_pretty(&texts)?)?;
            }
            let mut skipped: BTreeMap<Skip, usize> = BTreeMap::new();
            let mut cards = Vec::new();
            for l in &all {
                match evaluate(l, &cfg, rates, &mut st) {
                    Ok(card) => cards.push((l, card)),
                    Err(s) => *skipped.entry(s).or_default() += 1,
                }
            }
            println!("@{name}: {} posts in {days} d, {} pass. Skipped: {skipped:?}", all.len(), cards.len());
            for (l, card) in &cards {
                if send {
                    let place = l.place.clone().unwrap_or_else(|| zone::place(&l.text));
                    deliver(&user, None, &bot, &chats, l, card, &l.buttons(&place, l.coords), None).await?;
                    tokio::time::sleep(Duration::from_millis(1100)).await; // Bot API: ~1 msg/s per chat
                } else {
                    println!("---\n{card}");
                }
            }
        }
        return Ok(());
    }

    // `history <bot username> [n]`: the cards our bot sent you, to state/history.json (for reviewing filter mistakes).
    if args.get(1).map(String::as_str) == Some("history") {
        let name = args.get(2).context("usage: history <bot username> [n]")?;
        let n: usize = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(500);
        let src = user.resolve(name, false).await?;
        let cards: Vec<_> = user.newest(&src, n).await?.into_iter().map(|l| (l.id, l.text)).collect();
        state::write_atomic(&state_dir.join("history.json"), &serde_json::to_vec_pretty(&cards)?)?;
        println!("{} cards -> state/history.json", cards.len());
        return Ok(());
    }

    // `latest <n> [--send]`: the n newest matching posts per source, searching back up to LATEST_SCAN messages.
    if args.get(1).map(String::as_str) == Some("latest") {
        // Options: --scan <messages> (default 100), --only <source>, --all (no filter: test cards).
        let opt = |k: &str| args.iter().position(|a| a == k).and_then(|i| args.get(i + 1));
        let n: usize = args.get(2).and_then(|s| s.parse().ok()).context("usage: latest <n> [--send]")?;
        let scan: usize = opt("--scan").and_then(|s| s.parse().ok()).unwrap_or(100);
        let only = opt("--only");
        let all_posts = args.iter().any(|a| a == "--all");
        let send = args.iter().any(|a| a == "--send");
        let mut st = state::State::default(); // throwaway, as in backfill
        let names = cfg.sources.channels.iter().map(|s| (s, true)).chain(cfg.sources.bots.iter().map(|s| (s, false)));
        for (name, is_channel) in names.filter(|(s, _)| only.is_none_or(|o| o == *s)) {
            let src = user.resolve(name, is_channel).await?;
            let all = user.newest(&src, scan).await?;
            let mut cards: Vec<(&Listing, String)> = all
                .iter()
                .filter_map(|l| {
                    if all_posts {
                        let p = parse::parse(&l.text);
                        let card = l.card(&p, &zone::place(&l.text), rates);
                        // Skip service messages ("Надіслав 8."): a listing has a price or rooms.
                        (p.price.is_some() || p.rooms.is_some()).then(|| (l, format!("🧪 тест, без фільтра\n{card}")))
                    } else {
                        evaluate(l, &cfg, rates, &mut st).ok().map(|c| (l, c))
                    }
                })
                .take(n)
                .collect();
            cards.reverse(); // oldest first, like live
            println!("@{name}: {} matches in the last {} messages", cards.len(), all.len());
            send_cards(&user, &bot, &chats, &cards, send).await?;
        }
        for page in cfg.sources.lun.iter().filter(|p| only.is_none_or(|o| o == "lun" || o == *p)) {
            let all = lun::fetch(&http, page).await?;
            let mut cards: Vec<(&Listing, String)> = all
                .iter()
                .filter_map(|l| {
                    if all_posts {
                        let card = l.card(l.facts.as_ref()?, l.place.as_ref()?, rates);
                        Some((l, format!("🧪 тест, без фільтра\n{card}")))
                    } else {
                        evaluate(l, &cfg, rates, &mut st).ok().map(|c| (l, c))
                    }
                })
                .take(n)
                .collect();
            cards.reverse();
            println!("LUN {page}: {} matches in {} listings (OLX skipped)", cards.len(), all.len());
            send_cards(&user, &bot, &chats, &cards, send).await?;
        }
        return Ok(());
    }

    let mut sources = Vec::new();
    for name in &cfg.sources.channels {
        sources.push(user.resolve(name, true).await?);
    }
    for name in &cfg.sources.bots {
        sources.push(user.resolve(name, false).await?);
    }
    user.save()?;
    let mut st = state::State::load(state_dir.join("state.json"))?;
    if let Some(p) = st.max_price_uah {
        cfg.filter.max_price_uah = p;
    }

    // Start is logged only: a chat message on every restart is noise.
    if let Some(ref client) = agy {
        println!("agy-runner: enabled ({})", client.url());
    }
    println!("started: {} sources, poll every {}s\n{}", sources.len(), poll.as_secs(), cfg.summary());
    let mut offline_since = st.last_active_unix;
    let mut report_catchup = false;
    if let Some(prev) = offline_since {
        let gap = now_unix().saturating_sub(prev);
        if gap > (poll.as_secs() as i64).saturating_mul(3) {
            println!("offline gap: {} since last active — catching up all missed posts", format_gap(gap));
            report_catchup = true;
        }
    }

    if let Err(e) = bot
        .set_commands(&[
            ("status", "Статус бота"),
            ("refresh", "Оголошення за сьогодні"),
            ("price", "Ліміт ціни (грн)"),
            ("start", "Команди бота"),
        ])
        .await
    {
        eprintln!("setMyCommands: {e:#}");
    }
    let refresh = Arc::new(tokio::sync::Notify::new());
    let force_today = Arc::new(AtomicBool::new(false));
    let test_req: Arc<Mutex<Option<(i64, String, Option<i64>)>>> = Arc::new(Mutex::new(None));
    let price_changed = Arc::new(tokio::sync::Notify::new());
    let max_price = Arc::new(AtomicU32::new(cfg.filter.max_price_uah));
    tokio::spawn(answer_start(
        tg::Bot::new(&token),
        chats.clone(),
        refresh.clone(),
        force_today.clone(),
        test_req.clone(),
        max_price.clone(),
        default_price,
        price_changed.clone(),
        agy.is_some(),
    ));

    let mut lun_at: Option<Instant> = None;
    loop {
        let cur_price = max_price.load(Ordering::Relaxed);
        if cur_price != cfg.filter.max_price_uah {
            cfg.filter.max_price_uah = cur_price;
            st.max_price_uah = Some(cur_price);
            if let Err(e) = st.save() {
                eprintln!("save price: {e:#}");
            }
        }
        if rates.is_none() || rates_at.elapsed() > RATES_EVERY {
            match Rates::fetch(&http).await {
                Ok(r) => (rates, rates_at) = (Some(r), Instant::now()),
                Err(e) => eprintln!("PrivatBank rates: {e:#}"),
            }
        }
        let run_test = test_req.lock().expect("test lock").take();
        if let Some((chat, target_url, ack_id)) = run_test {
            let res =
                run_reply_test(&user, &http, &bot, chat, &target_url, ack_id, &sources, &cfg, rates, &mut st, agy.as_ref())
                    .await;
            if let Err(e) = res {
                eprintln!("/test: {e:#}");
                bot.send(chat, &format!("❌ Помилка /test: {e:#}")).await.ok();
            }
        }
        let run_today = force_today.swap(false, Ordering::Relaxed);
        let mut today_sent = 0usize;
        let mut any_ok = false;
        let mut caught_reviewed = 0usize;
        let mut caught_sent = 0usize;
        for src in &sources {
            if run_today {
                match check_today(&user, &http, &bot, &chats, src, &cfg, rates, &mut st, agy.as_ref()).await {
                    Ok(n) => {
                        today_sent += n;
                        any_ok = true;
                    }
                    Err(e) => eprintln!("@{}: {e:#}", src.name),
                }
            } else {
                match check(&user, &http, &bot, &chats, src, &cfg, rates, &mut st, agy.as_ref(), offline_since).await {
                    Ok((reviewed, sent)) => {
                        caught_reviewed += reviewed;
                        caught_sent += sent;
                        any_ok = true;
                    }
                    Err(e) => eprintln!("@{}: {e:#}", src.name),
                }
            }
        }
        if run_today || lun_at.is_none_or(|t| t.elapsed() > LUN_EVERY) {
            lun_at = Some(Instant::now());
            for page in &cfg.sources.lun {
                match check_lun(&http, &user, &bot, &chats, page, &cfg, rates, &mut st, agy.as_ref()).await {
                    Ok(()) => any_ok = true,
                    Err(e) => eprintln!("LUN {page}: {e:#}"),
                }
            }
        }
        if any_ok {
            if report_catchup {
                println!("catch-up done: reviewed {caught_reviewed} missed posts, sent {caught_sent}");
                report_catchup = false;
            }
            offline_since = None;
            st.last_active_unix = Some(now_unix());
            if let Err(e) = st.save() {
                eprintln!("save state: {e:#}");
            }
        }
        if run_today {
            let msg = if today_sent == 0 {
                "✅ Нових оголошень за сьогодні немає.".to_string()
            } else {
                format!("✅ За сьогодні надіслано {today_sent} нових оголошень.")
            };
            for &chat in &chats {
                bot.send(chat, &msg).await.ok();
            }
        }
        // /refresh wakes the loop early and forces a LUN pass too.
        tokio::select! {
            _ = tokio::time::sleep(poll) => {}
            _ = refresh.notified() => lun_at = None,
            _ = price_changed.notified() => {}
        }
    }
}

enum PriceCmd {
    Show,
    Set(u32),
    Reset,
    Invalid,
}

fn parse_price_cmd(text: &str) -> PriceCmd {
    let mut parts = text.split_whitespace();
    let _cmd = parts.next();
    let rest: String = parts.collect::<Vec<_>>().join("");
    if rest.is_empty() {
        return PriceCmd::Show;
    }
    if rest.eq_ignore_ascii_case("reset") {
        return PriceCmd::Reset;
    }
    match rest.parse::<u32>() {
        Ok(v) if v > 0 => PriceCmd::Set(v),
        _ => PriceCmd::Invalid,
    }
}

/// Answer `/status`, `/start`, `/refresh`, `/price`, and hidden reply `/test` for configured recipients.
#[allow(clippy::too_many_arguments)]
async fn answer_start(
    bot: tg::Bot,
    chats: Vec<i64>,
    refresh: Arc<tokio::sync::Notify>,
    force_today: Arc<AtomicBool>,
    test_req: Arc<Mutex<Option<(i64, String, Option<i64>)>>>,
    max_price: Arc<AtomicU32>,
    default_price: u32,
    price_changed: Arc<tokio::sync::Notify>,
    agy_enabled: bool,
) {
    let mut offset = 0;
    loop {
        match bot.updates(offset).await {
            Ok(updates) => {
                for u in updates {
                    offset = u.update_id + 1;
                    let Some(m) = u.message else { continue };
                    if !chats.contains(&m.chat.id) {
                        continue;
                    }
                    let text = m.text.as_deref().unwrap_or("").trim_start();
                    if text.starts_with("/refresh") {
                        force_today.store(true, Ordering::Relaxed);
                        refresh.notify_one();
                        bot.send(m.chat.id, "🔄 Перевіряю всі оголошення за сьогодні…").await.ok();
                    } else if text.starts_with("/test") {
                        let url = m.reply_to_message.as_ref().and_then(|r| {
                            r.reply_markup
                                .as_ref()
                                .and_then(|k| k.inline_keyboard.iter().flatten().find_map(|b| b.url.clone()))
                                .or_else(|| r.text.as_deref().or(r.caption.as_deref()).and_then(extract_card_url))
                        });
                        match url {
                            Some(url) => {
                                let ack_id = bot.send_id(m.chat.id, "🧪 Отримав запит /test, шукаю пост…").await.ok();
                                *test_req.lock().expect("test lock") = Some((m.chat.id, url, ack_id));
                                refresh.notify_one();
                            }
                            None => {
                                bot.send(
                                    m.chat.id,
                                    "↩️ Зроби Reply на картку оголошення командою /test, щоб переперевірити його.",
                                )
                                .await
                                .ok();
                            }
                        }
                    } else if text.starts_with("/price") {
                        let reply = match parse_price_cmd(text) {
                            PriceCmd::Show => format!(
                                "💰 Поточний ліміт ціни: до {} грн.\nЗмінити: /price 25000 або /price reset",
                                max_price.load(Ordering::Relaxed)
                            ),
                            PriceCmd::Set(v) => {
                                max_price.store(v, Ordering::Relaxed);
                                price_changed.notify_one();
                                format!("✅ Ліміт ціни оновлено: до {v} грн.")
                            }
                            PriceCmd::Reset => {
                                max_price.store(default_price, Ordering::Relaxed);
                                price_changed.notify_one();
                                format!("✅ Ліміт ціни скинуто до {default_price} грн.")
                            }
                            PriceCmd::Invalid => "Вкажіть суму в грн, наприклад: /price 25000 або /price reset".to_string(),
                        };
                        bot.send(m.chat.id, &reply).await.ok();
                    } else if text.starts_with("/status") {
                        let agy_state = if agy_enabled { "увімкнено" } else { "вимкнено" };
                        let status = format!(
                            "✅ Бот працює.\n💰 Ліміт ціни: до {} грн\n🤖 agy-runner: {agy_state}\n⏱ Канали та LUN щохвилини.",
                            max_price.load(Ordering::Relaxed)
                        );
                        if let Err(e) = bot.send(m.chat.id, &status).await {
                            eprintln!("/status reply to {}: {e:#}", m.chat.id);
                        }
                    } else if text.starts_with("/start") {
                        let help = "👋 Бот оренди квартир у Львові (Франківський р-н).\n\n\
                            /status — статус бота та поточні фільтри\n\
                            /refresh — підтягнути непереглянуті оголошення за сьогодні\n\
                            /price [сума|reset] — показати або змінити ліміт ціни в грн";
                        if let Err(e) = bot.send(m.chat.id, help).await {
                            eprintln!("/start reply to {}: {e:#}", m.chat.id);
                        }
                    }
                }
            }
            Err(e) => {
                eprintln!("{e:#}");
                tokio::time::sleep(Duration::from_secs(10)).await;
            }
        }
    }
}

/// Extract the listing URL from a bot card (`🔗 <url>`, or first `https://` URL).
fn extract_card_url(text: &str) -> Option<String> {
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("🔗") {
            let url = rest.trim().split_whitespace().next().unwrap_or("");
            if url.starts_with("http://") || url.starts_with("https://") {
                return Some(url.to_string());
            }
        }
    }
    text.split_whitespace()
        .find(|w| w.starts_with("https://") || w.starts_with("http://"))
        .map(String::from)
}

/// Parse `https://t.me/<channel>/<id>` into `(channel, id)`.
fn parse_tme_post_url(url: &str) -> Option<(&str, i64)> {
    let rest = url.strip_prefix("https://t.me/")?;
    let mut parts = rest.split('/');
    let chan = parts.next().filter(|s| !s.is_empty())?;
    let id = parts.next()?.parse::<i64>().ok()?;
    Some((chan, id))
}

/// Replay the full live pipeline on one replied-to card without mutating `last_seen`/`sent`,
/// delivering only to the caller's `chat`.
#[allow(clippy::too_many_arguments)]
async fn run_reply_test(
    user: &userbot::Userbot,
    http: &reqwest::Client,
    bot: &tg::Bot,
    chat: i64,
    target_url: &str,
    ack_id: Option<i64>,
    sources: &[userbot::Source],
    cfg: &config::Config,
    rates: Option<Rates>,
    st: &mut state::State,
    agy: Option<&agy::Client>,
) -> Result<()> {
    let mut found: Option<Listing> = None;
    if let Some((chan, id)) = parse_tme_post_url(target_url) {
        if let Some(src) = sources.iter().find(|s| s.name.eq_ignore_ascii_case(chan)) {
            found = user.fetch_by_id(src, id).await?;
        }
    } else if target_url.contains("rieltor.ua") {
        for page in &cfg.sources.lun {
            if let Ok(items) = lun::fetch(http, page).await {
                if let Some(l) = items.into_iter().find(|l| l.url == target_url) {
                    found = Some(l);
                    break;
                }
            }
        }
    } else {
        for src in sources.iter().filter(|s| !s.is_channel) {
            if let Ok(Some(l)) = user.find_by_url(src, target_url, 2000).await {
                found = Some(l);
                break;
            }
        }
    }
    if let Some(id) = ack_id {
        bot.delete(chat, id).await.ok();
    }
    let Some(l) = found else {
        bot.send(chat, &format!("❌ Не знайшов оригінальний пост для {target_url}")).await?;
        return Ok(());
    };
    let mut tmp = state::State::default();
    tmp.agy_session_id = st.agy_session_id.clone();
    tmp.agy_session_started_unix = st.agy_session_started_unix;
    let res = evaluate_with_agy(&l, cfg, rates, &mut tmp, agy, user, http, bot, &[chat]).await;
    if tmp.agy_session_id != st.agy_session_id {
        st.agy_session_id = tmp.agy_session_id;
        st.agy_session_started_unix = tmp.agy_session_started_unix;
        st.save().ok();
    }
    match res {
        Ok(ev) => deliver(user, Some(http), bot, &[chat], &l, &ev.card, &ev.buttons, Some(&ev)).await?,
        Err(skip) => bot.send(chat, &format!("🧪 Перевірка: пост відсіяно ({skip:?})\n🔗 {}", l.url)).await?,
    }
    Ok(())
}

/// Print or send (~1 msg/s, the Bot API limit per chat) a batch of cards.
async fn send_cards(user: &userbot::Userbot, bot: &tg::Bot, chats: &[i64], cards: &[(&Listing, String)], send: bool) -> Result<()> {
    for (l, card) in cards {
        if send {
            let place = l.place.clone().unwrap_or_else(|| zone::place(&l.text));
            deliver(user, None, bot, chats, l, card, &l.buttons(&place, l.coords), None).await?;
            tokio::time::sleep(Duration::from_millis(1100)).await;
        } else {
            println!("---\n{card}");
        }
    }
    Ok(())
}

/// New matching listings of one LUN page. LUN has no message order like Telegram, so progress is the
/// sent/seen key list; on the first run only the newest FIRST_RUN matches are sent, the rest marked seen.
#[allow(clippy::too_many_arguments)]
async fn check_lun(
    http: &reqwest::Client,
    user: &userbot::Userbot,
    bot: &tg::Bot,
    chats: &[i64],
    page: &str,
    cfg: &config::Config,
    rates: Option<Rates>,
    st: &mut state::State,
    agy: Option<&agy::Client>,
) -> Result<()> {
    let marker = format!("lun:{page}");
    let first_run = !st.last_seen.contains_key(&marker);
    let mut sent = 0;
    // Oldest first, so the chat reads in posting order.
    for l in lun::fetch(http, page).await?.iter().rev() {
        let show_progress = if !first_run || sent < FIRST_RUN { chats } else { &[] };
        if let Ok(ev) = evaluate_with_agy(l, cfg, rates, st, agy, user, http, bot, show_progress).await {
            if !first_run || sent < FIRST_RUN {
                if sent > 0 {
                    tokio::time::sleep(Duration::from_millis(1100)).await;
                }
                deliver(user, Some(http), bot, chats, l, &ev.card, &ev.buttons, Some(&ev)).await?;
                sent += 1;
            }
        }
    }
    st.last_seen.insert(marker, 1);
    st.save()
}

fn now_unix() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn format_gap(secs: i64) -> String {
    let secs = secs.max(0);
    let days = secs / 86400;
    let hours = (secs % 86400) / 3600;
    let mins = (secs % 3600) / 60;
    match (days, hours, mins) {
        (d, h, _) if d > 0 => format!("{d}d {h}h"),
        (_, h, m) if h > 0 => format!("{h}h {m}m"),
        (_, _, m) if m > 0 => format!("{m}m"),
        _ => format!("{secs}s"),
    }
}

/// Midnight in Kyiv (UTC+2) as unix seconds for the given timestamp.
fn today_start_unix(now_unix: i64) -> i64 {
    const KYIV_OFFSET: i64 = 2 * 3600;
    let local = now_unix + KYIV_OFFSET;
    local - local.rem_euclid(86400) - KYIV_OFFSET
}

/// Pull all offerings posted today for one source and deliver those not yet seen.
#[allow(clippy::too_many_arguments)]
async fn check_today(
    user: &userbot::Userbot,
    http: &reqwest::Client,
    bot: &tg::Bot,
    chats: &[i64],
    src: &userbot::Source,
    cfg: &config::Config,
    rates: Option<Rates>,
    st: &mut state::State,
    agy: Option<&agy::Client>,
) -> Result<usize> {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_secs() as i64;
    let since = today_start_unix(now);
    let mut sent = 0;
    for l in user.fetch_since(src, since).await? {
        if let Ok(ev) = evaluate_with_agy(&l, cfg, rates, st, agy, user, http, bot, chats).await {
            deliver(user, Some(http), bot, chats, &l, &ev.card, &ev.buttons, Some(&ev)).await?;
            tokio::time::sleep(Duration::from_millis(1100)).await;
            sent += 1;
        }
        let prev = st.last_seen.get(&src.name).copied().unwrap_or(0);
        if l.id > prev {
            st.last_seen.insert(src.name.clone(), l.id);
        }
        st.save()?;
    }
    Ok(sent)
}

/// Send new matching posts of one source; remember progress after each post.
/// Returns `(reviewed, sent)`.
#[allow(clippy::too_many_arguments)]
async fn check(
    user: &userbot::Userbot,
    http: &reqwest::Client,
    bot: &tg::Bot,
    chats: &[i64],
    src: &userbot::Source,
    cfg: &config::Config,
    rates: Option<Rates>,
    st: &mut state::State,
    agy: Option<&agy::Client>,
    offline_since: Option<i64>,
) -> Result<(usize, usize)> {
    let after = st.last_seen.get(&src.name).copied();
    let listings = user.fetch(src, after, offline_since, FIRST_RUN).await?;
    let reviewed = listings.len();
    let mut sent = 0;
    for l in listings {
        if let Ok(ev) = evaluate_with_agy(&l, cfg, rates, st, agy, user, http, bot, chats).await {
            if sent > 0 {
                tokio::time::sleep(Duration::from_millis(1100)).await;
            }
            deliver(user, Some(http), bot, chats, &l, &ev.card, &ev.buttons, Some(&ev)).await?;
            sent += 1;
        }
        st.last_seen.insert(src.name.clone(), l.id);
        st.save()?;
    }
    Ok((reviewed, sent))
}

#[cfg(test)]
mod tests {
    use super::{PriceCmd, extract_card_url, format_gap, parse_price_cmd, parse_tme_post_url};

    #[test]
    fn price_command_parsing() {
        assert!(matches!(parse_price_cmd("/price"), PriceCmd::Show));
        assert!(matches!(parse_price_cmd("/price 28000"), PriceCmd::Set(28000)));
        assert!(matches!(parse_price_cmd("/price@mybot 28 000"), PriceCmd::Set(28000)));
        assert!(matches!(parse_price_cmd("/price reset"), PriceCmd::Reset));
        assert!(matches!(parse_price_cmd("/price 0"), PriceCmd::Invalid));
        assert!(matches!(parse_price_cmd("/price abc"), PriceCmd::Invalid));
    }

    #[test]
    fn offline_gap_formatting() {
        assert_eq!(format_gap(45), "45s");
        assert_eq!(format_gap(900), "15m");
        assert_eq!(format_gap(3 * 3600 + 12 * 60), "3h 12m");
        assert_eq!(format_gap(2 * 86400 + 5 * 3600), "2d 5h");
    }

    #[test]
    fn reply_card_url_extraction() {
        let card = "🧢 OLX\n\n🔗 https://www.olx.ua/d/uk/obyavlenie/x.html\n🗺️ https://maps.google.com/?q=49.83,24.00";
        assert_eq!(
            extract_card_url(card).as_deref(),
            Some("https://www.olx.ua/d/uk/obyavlenie/x.html")
        );
        assert_eq!(parse_tme_post_url("https://t.me/orendakvartyr_ua/248586"), Some(("orendakvartyr_ua", 248586)));
        assert_eq!(parse_tme_post_url("https://www.olx.ua/d/x.html"), None);
    }
}
