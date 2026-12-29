//! One rent offer as read from a source, and its short notification card.

use crate::agy::PhotoReview;
use crate::parse::{Currency, Heating, Parsed, Seller};
use crate::rates::Rates;
use crate::zone::Place;

#[derive(Debug, Clone)]
pub enum Photo {
    /// Photo seen by the user account: downloaded, then uploaded by the bot.
    Telegram(grammers_client::media::Photo),
    /// Public image URL: Telegram fetches it itself.
    Url(String),
}

#[derive(Debug, Clone, Default)]
pub struct Listing {
    /// Id inside the source (Telegram message id, LUN page id).
    pub id: i64,
    /// Link to the original post (bot chats have no per-message link: the bot's page).
    pub url: String,
    pub text: String,
    /// Album photos (bot and LUN sources; channel posts rely on the link preview).
    pub photos: Vec<Photo>,
    /// Structured sources (LUN) fill these; free-text posts are parsed from `text`.
    pub facts: Option<Parsed>,
    pub place: Option<Place>,
    /// Exact GPS coordinates `(lat, lon)` when provided by LUN or Nominatim geocoding.
    pub coords: Option<(f64, f64)>,
    /// Unix timestamp (seconds) when the listing was posted (Telegram message date), or None if unknown.
    pub published_unix: Option<i64>,
    pub phone: Option<String>,
    /// Dedupe key; default is the post text.
    pub key: Option<String>,
    /// Send photos as a Telegram album (true for bot/LUN sources; false for channel link-preview posts).
    pub send_album: bool,
    /// Source badge on top of the card: "🧢 OLX", "🦊 LUN", "⭐️ Viktor".
    pub source: &'static str,
}

/// Source badge by the listing's own site: dom.ria shows up via @homierentbot and LUN alike.
pub fn badge(url: &str, default: &'static str) -> &'static str {
    if url.contains("dom.ria.com") { "📘 Dom.ria" } else { default }
}

/// Sites that hide the phone behind a click: a missing phone there is not news.
pub(crate) fn hides_phone(url: &str) -> bool {
    url.contains("olx.") || url.contains("dom.ria.com")
}

/// True when an OLX / Dom.ria listing flags a brand-new (~1 day old) seller account.
pub(crate) fn is_new_account(url: &str, text: &str) -> bool {
    if !hides_phone(url) {
        return false;
    }
    let t = crate::parse::normalize(text);
    if t.contains("акаунт щойно створений") || t.contains("аккаунт щойно створений") {
        return true;
    }
    static ONE_DAY: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(
            r"(?:акаунт|аккаунт|профіл|зареєстр|на olx|на dom\.?ria)[^\n]{0,30}(?:щойно створен|1\s*день|1\s*дн\.|сьогодні)",
        )
        .unwrap()
    });
    ONE_DAY.is_match(&t)
}

/// Names of fields that would appear as `❔ не вказано` on the card.
pub fn missing_fields(p: &Parsed, place: &Place, _phone: Option<&str>, _url: &str) -> Vec<&'static str> {
    let mut out = Vec::new();
    if p.price.is_none() {
        out.push("price");
    }
    if matches!(place, Place::DistrictOnly) {
        out.push("street");
    }
    if !p.studio && p.rooms.is_none() {
        out.push("rooms");
    }
    if p.area.is_none() {
        out.push("area");
    }
    match p.floor {
        None => out.push("floor"),
        Some((_, None)) => out.push("floors_total"),
        Some((_, Some(_))) => {}
    }
    if p.heating == Heating::Unknown {
        out.push("heating");
    }
    if p.seller == Seller::Unknown {
        out.push("seller");
    }
    out
}

