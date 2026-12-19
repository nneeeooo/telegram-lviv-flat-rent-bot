//! Where the flat is: a street of the zone (data/streets.json, from OpenStreetMap), only the
//! Франківський district, or somewhere else.

use crate::parse::normalize;
use regex::Regex;
use serde::Deserialize;
use std::sync::LazyLock;

#[derive(Debug, Clone, PartialEq)]
pub enum Place {
    /// Street of the zone, short name for display ("Коновальця").
    Street(String),
    /// No zone street, no other address, but the post says Франківський district.
    DistrictOnly,
    /// An address outside the zone, or no location at all.
    Outside,
}

#[derive(Deserialize)]
struct Streets {
    listed: Vec<String>,
    adjacent: Vec<String>,
    /// Zone outline, [lon, lat] points.
    hull: Vec<[f64; 2]>,
}

struct Street {
    short: String,
    re: Regex,
    /// The same name in an OLX URL slug ("...-na-vul-generala-chuprinki-59-ID11CRYM").
    slug: Regex,
}

/// Regex for a Cyrillic stem as OLX transliterates it in ad URLs: "кімнатна" -> "kmnatna",
/// "героїв" -> "gerov" (і/ї usually dropped, so optional), "х" -> "h", "ч" -> "ch".
fn olx_translit(stem: &str) -> String {
    stem.chars()
        .map(|c| match c {
            'а' => "a", 'б' => "b", 'в' => "v", 'г' => "g", 'д' => "d", 'е' => "e", 'є' => "(?:ye|e)",
            'ж' => "zh", 'з' => "z", 'и' => "i", 'і' | 'ї' => "i?", 'й' => "y", 'к' => "k", 'л' => "l",
            'м' => "m", 'н' => "n", 'о' => "o", 'п' => "p", 'р' => "r", 'с' => "s", 'т' => "t", 'у' => "u",
            'ф' => "f", 'х' => "h", 'ц' => "ts", 'ч' => "ch", 'ш' => "sh", 'щ' => "sch", 'ю' => "yu",
            'я' => "ya", ' ' | '-' => "-", _ => "",
        })
        .collect()
}

static DATA: LazyLock<Streets> =
    LazyLock::new(|| serde_json::from_str(include_str!("../data/streets.json")).expect("data/streets.json"));

/// Matchers built once from the OSM names.
static STREETS: LazyLock<Vec<Street>> =
    LazyLock::new(|| DATA.listed.iter().chain(&DATA.adjacent).filter_map(|n| street(n)).collect());

