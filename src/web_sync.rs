//! Best-effort push of bot-delivered listings to `flats-web` (`POST /api/ingest`).
//! Enabled only when `WEB_INGEST_URL` and `WEB_INGEST_TOKEN` are set.

use crate::agy::{self, PhotoReview};
use crate::listing::{self, Listing};
use crate::parse::{Currency, Heating, Parsed, Seller};
use crate::rates::Rates;
use crate::tg::PhotoData;
use crate::zone::{self, Place};
use serde_json::{Value, json};
use std::time::Duration;

pub struct Evaluated {
    pub card: String,
    pub buttons: Vec<(String, String)>,
    pub parsed: Parsed,
    pub place: Place,
    pub coords: Option<(f64, f64)>,
    pub phone: Option<String>,
    pub review: Option<PhotoReview>,
    pub text_notes: Vec<String>,
    pub max_price_uah: u32,
    pub published_unix: i64,
    pub rates: Option<Rates>,
}

fn format_iso8601_utc(unix: i64) -> String {
    let days = unix.div_euclid(86_400);
    let secs = unix.rem_euclid(86_400);
    let hour = secs / 3600;
    let min = (secs % 3600) / 60;
    let sec = secs % 60;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{min:02}:{sec:02}Z")
}

fn detect_source(l: &Listing) -> (&'static str, &'static str) {
    if l.url.contains("dom.ria.com") {
        ("domria", "DOM.RIA")
    } else if l.url.contains("olx.") || l.source.contains("OLX") {
        ("olx", "OLX")
    } else if l.url.contains("lun.ua") || l.source.contains("LUN") {
        ("lun", "ЛУН")
    } else {
        ("viktor", "Viktor")
    }
}

fn enum_or_unknown<'a>(val: &'a str, allowed: &[&str]) -> &'a str {
    if allowed.contains(&val) { val } else { "unknown" }
}