/// Percent-encode a UTF-8 string for a URL query parameter.
pub(crate) fn urlencode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for &b in s.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Google Maps link: exact pin when `(lat, lon)` is known, else street search in Lviv.
pub fn maps_url(place: &Place, coords: Option<(f64, f64)>) -> Option<String> {
    if let Some((lat, lon)) = coords {
        return Some(format!("https://maps.google.com/?q={lat:.6},{lon:.6}"));
    }
    match place {
        Place::Street(s) => Some(format!(
            "https://www.google.com/maps/search/?api=1&query={}",
            urlencode(&format!("вул. {s}, Львів"))
        )),
        Place::DistrictOnly | Place::Outside => None,
    }
}

/// Format unix seconds as `DD.MM HH:MM` in Kyiv time (UTC+2).
pub fn format_kyiv_time(unix: i64) -> String {
    const KYIV_OFFSET: i64 = 2 * 3600;
    let local = unix + KYIV_OFFSET;
    let days = local.div_euclid(86400);
    let secs = local.rem_euclid(86400);
    let hour = secs / 3600;
    let min = (secs % 3600) / 60;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{day:02}.{month:02} {hour:02}:{min:02}")
}

/// Deterministic integer `1..=5` flat rating from parsed facts, photo review, warnings, and Gemini notes.
pub fn score_flat(
    p: &Parsed,
    rates: Option<Rates>,
    max_price_uah: u32,
    new_account: bool,
    photos: Option<&PhotoReview>,
    notes_count: usize,
) -> u8 {
    let mut score: f32 = 5.0;
    if p.heating == Heating::Individual {
        score += 1.0;
    }
    if p.seller == Seller::Owner {
        score += 1.0;
    }
    if let (Some(price), Some(r)) = (p.price, rates) {
        if max_price_uah > 0 {
            let ratio = r.to_uah(price) as f32 / max_price_uah as f32;
            if ratio <= 0.75 {
                score += 1.0;
            } else if ratio <= 0.90 {
                score += 0.5;
            }
        }
    }
    if let Some(r) = photos {
        score += match r.remont.as_str() {
            "novobudova" => 2.0,
            "norm" => 1.5,
            "babkin" => -1.5,
            "vsratyi" => -2.5,
            _ => 0.0,
        };
        score += match r.double_bed.as_str() {
            "yes" => 1.0,
            "no" => -2.0,
            _ => 0.0,
        };
        score += match r.bathtub.as_str() {
            "bathtub" => 1.0,
            "shower" => -1.5,
            _ => 0.0,
        };
        score += match r.washing_machine.as_str() {
            "front_load" => 0.5,
            "top_load" | "none" => -1.0,
            _ => 0.0,
        };
        let expected_rooms = p.rooms.unwrap_or(1).clamp(1, 3);
        let missing_rooms = (expected_rooms.saturating_sub(r.rooms.rooms_shown) as usize)
            + usize::from(!r.rooms.kitchen)
            + usize::from(!r.rooms.bathroom);
        score -= (missing_rooms as f32) * 0.3;
    }
    score -= ((notes_count as f32) * 0.5).min(1.5);
    if new_account {
        score -= 2.0;
    }
    if photos.is_some_and(|r| r.internet_photo) {
        score = (score - 3.0).min(2.5);
    }
    (score / 2.0).round().clamp(1.0, 5.0) as u8
}

fn is_redundant_note(norm: &str) -> bool {
    [
        "щойно створен",
        "новий акаунт",
        "новий аккаунт",
        "немає фото",
        "відсутні фото",
        "відсутнє фото",
        "фото санвузл",
        "фото ванн",
        "фото кухн",
    ]
    .iter()
    .any(|kw| norm.contains(kw))
}

