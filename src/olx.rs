//! Fetch full OLX ad title, description, active status, and detailed map pin from `window.__PRERENDERED_STATE__`.
//! Called only for OLX listings that already passed price/location/floor/rooms filters.

use anyhow::{Context, Result};
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;
use std::time::Duration;

#[derive(Debug, Default, Clone, PartialEq)]
pub struct OlxAd {
    pub active: bool,
    pub title: String,
    pub description: String,
    pub coords: Option<(f64, f64)>,
}

static STATE_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"window\.__PRERENDERED_STATE__\s*=\s*("(?:[^"\\]|\\.)*")"#).unwrap());
static BR_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)<br\s*/?>").unwrap());
static TAG_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<[^>]+>").unwrap());

pub async fn fetch(http: &reqwest::Client, url: &str) -> Result<OlxAd> {
    let resp = http
        .get(url)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .context("OLX GET")?;
    let status = resp.status().as_u16();
    if status == 410 || status == 404 {
        return Ok(OlxAd { active: false, ..Default::default() });
    }
    let html = resp.error_for_status()?.text().await?;
    parse_html(&html)
}

fn clean_html(s: &str) -> String {
    let with_nl = BR_RE.replace_all(s, "\n");
    let stripped = TAG_RE.replace_all(&with_nl, "");
    stripped
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .trim()
        .to_string()
}

pub fn parse_html(html: &str) -> Result<OlxAd> {
    let caps = STATE_RE.captures(html).context("OLX: no __PRERENDERED_STATE__")?;
    let inner: String = serde_json::from_str(&caps[1]).context("OLX: unescape state string")?;
    let state: Value = serde_json::from_str(&inner).context("OLX: parse state JSON")?;

    if state["ad"]["statusCode"].as_i64() == Some(410) {
        return Ok(OlxAd { active: false, ..Default::default() });
    }
    let ad = &state["ad"]["ad"];
    if ad.is_null() {
        return Ok(OlxAd { active: false, ..Default::default() });
    }
    let active = ad["isActive"].as_bool().unwrap_or(true);
    let title = ad["title"].as_str().unwrap_or("").trim().to_string();
    let description = clean_html(ad["description"].as_str().unwrap_or(""));
    let coords = if ad["map"]["show_detailed"].as_bool().unwrap_or(false) {
        ad["map"]["lat"].as_f64().zip(ad["map"]["lon"].as_f64())
    } else {
        None
    };
    Ok(OlxAd { active, title, description, coords })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wrap(json_state: &str) -> String {
        format!(
            "<script>window.__PRERENDERED_STATE__= {};</script>",
            serde_json::to_string(json_state).unwrap()
        )
    }

    #[test]
    fn parses_active_olx_title_description_and_coords() {
        let html = wrap(
            r#"{"ad":{"ad":{"isActive":true,"title":"Оренда 2к на Антоновича","description":"Підселення в окрему кімнату.<br />Без тварин &amp; дітей.","map":{"lat":49.831,"lon":24.001,"show_detailed":true}}}}"#,
        );
        let ad = parse_html(&html).unwrap();
        assert!(ad.active);
        assert_eq!(ad.title, "Оренда 2к на Антоновича");
        assert_eq!(ad.description, "Підселення в окрему кімнату.\nБез тварин & дітей.");
        assert_eq!(ad.coords, Some((49.831, 24.001)));
    }

    #[test]
    fn detects_removed_410_olx_ad() {
        let html = wrap(r#"{"ad":{"statusCode":410}}"#);
        let ad = parse_html(&html).unwrap();
        assert!(!ad.active);
    }
}
