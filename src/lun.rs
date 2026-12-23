//! LUN (lun.ua) listing pages. No API: the server-rendered page embeds its cards as JSON in the
//! Next.js payload (`self.__next_f.push([1,"…"])`), with price, rooms, floor, heating, coordinates,
//! phones, photos and the link to the source site. robots.txt allows these paths (no `?` query).
//!
//! Only rieltor.ua listings are kept: OLX and dom.ria reach us through @homierentbot with better data.

use crate::listing::{self, Listing, Photo};
use crate::parse::{Currency, Heating, Parsed, Price, Seller};
use crate::zone::{self, Place};
use anyhow::{Context, Result};
use regex::Regex;
use serde::Deserialize;
use std::sync::LazyLock;

/// Photos collected per flat (up to 10 for Gemini inspection; delivery sends up to 5).
const MAX_PHOTOS: usize = 10;
const IMAGE_BASE: &str = "https://market-images.lunstatic.net/lun-ua/1200/1200/images/";

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Card {
    id: i64,
    /// String or number, depending on the card.
    group_id: Option<serde_json::Value>,
    url_raw: Option<String>,
    price: Option<f64>,
    currency: Option<String>,
    room_count: Option<u8>,
    area_total: Option<f32>,
    floor: Option<u8>,
    floor_count: Option<u8>,
    heating_system_name: Option<String>,
    is_owner: Option<bool>,
    header: Option<String>,
    /// Address line: "Трускавецька вул., 2-В, Франківський, Львів, …". `header` can be an ad title instead.
    geo: Option<String>,
    text: Option<String>,
    site: Option<Site>,
    /// [lon, lat]
    location: Option<Vec<f64>>,
    /// Both can be null.
    images: Option<Vec<Image>>,
    phones: Option<Vec<String>>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Site {
    internal_name: String,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Image {
    /// "offers/123" for LUN-hosted photos; a number for OLX ones (another host, and OLX is skipped).
    image_id: serde_json::Value,
}

static PUSH: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)"#).unwrap());

/// Fetch one LUN listing page; newest cards first, rieltor.ua ones only.
pub async fn fetch(http: &reqwest::Client, page: &str) -> Result<Vec<Listing>> {
    let html = http
        .get(page)
        .header("User-Agent", "telegram-lviv-flat-rent-bot (personal, polls every 1 min)")
        .send()
        .await?
        .error_for_status()?
        .text()
        .await?;
    let mut cards = cards(&html)?;
    cards.sort_by_key(|c| std::cmp::Reverse(c.id));
    Ok(cards.into_iter().filter(is_rieltor).map(listing).collect())
}

fn is_rieltor(c: &Card) -> bool {
    c.site.as_ref().is_some_and(|s| s.internal_name.contains("rieltor"))
        || c.url_raw.as_deref().is_some_and(|u| u.contains("rieltor.ua"))
}

/// The page's `realties.cards` array.
fn cards(html: &str) -> Result<Vec<Card>> {
    let mut payload = String::new();
    for c in PUSH.captures_iter(html) {
        payload.push_str(&serde_json::from_str::<String>(&c[1])?);
    }
    let realties = payload.find(r#""realties":{"#).context("LUN: no realties on page (layout changed?)")?;
    let cards_key = realties
        + payload[realties..]
            .find(r#""cards":["#)
            .context("LUN: no cards on page (layout changed?)")?;
    let start = cards_key + r#""cards":"#.len();
    // Parse just the first JSON value after `"cards":` and ignore the rest of the payload.
    let mut de = serde_json::Deserializer::from_str(&payload[start..]).into_iter::<Vec<serde_json::Value>>();
    let raw = de.next().context("LUN: empty cards")?.context("LUN: cards JSON")?;
    // One odd card must not hide the others.
    Ok(raw
        .into_iter()
        .filter_map(|v| serde_json::from_value(v).inspect_err(|e| eprintln!("LUN card skipped: {e}")).ok())
        .collect())
}

/// "Княгині Ольги вул., 120-а, Франківський…" -> "Княгині Ольги".
fn street_name(address: &str) -> String {
    let first = address.split(',').next().unwrap_or_default();
    first.split_whitespace().filter(|w| !matches!(*w, "вул." | "вул" | "вулиця")).collect::<Vec<_>>().join(" ")
}

fn listing(c: Card) -> Listing {
    let currency = match c.currency.as_deref() {
        Some("usd") => Some(Currency::Usd),
        Some("eur") => Some(Currency::Eur),
        Some("uah") => Some(Currency::Uah),
        _ => None,
    };
    let facts = Parsed {
        price: c.price.zip(currency).map(|(p, currency)| Price { amount: p.round() as u32, currency }),
        rooms: c.room_count,
        studio: false,
        floor: c.floor.filter(|f| *f >= 1).map(|f| (f, c.floor_count)),
        area: c.area_total,
        heating: match c.heating_system_name.as_deref() {
            Some(h) if h.contains("individual") || h.contains("autonom") => Heating::Individual,
            Some(h) if h.contains("central") => Heating::Central,
            _ => Heating::Unknown,
        },
        seller: match c.is_owner {
            Some(true) => Seller::Owner,
            Some(false) => Seller::Agency,
            None => Seller::Unknown,
        },
        not_flat: false,
        rented: false,
    };
    let address = c.geo.as_deref().or(c.header.as_deref()).unwrap_or_default();
    let street = street_name(address);
    // Coordinates decide when LUN has them: a street name alone over-matches (Княгині Ольги runs far
    // south of the zone). Without coordinates, fall back to the street name.
    let place = match c.location.as_deref() {
        Some([lon, lat]) if zone::in_zone(*lat, *lon) => Place::Street(street),
        Some([_, _]) => Place::Outside,
        _ => match zone::place(&format!("вул. {street}")) {
            Place::Street(_) => Place::Street(street),
            _ => Place::Outside,
        },
    };
    let coords = match c.location.as_deref() {
        Some([lon, lat]) => Some((*lat, *lon)),
        _ => None,
    };
    let url = c.url_raw.unwrap_or_else(|| "https://lun.ua/".into());
    Listing {
        id: c.id,
        source: listing::badge(&url, "🦊 LUN"),
        url,
        text: c.text.unwrap_or_default(),
        photos: c
            .images
            .unwrap_or_default()
            .iter()
            .filter_map(|i| i.image_id.as_str())
            .take(MAX_PHOTOS)
            .map(|id| Photo::Url(format!("{IMAGE_BASE}{id}.jpg")))
            .collect(),
        send_album: true,
        facts: Some(facts),
        place: Some(place),
        coords,
        published_unix: None,
        phone: c.phones.unwrap_or_default().first().map(|p| format!("+{}", p.trim_start_matches('+'))),
        // The same flat on several sites shares a group.
        key: Some(format!("lun:{}", c.group_id.map(|g| g.to_string().trim_matches('"').to_string()).unwrap_or_else(|| c.id.to_string()))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Minimal page in LUN's real shape (escaped JSON inside a script push).
    fn page(cards: &str) -> String {
        let payload = format!(r#"31:["$","$L32",null,{{"realties":{{"cards":{cards},"nearbyCards":[]}}}}]"#);
        format!("<script>self.__next_f.push([1,{}])</script>", serde_json::to_string(&payload).unwrap())
    }

    #[test]
    fn parses_cards_and_keeps_only_rieltor() {
        let html = page(
            r#"[{"id":4731263865,"groupId":"g1","urlRaw":"https://rieltor.ua/lvov/flats-rent/view/13195052/",
                "price":500,"currency":"usd","roomCount":2,"areaTotal":73,"floor":3,"floorCount":15,
                "heatingSystemName":"individual","isOwner":false,"header":"Мельника вул., 5",
                "text":"Здається квартира","site":{"internalName":"rieltor.ua"},"location":[24.004,49.830],
                "images":[{"imageId":"offers/1"},{"imageId":"offers/2"}],"phones":["380979072029"]},
               {"id":2,"urlRaw":"https://www.olx.ua/d/x.html","site":{"internalName":"olx.ua"}},
               {"id":3,"urlRaw":"https://dom.ria.com/uk/realty-x-1.html","site":{"internalName":"dom.ria.com"}}]"#,
        );
        let cards = cards(&html).unwrap();
        assert_eq!(cards.len(), 3);
        let l: Vec<Listing> = cards.into_iter().filter(is_rieltor).map(listing).collect();
        assert_eq!(l.len(), 1);
        let l = &l[0];
        let f = l.facts.as_ref().unwrap();
        assert_eq!(f.price, Some(Price { amount: 500, currency: Currency::Usd }));
        assert_eq!((f.rooms, f.floor, f.heating), (Some(2), Some((3, Some(15))), Heating::Individual));
        assert_eq!(l.place, Some(Place::Street("Мельника".into())));
        assert_eq!(l.phone.as_deref(), Some("+380979072029"));
        assert_eq!(l.url, "https://rieltor.ua/lvov/flats-rent/view/13195052/");
        assert!(matches!(&l.photos[0], Photo::Url(u) if u.ends_with("images/offers/1.jpg")));
        assert_eq!(l.key.as_deref(), Some("lun:g1"));
    }

    #[test]
    fn coordinates_decide_and_dom_ria_gets_its_badge() {
        let html = page(
            r#"[{"id":1,"urlRaw":"https://dom.ria.com/uk/realty-x-35125207.html","header":"Довгострокова оренда 1к Квартира",
                "geo":"Художня вул., 3, Франківський, Львів","location":[24.0012,49.8303],"site":{"internalName":"dom.ria.com"}},
               {"id":2,"urlRaw":"https://rieltor.ua/lvov/flats-rent/view/1/","header":"Княгині Ольги вул., 120-а",
                "geo":"Княгині Ольги вул., 120-а, Франківський, Львів","location":[23.9985,49.8040]}]"#,
        );
        let l: Vec<Listing> = cards(&html).unwrap().into_iter().map(listing).collect();
        // Ad title in `header` is ignored: the street comes from `geo`.
        assert_eq!(l[0].place, Some(Place::Street("Художня".into())));
        assert_eq!(l[0].source, "📘 Dom.ria");
        // A listed street, but the far south end, outside the zone.
        assert_eq!(l[1].place, Some(Place::Outside));
        assert_eq!(l[1].source, "🦊 LUN");
    }

    #[test]
    fn parses_cards_with_prefix_fields_inside_realties() {
        let payload = r#"31:["$","$L65",null,{"realties":{"residentialComplexCards":[],"totalResidentialComplexGroupedCount":0,"cards":[{"id":4731791947,"urlRaw":"https://rieltor.ua/lvov/flats-rent/view/13321066/","price":550,"currency":"usd","roomCount":1,"site":{"internalName":"rieltor.ua"}}]}}]"#;
        let html = format!("<script>self.__next_f.push([1,{}])</script>", serde_json::to_string(payload).unwrap());
        let parsed = cards(&html).unwrap();
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].id, 4731791947);
    }
}