pub(crate) fn merge_notes(text_notes: &[String], photos: Option<&PhotoReview>) -> Vec<String> {
    let mut out = Vec::new();
    // When photo review ran, it already read the full post text: use its notes alone to avoid duplicates.
    let source: &[String] = match photos {
        Some(r) => &r.notes,
        None => text_notes,
    };
    for note in source {
        let trimmed = note.trim();
        if trimmed.is_empty() {
            continue;
        }
        let norm = crate::parse::normalize(trimmed);
        if is_redundant_note(&norm) {
            continue;
        }
        if !out.iter().any(|existing: &String| crate::parse::normalize(existing) == norm) {
            out.push(trimmed.to_string());
            if out.len() >= 3 {
                break;
            }
        }
    }
    out
}

/// 25000 -> "25 000".
fn thousands(n: u32) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push(' ');
        }
        out.push(c);
    }
    out
}

impl Listing {
    /// Unified card in blocks separated by a blank line: source badge, price and place, the flat, who rents and how to
    /// call, the link, then every missing fact on its own line. Empty blocks are left out.
    /// ```text
    /// 🦊 LUN
    ///
    /// 💰 550 $ ≈ 25 355 грн
    /// 📍 вул. Євгена Коновальця · Франківський р-н
    ///
    /// 🏠 2 кімн. · 47 м²
    /// 🪜 поверх 6 з 9
    ///
    /// 👤 власник
    /// 📞 +380…
    ///
    /// 🔗 https://t.me/orendakvartyr_ua/247032
    ///
    /// ❔ не вказано: опалення
    /// ```
    /// Inline URL buttons for the card: `[source link]` and optional `[🗺️ Maps]`.
    pub fn buttons(&self, place: &Place, coords: Option<(f64, f64)>) -> Vec<(String, String)> {
        let mut out = Vec::new();
        let src_label = if self.url.starts_with("https://t.me/") {
            "⭐️ Telegram"
        } else if self.url.contains("dom.ria.com") {
            "📘 Dom.ria"
        } else if self.url.contains("rieltor.ua") || self.url.contains("lun.ua") {
            "🦊 LUN"
        } else if !self.source.is_empty() {
            self.source
        } else {
            "🔗 Оголошення"
        };
        if !self.url.is_empty() {
            out.push((src_label.to_string(), self.url.clone()));
        }
        if let Some(map) = maps_url(place, coords) {
            out.push(("🗺️ Maps".to_string(), map));
        }
        out
    }