/// Point inside the zone outline (ray casting).
pub fn in_zone(lat: f64, lon: f64) -> bool {
    let h = &DATA.hull;
    let mut inside = false;
    let mut j = h.len() - 1;
    for i in 0..h.len() {
        let ([xi, yi], [xj, yj]) = (h[i], h[j]);
        if (yi > lat) != (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// A street counts only where the post gives it as an address: after "вул." / "вулиця" / "просп." /
/// "кут", on an "Адреса:" line (one word may sit in between: "вул. Генерала Чупринки"), or right before a
/// house number ("Шафарика 2"). A bare name is too often something else: "Костел святої Ольги",
/// the agent "Ольга", "Мельник" as a surname, "мила квартира".
fn street(osm: &str) -> Option<Street> {
    let words: Vec<&str> = osm.split_whitespace().collect();
    let name = match words.as_slice() {
        [first, rest @ ..] if *first == "вулиця" || *first == "площа" => rest.to_vec(),
        [rest @ .., last] if *last == "вулиця" => rest.to_vec(),
        _ => return None,
    };
    // Last word identifies the street; too short to be distinctive -> keep the last two.
    let key = match name.as_slice() {
        [.., a, b] if b.chars().count() < 5 => format!("{a} {b}"),
        [.., b] => b.to_string(),
        [] => return None,
    };
    let mut stem = normalize(&key);
    if stem.ends_with(['а', 'я', 'і', 'и', 'ї', 'о', 'е', 'у', 'ю']) {
        stem.pop();
    }
    if stem.chars().count() < 4 {
        return None;
    }
    let s = regex::escape(&stem);
    // Same line only; a house number is 1-3 digits (so "Ольга 0672820705" is a name and a phone).
    let pattern = format!(
        r"(?:\bвул\w*\.?|\bпросп\w*\.?|\bпр\.|\bкут\w*|адрес\w*:[^\n]*?)[^\S\n]*(?:\S+[^\S\n]+)?{s}\w*|\b{s}\w*[^\S\n]*,?[^\S\n]*\d{{1,3}}(?:\D|$)"
    );
    let slug = format!(r"(?:^|[-/]){}[a-z]*(?:-|$)", olx_translit(&stem));
    Some(Street { short: name.join(" "), re: Regex::new(&pattern).ok()?, slug: Regex::new(&slug).ok()? })
}

/// Zone street named in an OLX ad's URL (its title): `.../obyavlenie/<title-slug>-ID…html`.
/// Some ads give the street only in the title, which @homierentbot does not repeat in its text.
pub fn street_from_olx_url(url: &str) -> Option<String> {
    let slug = url.split("/obyavlenie/").nth(1)?.split("-ID").next()?.to_lowercase();
    STREETS.iter().find(|s| s.slug.is_match(&slug)).map(|s| s.short.clone())
}

static DISTRICT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"франківськ\w*\s+(?:р-н|район|р\.)|р-н\s+франківськ").unwrap());
/// The post names some address (that is not ours).
static ADDRESS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\bвул\w*\.?|\bпросп\w*|\bпр\.|адрес\w*:|📍").unwrap());

/// The post names some street address (in the zone or not).
pub fn has_address(text: &str) -> bool {
    ADDRESS.is_match(&normalize(text))
}

pub fn place(text: &str) -> Place {
    let t = normalize(text);
    if let Some(s) = STREETS.iter().find(|s| s.re.is_match(&t)) {
        return Place::Street(s.short.clone());
    }
    // "Адреса: Львів, Франківський район, Лазаренка" names a street, but it is not in the zone.
    if DISTRICT.is_match(&t) && !ADDRESS.is_match(&t) {
        return Place::DistrictOnly;
    }
    Place::Outside
}

/// Extract a house number right after the matched street in `text` (or OLX URL slug), e.g. "22а" / "59".
pub fn house_number(text: &str, street: &str, url: &str) -> Option<String> {
    let key = street.split_whitespace().last()?;
    let mut stem = normalize(key);
    if stem.ends_with(['а', 'я', 'і', 'и', 'ї', 'о', 'е', 'у', 'ю']) {
        stem.pop();
    }
    if stem.chars().count() < 4 {
        return None;
    }
    let s = regex::escape(&stem);
    let pat = format!(r"\b{s}\w*[^\S\n]*,?[^\S\n]*(?:буд\.?[^\S\n]*)?(\d{{1,3}}(?:[-/]?[а-яa-z])?)\b");
    if let Ok(re) = Regex::new(&pat) {
        let t = normalize(text);
        if let Some(c) = re.captures(&t) {
            return Some(c[1].to_string());
        }
    }
    // Fallback: OLX URL slug "...-chuprinki-59-ID11CRYM"
    if let Some(slug) = url.split("/obyavlenie/").nth(1).and_then(|s| s.split("-ID").next()) {
        let slug = slug.to_lowercase();
        let slug_pat = format!(r"{}[a-z]*-(\d{{1,3}}[a-z]?)(?:-|$)", olx_translit(&stem));
        if let Ok(re) = Regex::new(&slug_pat) {
            if let Some(c) = re.captures(&slug) {
                return Some(c[1].to_string());
            }
        }
    }
    None
}

/// Geocode `street + house` in Lviv via free OpenStreetMap Nominatim (bounded to Lviv).
pub async fn geocode_lviv(http: &reqwest::Client, street: &str, house: &str) -> Option<(f64, f64)> {
    #[derive(Deserialize)]
    struct Hit {
        lat: String,
        lon: String,
    }
    let q = crate::listing::urlencode(&format!("вулиця {street} {house}, Львів, Україна"));
    let url = format!(
        "https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ua&viewbox=23.85,49.92,24.18,49.74&bounded=1&q={q}"
    );
    let resp = http
        .get(&url)
        .header("User-Agent", "telegram-lviv-flat-rent-bot (personal)")
        .timeout(std::time::Duration::from_secs(5))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let hits: Vec<Hit> = resp.json().await.ok()?;
    let h = hits.first()?;
    Some((h.lat.parse().ok()?, h.lon.parse().ok()?))
}

/// Canonical short street names in the zone, for LLM prompt context.
pub fn street_names() -> Vec<&'static str> {
    STREETS.iter().map(|s| s.short.as_str()).collect()
}