pub fn build_payload(l: &Listing, ev: &Evaluated, photos: &[PhotoData]) -> Value {
    let (source, source_label) = detect_source(l);
    let id = format!("bot-{source}-{}", l.id);
    let external_id = l.id.to_string();

    let url = if l.url.starts_with("http://") || l.url.starts_with("https://") {
        l.url.as_str()
    } else {
        "https://t.me/orendakvartyr_ua"
    };

    let (price_amount, price_currency, price_uah, price_usd) = match ev.parsed.price {
        Some(pr) => {
            let cur = match pr.currency {
                Currency::Uah => "UAH",
                Currency::Usd => "USD",
                Currency::Eur => "EUR",
            };
            let uah = match ev.rates {
                Some(r) => r.to_uah(pr),
                None => match pr.currency {
                    Currency::Uah => pr.amount,
                    Currency::Usd => (pr.amount as f64 * 41.5).round() as u32,
                    Currency::Eur => (pr.amount as f64 * 45.0).round() as u32,
                },
            };
            let usd = match pr.currency {
                Currency::Usd => pr.amount,
                _ => ((uah as f64) / 41.5).round() as u32,
            };
            (pr.amount, cur, uah, usd)
        }
        None => (0, "UAH", 0, 0),
    };

    let street = match &ev.place {
        Place::Street(s) => Some(s.clone()),
        _ => None,
    };
    let house = street
        .as_deref()
        .and_then(|s| zone::house_number(&l.text, s, &l.url));
    let in_zone = !matches!(ev.place, Place::Outside);

    let first_line = l
        .text
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|s| s.chars().take(120).collect::<String>());
    let title = first_line.unwrap_or_else(|| {
        let rooms_prefix = match (ev.parsed.studio, ev.parsed.rooms) {
            (true, _) => "Студія".to_string(),
            (false, Some(r)) => format!("{r}-кімн. квартира"),
            _ => "Квартира".to_string(),
        };
        match &street {
            Some(st) => format!("{rooms_prefix}, вул. {st}"),
            None => rooms_prefix,
        }
    });

    let heating = match ev.parsed.heating {
        Heating::Individual => "individual",
        Heating::Central => "central",
        Heating::Unknown => "unknown",
    };
    let seller = match ev.parsed.seller {
        Seller::Owner => "owner",
        Seller::Agency => "agency",
        Seller::Unknown => "unknown",
    };

    let new_account = listing::is_new_account(&l.url, &l.text);
    let notes = listing::merge_notes(&ev.text_notes, ev.review.as_ref());
    let score = listing::score_flat(
        &ev.parsed,
        ev.rates,
        ev.max_price_uah,
        new_account,
        ev.review.as_ref(),
        notes.len(),
    );
    let missing = listing::missing_fields(&ev.parsed, &ev.place, ev.phone.as_deref(), &l.url);

    let (
        internet_photo,
        remont,
        double_bed,
        bathtub,
        washing_machine,
        rooms_shown,
        has_kitchen,
        has_bathroom,
        has_balcony,
    ) = match &ev.review {
        Some(r) => (
            r.internet_photo,
            enum_or_unknown(&r.remont, &["novobudova", "norm", "babkin", "vsratyi"]),
            enum_or_unknown(&r.double_bed, &["yes", "no"]),
            enum_or_unknown(&r.bathtub, &["bathtub", "shower"]),
            enum_or_unknown(&r.washing_machine, &["front_load", "top_load", "none"]),
            r.rooms.rooms_shown,
            r.rooms.kitchen,
            r.rooms.bathroom,
            r.rooms.balcony,
        ),
        None => (false, "unknown", "unknown", "unknown", "unknown", 0, false, false, false),
    };

    let mut photo_urls = Vec::new();
    let mut photo_files = Vec::new();
    for (idx, p) in photos.iter().enumerate() {
        match p {
            PhotoData::Url(u) => photo_urls.push(u.clone()),
            PhotoData::Bytes(b) => {
                if !b.is_empty() {
                    photo_files.push(json!({
                        "filename": format!("{id}_{idx}.jpg"),
                        "base64": agy::base64_encode(b),
                    }));
                }
            }
        }
    }

    json!({
        "id": id,
        "externalId": external_id,
        "source": source,
        "sourceLabel": source_label,
        "url": url,
        "title": title,
        "priceAmount": price_amount,
        "priceCurrency": price_currency,
        "priceUah": price_uah,
        "priceUsd": price_usd,
        "street": street,
        "house": house,
        "district": "Франківський",
        "inZone": in_zone,
        "lat": ev.coords.map(|(lat, _)| lat),
        "lon": ev.coords.map(|(_, lon)| lon),
        "rooms": ev.parsed.rooms,
        "studio": ev.parsed.studio,
        "floor": ev.parsed.floor.map(|(f, _)| f),
        "floorsTotal": ev.parsed.floor.and_then(|(_, t)| t),
        "area": ev.parsed.area,
        "heating": heating,
        "seller": seller,
        "phone": ev.phone,
        "publishedAt": format_iso8601_utc(ev.published_unix),
        "score": score,
        "internetPhoto": internet_photo,
        "newAccount": new_account,
        "remont": remont,
        "doubleBed": double_bed,
        "bathtub": bathtub,
        "washingMachine": washing_machine,
        "roomsShown": rooms_shown,
        "hasKitchen": has_kitchen,
        "hasBathroom": has_bathroom,
        "hasBalcony": has_balcony,
        "geminiNotes": notes,
        "missingFields": missing,
        "rawText": l.text,
        "photos": photo_urls,
        "photoFilesBase64": photo_files,
    })
}

pub async fn push_to_web(http: &reqwest::Client, l: &Listing, ev: &Evaluated, photos: &[PhotoData]) {
    let Ok(url) = std::env::var("WEB_INGEST_URL") else {
        return;
    };
    let Ok(token) = std::env::var("WEB_INGEST_TOKEN") else {
        return;
    };
    let url = url.trim();
    let token = token.trim();
    if url.is_empty() || token.is_empty() {
        return;
    }

    let payload = build_payload(l, ev, photos);
    match http
        .post(url)
        .bearer_auth(token)
        .timeout(Duration::from_secs(12))
        .json(&payload)
        .send()
        .await
    {
        Ok(res) if res.status().is_success() => {}
        Ok(res) => {
            let status = res.status();
            let body = res.text().await.unwrap_or_default();
            eprintln!("web_sync {}: HTTP {status}: {body}", l.id);
        }
        Err(e) => eprintln!("web_sync {}: {e:#}", l.id),
    }
}

#[cfg(test)]
mod tests {
    use super::format_iso8601_utc;

    #[test]
    fn iso8601_formats_epoch_and_known_date() {
        assert_eq!(format_iso8601_utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_iso8601_utc(1_766_836_800), "2025-12-27T12:00:00Z");
    }
}