    pub fn card(&self, p: &Parsed, place: &Place, rates: Option<Rates>) -> String {
        self.card_full(p, place, self.phone.as_deref(), rates, None, &[], self.coords, None, self.published_unix)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn card_full(
        &self,
        p: &Parsed,
        place: &Place,
        phone: Option<&str>,
        rates: Option<Rates>,
        photos: Option<&PhotoReview>,
        text_notes: &[String],
        _coords: Option<(f64, f64)>,
        max_price_uah: Option<u32>,
        posted_unix: Option<i64>,
    ) -> String {
        let (mut warnings, mut head, mut flat, mut review, mut contact, mut room_lines, mut gemini_notes) = (
            Vec::new(),
            Vec::new(),
            Vec::new(),
            Vec::new(),
            Vec::new(),
            Vec::new(),
            Vec::new(),
        );
        let mut missing = Vec::new();
        let new_acc = is_new_account(&self.url, &self.text);

        if photos.is_some_and(|r| r.internet_photo) {
            warnings.push("🚨 КАРТИНКА З ІНТЕРНЕТУ".to_string());
        }
        if new_acc {
            warnings.push("⚠️ підозрілий акаунт: щойно створений (можливо шахраї)".to_string());
        }

        match p.price {
            Some(pr) if pr.currency == Currency::Uah => head.push(format!("💰 {} грн", thousands(pr.amount))),
            Some(pr) => {
                let sym = if pr.currency == Currency::Usd { "$" } else { "€" };
                let uah = rates.map(|r| format!(" ≈ {} грн", thousands(r.to_uah(pr)))).unwrap_or_default();
                head.push(format!("💰 {} {sym}{uah}", thousands(pr.amount)));
            }
            None => missing.push("❔ не вказано: ціна"),
        }

        match place {
            Place::Street(s) => head.push(format!("📍 вул. {s} · Франківський р-н")),
            Place::DistrictOnly => {
                head.push("📍 Франківський р-н".to_string());
                missing.push("❔ не вказано: вулиця");
            }
            Place::Outside => head.push("📍 ⛔ поза зоною".to_string()), // only in unfiltered test cards
        }

        let mut rooms = Vec::new();
        match (p.studio, p.rooms) {
            (true, _) => rooms.push("студія 1 кімн.".to_string()),
            (false, Some(r)) => rooms.push(format!("{r} кімн.")),
            (false, None) => missing.push("❔ не вказано: кімнати"),
        }
        match p.area {
            Some(a) => rooms.push(format!("{a} м²")),
            None => missing.push("❔ не вказано: площа"),
        }
        if !rooms.is_empty() {
            flat.push(format!("🏠 {}", rooms.join(" · ")));
        }

        match p.floor {
            Some((f, Some(t))) => flat.push(format!("🪜 поверх {f} з {t}")),
            Some((f, None)) => {
                flat.push(format!("🪜 поверх {f}"));
                missing.push("❔ не вказано: поверховість");
            }
            None => missing.push("❔ не вказано: поверх"),
        }

        match p.heating {
            Heating::Individual => flat.push("🔥 індивідуальне опалення".to_string()),
            Heating::Central => flat.push("🏢 центральне опалення".to_string()),
            Heating::Unknown => missing.push("❔ не вказано: опалення"),
        }

        if let Some(r) = photos {
            match r.remont.as_str() {
                "novobudova" => review.push("✅ Новобудова".to_string()),
                "norm" => review.push("✅ Норм ремонт".to_string()),
                "babkin" => review.push("🚩 Бабкин ремонт".to_string()),
                "vsratyi" => review.push("🚩 Всратий ремонт".to_string()),
                _ => review.push("❔ Ремонт невідомо".to_string()),
            }
            match r.double_bed.as_str() {
                "yes" => review.push("✅ Двоспальне ліжко".to_string()),
                "no" => review.push("🚩 Немає ліжка".to_string()),
                _ => review.push("❔ Двоспальне ліжко невідомо".to_string()),
            }
            match r.bathtub.as_str() {
                "bathtub" => review.push("✅ Ванна".to_string()),
                "shower" => review.push("🚩 Душ (немає ванни)".to_string()),
                _ => review.push("❔ Ванна чи душ невідомо".to_string()),
            }
            match r.washing_machine.as_str() {
                "front_load" => review.push("✅ Пральна машина".to_string()),
                "top_load" => review.push("🚩 Пралка вертикальна (завантаження зверху)".to_string()),
                "none" => review.push("🚩 Немає пральної машини".to_string()),
                _ => review.push("❔ Пральна машина невідомо".to_string()),
            }

            let mark = |ok: bool, name: &str| format!("{} {name}", if ok { "✅" } else { "❔" });
            room_lines.push("📸 Фото кімнат:".to_string());
            let room_count = p.rooms.unwrap_or(1);
            if room_count <= 1 {
                room_lines.push(mark(r.rooms.rooms_shown >= 1, "Кімната"));
            } else {
                room_lines.push(mark(r.rooms.rooms_shown >= 1, "Кімната 1"));
                room_lines.push(mark(r.rooms.rooms_shown >= 2, "Кімната 2"));
                if room_count >= 3 {
                    room_lines.push(mark(r.rooms.rooms_shown >= 3, "Кімната 3"));
                }
            }
            room_lines.push(mark(r.rooms.kitchen, "Кухня"));
            room_lines.push(mark(r.rooms.bathroom, "Ванна"));
            room_lines.push(mark(r.rooms.balcony, "Балкон"));
        }

        let merged_notes = merge_notes(text_notes, photos);
        if !merged_notes.is_empty() {
            gemini_notes.push("🤖 Gemini каже:".to_string());
            for (i, note) in merged_notes.iter().enumerate() {
                gemini_notes.push(format!("{}) {note}", i + 1));
            }
        }

        match p.seller {
            Seller::Owner => contact.push("👤 власник".to_string()),
            Seller::Agency => contact.push("🤝 рієлтор".to_string()),
            Seller::Unknown => missing.push("❔ не вказано: власник чи рієлтор"),
        }

        if let Some(phone) = phone {
            contact.push(format!("📞 {phone}"));
        }

        if let Some(ts) = posted_unix {
            contact.push(format!("🕒 {}", format_kyiv_time(ts)));
        }

        contact.extend(missing.into_iter().map(String::from));

        let mut source: Vec<String> = Vec::new();
        let rating = max_price_uah.map(|cap| {
            let s = score_flat(p, rates, cap, new_acc, photos, merged_notes.len());
            let dot = if s >= 4 { "🟢" } else if s == 3 { "🟡" } else { "🔴" };
            format!("{dot} {s}/5")
        });
        match (self.source.is_empty(), rating) {
            (false, Some(r)) => source.push(format!("{} · {r}", self.source)),
            (false, None) => source.push(self.source.to_string()),
            (true, Some(r)) => source.push(r),
            (true, None) => {}
        }
        [source, warnings, head, flat, review, room_lines, gemini_notes, contact]
            .into_iter()
            .filter(|b| !b.is_empty())
            .map(|b| b.join("\n"))
            .collect::<Vec<_>>()
            .join("\n\n")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse::parse;
    use crate::zone::place;

    #[test]
    fn card_format() {
        let text = "Оренда 2-кімн, вул. Коновальця 5\n6/9 поверх 47 кв м\nІндивідуальне опалення\nЦіна 550$\n#Власник\n097-13-12-911";
        let l = Listing {
            id: 7,
            url: "https://t.me/c/7".into(),
            text: text.into(),
            phone: crate::parse::phone(text),
            ..Default::default()
        };
        let card = l.card(&parse(text), &place(text), Some(Rates { usd: 45.0, eur: 50.0 }));
        assert_eq!(
            card,
            "💰 550 $ ≈ 24 750 грн\n📍 вул. Євгена Коновальця · Франківський р-н\n\n\
             🏠 2 кімн. · 47 м²\n🪜 поверх 6 з 9\n🔥 індивідуальне опалення\n\n\
             👤 власник\n📞 +380971312911"
        );
        let btns = l.buttons(&place(text), None);
        assert_eq!(btns.len(), 2);
        assert_eq!(btns[0], ("⭐️ Telegram".into(), "https://t.me/c/7".into()));
        assert_eq!(btns[1].0, "🗺️ Maps");
    }

    #[test]
    fn card_from_homierentbot() {
        // Real @homierentbot message (shortened).
        let text = "450 $\nФранківський район · вул. Героїв УПА Перша\nКімнат — 1\nПлоща — 20 м² (кухня 3 м²)\n\
                    Поверх — 5 з 5\n\n🐾 БЕЗ тварин\n🔥 електроопалення\n🧺 пральна машина\n\nРієлтор\nOLX";
        let l = Listing { id: 1, url: "https://www.olx.ua/d/uk/obyavlenie/x.html".into(), text: text.into(), ..Default::default() };
        let card = l.card(&parse(text), &place(text), Some(Rates { usd: 45.0, eur: 50.0 }));
        assert_eq!(
            card,
            "💰 450 $ ≈ 20 250 грн\n📍 вул. Героїв УПА · Франківський р-н\n\n\
             🏠 1 кімн. · 20 м²\n🪜 поверх 5 з 5\n🔥 індивідуальне опалення\n\n\
             🤝 рієлтор"
        );
    }

    #[test]
    fn card_starts_with_source_badge() {
        let text = "Оренда 1к, вул. Коновальця 5, 15000 грн";
        let l = Listing { url: "https://t.me/c/7".into(), text: text.into(), source: "⭐️ Viktor", ..Default::default() };
        assert!(l.card(&parse(text), &place(text), None).starts_with("⭐️ Viktor\n\n💰 15 000 грн\n"));
    }

    #[test]
    fn card_flags_missing() {
        let text = "Здам студію, Франківський район";
        let l = Listing { id: 7, url: "https://t.me/c/7".into(), text: text.into(), ..Default::default() };
        let card = l.card(&parse(text), &place(text), None);
        assert_eq!(
            card,
            "📍 Франківський р-н\n\n🏠 студія 1 кімн.\n\n\
             ❔ не вказано: ціна\n❔ не вказано: вулиця\n❔ не вказано: площа\n❔ не вказано: поверх\n\
             ❔ не вказано: опалення\n❔ не вказано: власник чи рієлтор"
        );
    }

    #[test]
    fn card_full_renders_warnings_photo_review_and_room_rules() {
        use crate::agy::PhotoRooms;
        let text = "17 500 грн\nФранківський район · вул. Сахарова\nКімнат — 1\nПлоща — 38 м²\nПоверх — 3 з 5\n\n\
                    Можливо власник: акаунт щойно створений. Про комісію уточни при дзвінку\nOLX";
        let l = Listing {
            url: "https://www.olx.ua/d/uk/obyavlenie/x.html".into(),
            text: text.into(),
            source: "🧢 OLX",
            ..Default::default()
        };
        let review = PhotoReview {
            not_flat: false,
            rented: false,
            internet_photo: true,
            remont: "babkin".into(),
            double_bed: "yes".into(),
            bathtub: "shower".into(),
            washing_machine: "top_load".into(),
            rooms: PhotoRooms {
                rooms_shown: 1,
                bathroom: true,
                kitchen: true,
                balcony: false,
            },
            notes: vec![
                "Підозра на фейк: акаунт щойно створений".into(),
                "Немає фото санвузла".into(),
                "Видно цвіль у ванній".into(),
            ],
            heating: None,
            seller: None,
            area: None,
            floors_total: None,
            phone: None,
        };
        let text_notes = vec!["Підозра на фейк (щойно створений акаунт)".into()];
        let card = l.card_full(
            &parse(text),
            &place(text),
            None,
            None,
            Some(&review),
            &text_notes,
            Some((49.830000, 24.004000)),
            Some(25000),
            Some(1_798_036_800), // 2026-12-23 14:40 UTC -> 23.12 16:40 Kyiv
        );
        assert!(card.starts_with("🧢 OLX · 🔴 1/5"));
        assert!(card.contains("\n\n🚨 КАРТИНКА З ІНТЕРНЕТУ\n⚠️ підозрілий акаунт"));
        assert!(card.contains(
            "🚩 Бабкин ремонт\n✅ Двоспальне ліжко\n🚩 Душ (немає ванни)\n🚩 Пралка вертикальна (завантаження зверху)"
        ));
        assert!(card.contains("📸 Фото кімнат:\n✅ Кімната\n✅ Кухня\n✅ Ванна\n❔ Балкон"));
        assert!(!card.contains("Кімната 2"));
        assert!(card.contains("🤖 Gemini каже:\n1) Видно цвіль у ванній"));
        assert!(card.contains("🕒 23.12 16:40"));
        assert!(!card.contains("Немає фото санвузла"));
        assert!(!card.contains("перевірено Gemini"));
        let btns = l.buttons(&place(text), Some((49.830000, 24.004000)));
        assert_eq!(btns[0], ("🧢 OLX".into(), "https://www.olx.ua/d/uk/obyavlenie/x.html".into()));
        assert_eq!(btns[1], ("🗺️ Maps".into(), "https://maps.google.com/?q=49.830000,24.004000".into()));
    }
}