/// Match an LLM-returned street name against the zone's canonical list.
pub fn match_canonical(name: &str) -> Option<String> {
    let norm = normalize(name);
    let mut clean = norm.as_str();
    loop {
        let trimmed = clean.trim();
        let next = ["вул.", "вулиця", "просп.", "проспект", "пл.", "площа", "акад.", "ак.", "ген."]
            .iter()
            .find_map(|p| trimmed.strip_prefix(p))
            .or_else(|| {
                // Strip leading abbreviated initial like "с. бандери" or "є. коновальця".
                let mut chars = trimmed.chars();
                let first = chars.next()?;
                if first.is_alphabetic() && chars.next() == Some('.') {
                    Some(chars.as_str())
                } else {
                    None
                }
            });
        match next {
            Some(rest) => clean = rest,
            None => {
                clean = trimmed;
                break;
            }
        }
    }
    if clean.chars().count() < 4 {
        return None;
    }
    STREETS
        .iter()
        .find(|s| {
            let sn = normalize(&s.short);
            sn == clean || sn.contains(clean) || clean.contains(&sn)
        })
        .map(|s| s.short.clone())
}

#[cfg(test)]
mod tests {
    use super::{Place, place};

    #[test]
    fn street_in_olx_title() {
        use super::street_from_olx_url as olx;
        let u = |slug: &str| format!("https://www.olx.ua/d/uk/obyavlenie/{slug}.html");
        // Real @homierentbot links.
        assert_eq!(olx(&u("zdatsya-v-orendu-2-kmnatna-kvartira-na-vul-saharova-ID11BOVg")).as_deref(), Some("Академіка Андрія Сахарова"));
        assert_eq!(olx(&u("orenda-2-kmnatno-kvartiri-na-vul-generala-chuprinki-59-ID11CRYM")).as_deref(), Some("Генерала Чупринки"));
        assert_eq!(olx(&u("orenda-1-km-vul-boguna-ID11BKou")).as_deref(), Some("Івана Богуна"));
        assert_eq!(olx(&u("orenda-kvartiri-vul-gerov-upa-ID11DV7j")).as_deref(), Some("Героїв УПА"));
        assert_eq!(olx(&u("1-kmnatna-kvartira-v-orendu-vul-poltehnchna-10-ID11DkIW")).as_deref(), Some("Політехнічна"));
        assert_eq!(olx(&u("orenda-kvartiri-zhk-na-truskavetsky-ID11BOBB")), None);
        assert_eq!(olx(&u("zdayu-kvartiru-v-orendu-ID11Dw0T")), None);
        assert_eq!(olx("https://dom.ria.com/uk/realty-x-35125207.html"), None);
    }

    #[test]
    fn zone_streets() {
        assert_eq!(place("📍 Вул. Лазаренка (кут Сахарова)"), Place::Street("Академіка Андрія Сахарова".into()));
        assert_eq!(place("Оренда на вул. Коновальця, 22"), Place::Street("Євгена Коновальця".into()));
        assert_eq!(place("ЖК Кінескоп (Вул. Героїв УПА )"), Place::Street("Героїв УПА".into()));
        assert_eq!(place("біля вулиці Грюнвальдської"), Place::Street("Ґрюнвальдська".into()));
        assert_eq!(place("вул. Київська 5"), Place::Street("Київська".into()));
        // Княгині Ольги is out of the zone (removed on request): a named address elsewhere is Outside.
        assert_eq!(place("Адреса: Львів, Франківський район, вулиця Княгині Ольги, 120-а"), Place::Outside);
        assert_eq!(place("Оренда 2к, вул. Княгині Ольги 5а"), Place::Outside);
    }

