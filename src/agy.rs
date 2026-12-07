//! Fallback structured extraction via `agy-runner` (`AGY_RUNNER_URL`) when regex parsing
//! misses fields, hits misspelled street names, or sees ambiguous descriptions.

use crate::filter::Skip;
use crate::parse::{Currency, Heating, Parsed, Price, Seller, normalize};
use crate::zone::{self, Place};
use anyhow::{Context, Result, bail};
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;

#[derive(Clone)]
pub struct Client {
    http: reqwest::Client,
    url: String,
}

#[derive(Debug, Deserialize)]
pub struct AgyResult {
    pub is_offer: bool,
    pub rented: bool,
    pub not_flat: bool,
    pub street: Option<String>,
    pub in_frankivskyi: bool,
    pub price_amount: Option<u32>,
    pub price_currency: Option<String>,
    pub rooms: Option<u8>,
    pub studio: bool,
    pub floor: Option<u8>,
    pub floors_total: Option<u8>,
    pub area: Option<f32>,
    pub heating: String,
    pub seller: String,
}

impl Client {
    pub fn from_env(http: reqwest::Client) -> Option<Self> {
        let url = std::env::var("AGY_RUNNER_URL").ok()?;
        let url = url.trim().trim_end_matches('/').to_string();
        if url.is_empty() {
            return None;
        }
        Some(Self { http, url })
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub async fn analyze(&self, text: &str) -> Result<AgyResult> {
        let streets = zone::street_names().join(", ");
        let prompt = format!(
            "Extract Lviv flat-rent listing facts from this Ukrainian post. \
             Fix misspelled/transliterated/abbreviated street names. \
             If the street is one of these zone streets, return its exact canonical name from the list; \
             if it is another street in Lviv, return that street name; if no street is named, return null.\n\
             Zone streets: {streets}\n\n\
             Rules:\n\
             - is_offer=false if the author is seeking/looking for a flat (not renting one out) or if it's pure news/spam.\n\
             - rented=true if already rented (здано/стоп/неактуально).\n\
             - not_flat=true if house, part of house, room in dorm, garage, office, or commercial space.\n\
             - in_frankivskyi=true if located in Франківський district (or one of the zone streets).\n\n\
             Post:\n{text}"
        );

        let schema = json!({
            "type": "object",
            "properties": {
                "is_offer": { "type": "boolean" },
                "rented": { "type": "boolean" },
                "not_flat": { "type": "boolean" },
                "street": { "type": ["string", "null"] },
                "in_frankivskyi": { "type": "boolean" },
                "price_amount": { "type": ["integer", "null"] },
                "price_currency": { "type": ["string", "null"], "enum": ["UAH", "USD", "EUR", null] },
                "rooms": { "type": ["integer", "null"] },
                "studio": { "type": "boolean" },
                "floor": { "type": ["integer", "null"] },
                "floors_total": { "type": ["integer", "null"] },
                "area": { "type": ["number", "null"] },
                "heating": { "type": "string", "enum": ["individual", "central", "unknown"] },
                "seller": { "type": "string", "enum": ["owner", "agency", "unknown"] }
            },
            "required": ["is_offer", "rented", "not_flat", "in_frankivskyi", "studio", "heating", "seller"]
        });

        let resp = self
            .http
            .post(format!("{}/run", self.url))
            .timeout(Duration::from_secs(60))
            .json(&json!({
                "prompt": prompt,
                "json_schema": schema,
                "effort": "low",
                "timeout": 45
            }))
            .send()
            .await
            .context("agy-runner request")?;

        let status = resp.status();
        let body: Value = resp.json().await.context("agy-runner json")?;
        if !status.is_success() || !body["ok"].as_bool().unwrap_or(false) {
            bail!("agy-runner {status}: {}", body["error"].as_str().unwrap_or("failed"));
        }

        extract_result(&body["result"]).context("parse agy-runner structured output")
    }
}

fn extract_result(val: &Value) -> Result<AgyResult> {
    for candidate in [&val["structured_output"], &val["result"], val] {
        if candidate.is_object() {
            if let Ok(parsed) = serde_json::from_value::<AgyResult>(candidate.clone()) {
                return Ok(parsed);
            }
        }
        if let Some(s) = candidate.as_str() {
            let trimmed = s.trim().trim_start_matches("```json").trim_start_matches("```").trim_end_matches("```").trim();
            if let Ok(parsed) = serde_json::from_str::<AgyResult>(trimmed) {
                return Ok(parsed);
            }
        }
    }
    bail!("no matching AgyResult in {val}")
}

/// Only invoke `agy-runner` when the post looks like a flat-rent message and regex missed key data.
pub fn should_fallback(text: &str, p: &Parsed, place: &Place) -> bool {
    if text.chars().count() < 40 {
        return false;
    }
    let has_facts = p.price.is_some() || p.rooms.is_some() || p.area.is_some() || p.floor.is_some();
    if !has_facts && !looks_like_rent(text) {
        return false;
    }
    matches!(place, Place::Outside | Place::DistrictOnly)
        || p.price.is_none()
        || p.rooms.is_none()
        || p.floor.is_none()
}

fn looks_like_rent(text: &str) -> bool {
    let t = normalize(text);
    ["оренд", "здаєть", "здам", "квартир", "кімн", "поверх", "вул.", "вулиц"]
        .iter()
        .any(|kw| t.contains(kw))
}

/// Merge `agy-runner` findings into regex-parsed fields without overwriting strong regex hits.
pub fn merge(p: &mut Parsed, place: &mut Place, r: AgyResult) -> std::result::Result<(), Skip> {
    if !r.is_offer {
        return Err(Skip::Seeker);
    }
    if r.rented {
        return Err(Skip::Rented);
    }
    if r.not_flat {
        return Err(Skip::NotFlat);
    }

    if p.price.is_none() {
        if let (Some(amount), Some(cur)) = (r.price_amount, r.price_currency.as_deref()) {
            let currency = match cur {
                "UAH" => Some(Currency::Uah),
                "USD" => Some(Currency::Usd),
                "EUR" => Some(Currency::Eur),
                _ => None,
            };
            if let Some(currency) = currency {
                p.price = Some(Price { amount, currency });
            }
        }
    }
    if p.rooms.is_none() {
        p.rooms = r.rooms;
    }
    if !p.studio && r.studio {
        p.studio = true;
        if p.rooms.is_none() {
            p.rooms = Some(1);
        }
    }
    if p.floor.is_none() {
        if let Some(f) = r.floor {
            p.floor = Some((f, r.floors_total));
        }
    } else if let Some((f, None)) = p.floor {
        if r.floors_total.is_some() {
            p.floor = Some((f, r.floors_total));
        }
    }
    if p.area.is_none() {
        p.area = r.area;
    }
    if p.heating == Heating::Unknown {
        p.heating = match r.heating.as_str() {
            "individual" => Heating::Individual,
            "central" => Heating::Central,
            _ => Heating::Unknown,
        };
    }
    if p.seller == Seller::Unknown {
        p.seller = match r.seller.as_str() {
            "owner" => Seller::Owner,
            "agency" => Seller::Agency,
            _ => Seller::Unknown,
        };
    }

    if !matches!(place, Place::Street(_)) {
        if let Some(street) = r.street.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            *place = match zone::match_canonical(street) {
                Some(canonical) => Place::Street(canonical),
                None => Place::Outside,
            };
        } else if r.in_frankivskyi {
            *place = Place::DistrictOnly;
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse::parse;

    #[test]
    fn merge_fixes_misspelled_street_and_missing_price() {
        let mut p = parse("Здам 2к квартиру на Коновалця");
        let mut pl = Place::Outside;
        let r = AgyResult {
            is_offer: true,
            rented: false,
            not_flat: false,
            street: Some("Євгена Коновальця".into()),
            in_frankivskyi: true,
            price_amount: Some(18000),
            price_currency: Some("UAH".into()),
            rooms: Some(2),
            studio: false,
            floor: Some(3),
            floors_total: Some(5),
            area: Some(48.0),
            heating: "individual".into(),
            seller: "owner".into(),
        };
        assert_eq!(merge(&mut p, &mut pl, r), Ok(()));
        assert_eq!(pl, Place::Street("Євгена Коновальця".into()));
        assert_eq!(p.price, Some(Price { amount: 18000, currency: Currency::Uah }));
        assert_eq!(p.floor, Some((3, Some(5))));
        assert_eq!(p.heating, Heating::Individual);
        assert_eq!(p.seller, Seller::Owner);
    }

    #[test]
    fn merge_drops_disguised_seeker() {
        let mut p = parse("2к квартира до 20000 грн на Коновальця");
        let mut pl = Place::Street("Євгена Коновальця".into());
        let r = AgyResult {
            is_offer: false,
            rented: false,
            not_flat: false,
            street: None,
            in_frankivskyi: true,
            price_amount: None,
            price_currency: None,
            rooms: None,
            studio: false,
            floor: None,
            floors_total: None,
            area: None,
            heating: "unknown".into(),
            seller: "unknown".into(),
        };
        assert_eq!(merge(&mut p, &mut pl, r), Err(Skip::Seeker));
    }
}