    #[test]
    fn ordinary_words_are_not_streets() {
        assert_eq!(place("Мила затишна квартира, глибока шафа, київська область"), Place::Outside);
        assert_eq!(place("Бажаю здоров'я🤝 Не полишаю спроб знайти у Львові житло."), Place::Outside);
        // Real false matches: the flat is on another street, "Ольга" is a church / the agent.
        assert_eq!(place("Оренда | вул. Хотинська, 7\n📍Район Костелу святої Ольги та Єлизавети"), Place::Outside);
        assert_eq!(place("Оренда дворівневої квартири вул. Жовківська ( ближній центр)\nОльга\nПропозиція від АН"), Place::Outside);
        assert_eq!(place("Ціна 18000\nМельник Ірина, Петро Антонович"), Place::Outside);
        assert_eq!(place("📍 вул. Хотинська\nОльга 0672820705"), Place::Outside);
    }

    #[test]
    fn street_with_a_word_before_it() {
        assert_eq!(place("📍 вул. Генерала Чупринки"), Place::Street("Генерала Чупринки".into()));
        assert_eq!(place("Оренда, вулиця Генерала Чупринки"), Place::Street("Генерала Чупринки".into()));
        assert_eq!(place("2к квартира, Чупринки 59"), Place::Street("Генерала Чупринки".into()));
        assert_eq!(place("Франківський район · вул. Героїв УПА Перша"), Place::Street("Героїв УПА".into()));
        assert_eq!(place("ОРЕНДА 2-КІМНАТНОЇ КВАРТИРИ | вул. Антоновича🏡"), Place::Street("Володимира Антоновича".into()));
        assert_eq!(place("Шафарика 2, поруч Мельника 5"), Place::Street("Андрія Мельника".into()));
    }

    #[test]
    fn coordinates() {
        assert!(super::in_zone(49.8300, 24.0040)); // Мельника / Єфремова
        assert!(!super::in_zone(49.7983, 24.0107)); // Трускавецька, Франківський but south of the zone
        assert!(!super::in_zone(49.8420, 24.0310)); // city centre
    }

    #[test]
    fn extracts_house_number_from_text_and_olx_slug() {
        assert_eq!(
            super::house_number("Оренда 2к, вул. Коновальця, 22а", "Євгена Коновальця", "").as_deref(),
            Some("22а")
        );
        assert_eq!(
            super::house_number(
                "2к квартира",
                "Генерала Чупринки",
                "https://www.olx.ua/d/uk/obyavlenie/orenda-2k-na-vul-generala-chuprinki-59-ID11CRYM.html"
            )
            .as_deref(),
            Some("59")
        );
        assert_eq!(super::house_number("Оренда на вул. Коновальця", "Євгена Коновальця", ""), None);
    }

    #[test]
    fn canonical_matches_abbreviated_and_rejects_outside() {
        assert_eq!(super::match_canonical("С. Бандери").as_deref(), Some("Степана Бандери"));
        assert_eq!(super::match_canonical("вул. Є. Коновальця").as_deref(), Some("Євгена Коновальця"));
        assert_eq!(super::match_canonical("Акад. Сахарова").as_deref(), Some("Академіка Андрія Сахарова"));
        assert_eq!(super::match_canonical("просп. Червоної Калини"), None);
    }

    #[test]
    fn district_only_and_outside() {
        assert_eq!(place("2к квартира, Франківський район, 20000 грн"), Place::DistrictOnly);
        assert_eq!(place("Адреса: Львів, Франківський район, Лазаренка"), Place::Outside);
        assert_eq!(place("📍 вул. Замарстинівська, 170"), Place::Outside);
        assert_eq!(place("квартира в центрі"), Place::Outside);
    }
}
