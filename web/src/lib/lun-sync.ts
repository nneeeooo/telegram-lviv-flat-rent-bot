import { ALL_STREETS, inZone } from "@/lib/streets";
import { upsertListing, type UpsertListingInput } from "@/lib/store";
import { LVIV_DISTRICTS, type Heating, type Seller } from "@/types/flat";

const LUN_DISTRICT_PAGES: { district: string; url: string }[] = [
  {
    district: "Франківський",
    url: "https://lun.ua/rent/lviv/flats-frankivskyi-district",
  },
  {
    district: "Галицький",
    url: "https://lun.ua/rent/lviv/flats-halytskyi-district",
  },
  {
    district: "Личаківський",
    url: "https://lun.ua/rent/lviv/flats-lychakivskyi-district",
  },
  {
    district: "Залізничний",
    url: "https://lun.ua/rent/lviv/flats-zaliznychnyi-district",
  },
  {
    district: "Шевченківський",
    url: "https://lun.ua/rent/lviv/flats-shevchenkivskyi-district",
  },
  {
    district: "Сихівський",
    url: "https://lun.ua/rent/lviv/flats-sykhivskyi-district",
  },
];

const IMAGE_BASE = "https://market-images.lunstatic.net/lun-ua/1200/1200/images/";
const LUN_ORIGIN = "https://lun.ua";
const LUN_FETCH_TIMEOUT_MS = 15_000;
const USD_RATE = 41.5;
const EUR_RATE = 45.0;

interface LunCard {
  id?: number | string | null;
  urlRaw?: string | null;
  price?: number | null;
  currency?: string | null;
  roomCount?: number | null;
  areaTotal?: number | null;
  floor?: number | null;
  floorCount?: number | null;
  heatingSystemName?: string | null;
  isOwner?: boolean | null;
  header?: string | null;
  geo?: string | null;
  text?: string | null;
  site?: { internalName?: string } | null;
  location?: number[] | null;
  images?: Array<{
    imageId?: string | number | null;
    url?: string | null;
    category?: string | null;
  }> | null;
  phones?: string[] | null;
}

export function sanitizeHttpUrl(
  raw: unknown,
  relativeOrigin?: string
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;

  try {
    if (
      relativeOrigin &&
      trimmed.startsWith("/") &&
      !trimmed.startsWith("//") &&
      !trimmed.includes("\\")
    ) {
      const resolved = new URL(trimmed, relativeOrigin);
      if (resolved.protocol === "http:" || resolved.protocol === "https:") {
        return resolved.toString();
      }
      return null;
    }

    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeLunImageUrl(img: {
  imageId?: string | number | null;
  url?: string | null;
}): string | null {
  const id = img.imageId;
  if (typeof id === "string") {
    const trimmed = id.trim();
    if (!trimmed) return sanitizeHttpUrl(img.url);
    if (/^https?:\/\//i.test(trimmed)) {
      return sanitizeHttpUrl(trimmed);
    }
    if (
      trimmed.startsWith("/") ||
      trimmed.endsWith("/") ||
      trimmed.includes("..") ||
      !/^[a-zA-Z0-9_/-]+$/.test(trimmed)
    ) {
      return null;
    }
    const candidate = sanitizeHttpUrl(`${IMAGE_BASE}${trimmed}.jpg`);
    return candidate && candidate.startsWith(IMAGE_BASE) ? candidate : null;
  }

  if (typeof id === "number" && Number.isFinite(id) && id > 0) {
    return sanitizeHttpUrl(`${IMAGE_BASE}${Math.trunc(id)}.jpg`);
  }

  return sanitizeHttpUrl(img.url);
}

function parseRscTextChunks(joined: string): Map<string, string> {
  const map = new Map<string, string>();
  const headerRe = /(?:^|\n)([0-9a-f]+):T([0-9a-f]+),/gi;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const bytes = encoder.encode(joined);

  // Build quick byte-offset lookup only when T-chunks exist.
  let m: RegExpExecArray | null;
  const matches: Array<{ id: string; hexLen: number; charAfterComma: number }> = [];
  while ((m = headerRe.exec(joined)) !== null) {
    const hexLen = parseInt(m[2], 16);
    if (Number.isFinite(hexLen) && hexLen > 0 && hexLen <= 20_000) {
      matches.push({
        id: m[1].toLowerCase(),
        hexLen,
        charAfterComma: m.index + m[0].length,
      });
    }
  }
  if (matches.length === 0) return map;

  let charCursor = 0;
  let byteCursor = 0;
  for (const entry of matches) {
    if (entry.charAfterComma > charCursor) {
      byteCursor += encoder.encode(
        joined.slice(charCursor, entry.charAfterComma)
      ).length;
      charCursor = entry.charAfterComma;
    }
    const endByte = Math.min(bytes.length, byteCursor + entry.hexLen);
    const decoded = decoder.decode(bytes.subarray(byteCursor, endByte)).trim();
    if (decoded) {
      map.set(entry.id, decoded);
    }
  }
  return map;
}

function resolveRscText(
  raw: string | null | undefined,
  chunks: Map<string, string>
): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  const refMatch = trimmed.match(/^\$([0-9a-f]{1,6})$/i);
  if (refMatch) {
    return chunks.get(refMatch[1].toLowerCase()) ?? "";
  }
  return trimmed;
}

export function extractCardsFromHtml(html: string): LunCard[] {
  const pushRe = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  const chunks: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = pushRe.exec(html)) !== null) {
    try {
      const decoded = JSON.parse(m[1]);
      if (typeof decoded === "string") {
        chunks.push(decoded);
      }
    } catch {
      // ignore malformed chunk
    }
  }

  const joined = chunks.join("");
  const textChunks = parseRscTextChunks(joined);
  const realtiesIdx = joined.indexOf('"realties":{');
  if (realtiesIdx < 0) return [];
  const cardsKeyIdx = joined.indexOf('"cards":[', realtiesIdx);
  if (cardsKeyIdx < 0) return [];
  const arrayStart = cardsKeyIdx + '"cards":'.length;

  let depth = 0;
  let inString = false;
  let escaped = false;
  let arrayEnd = -1;

  for (let i = arrayStart; i < joined.length; i++) {
    const ch = joined[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        arrayEnd = i + 1;
        break;
      }
    }
  }

  if (arrayEnd < 0) return [];
  try {
    const parsed = JSON.parse(joined.slice(arrayStart, arrayEnd));
    if (!Array.isArray(parsed)) return [];
    return (parsed as LunCard[]).map((card) => ({
      ...card,
      text: resolveRscText(card.text, textChunks),
      header: resolveRscText(card.header, textChunks) || card.header,
      geo: resolveRscText(card.geo, textChunks) || card.geo,
    }));
  } catch {
    return [];
  }
}

function detectDistrict(geo: string, fallback: string): string {
  const lower = geo.toLowerCase();
  for (const d of LVIV_DISTRICTS) {
    if (lower.includes(d.toLowerCase())) {
      return d;
    }
  }
  return fallback;
}

export function extractStreetFromText(text: string): string | null {
  if (!text) return null;
  const prefixMatch = text.match(
    /(?:^|[\s,«"(])(?:вул\.?|вулиц[яію]|просп\.?|проспект[іу]?|пл\.?|площ[аіу]|бульв\.?|бульвар[іу]?)\s+(?:[А-ЯІЇЄҐ]\.\s*)?([А-ЯІЇЄҐа-яіїєґ'’-]+(?:\s+[А-ЯІЇЄҐа-яіїєґ'’-]+)?)/i
  );
  const suffixMatch = text.match(
    /^([А-ЯІЇЄҐа-яіїєґ'’-]+(?:\s+[А-ЯІЇЄҐа-яіїєґ'’-]+)?)\s+(?:вул\.?|вулиц[яію]|просп\.?)/i
  );
  const areaMatch = text.match(
    /(?:^|[\s,«"(])(?:район|р-н)\s+([А-ЯІЇЄҐ][а-яіїєґ'’-]{3,})/i
  );
  const raw = (prefixMatch?.[1] ?? suffixMatch?.[1] ?? areaMatch?.[1] ?? "")
    .replace(/[.,;:!?»")]+$/g, "")
    .trim();
  if (raw.length < 3) return null;
  const words = raw.split(/\s+/);
  const stopSecond = new Set([
    "у",
    "в",
    "на",
    "по",
    "біля",
    "поруч",
    "львів",
    "львові",
    "район",
    "р-н",
    "жк",
    "квартира",
    "оренда",
    "кімната",
    "ціна",
    "буд",
    "будинок",
  ]);
  if (words.length > 1 && stopSecond.has(words[1].toLowerCase())) {
    return words[0].length >= 3 ? words[0] : null;
  }
  return raw;
}

function matchStreet(
  geo: string,
  header: string,
  text = ""
): { street: string | null; house: string | null } {
  const textHead = text.slice(0, 320);
  const combined = `${geo} ${header} ${textHead}`.toLowerCase();
  let matchedStreet: string | null = null;

  for (const entry of ALL_STREETS) {
    const shortLower = entry.shortName.toLowerCase();
    const parts = shortLower.split(/\s+/);
    const key = parts[parts.length - 1] ?? shortLower;
    const stem = key.length > 4 ? key.slice(0, -1) : key;
    if (stem.length >= 4 && combined.includes(stem)) {
      matchedStreet = entry.shortName;
      break;
    }
  }

  if (!matchedStreet) {
    matchedStreet =
      extractStreetFromText(geo) ??
      extractStreetFromText(header) ??
      extractStreetFromText(textHead);
  }

  const houseSource = `${geo} ${header}`;
  const houseMatch =
    houseSource.match(/,\s*(\d+[А-Яа-яA-Za-z0-9/-]{0,4})\b/) ??
    (matchedStreet
      ? houseSource.match(
          /(?:вул\.?|вулиц[яію]|просп\.?|проспект[іу]?|пл\.?|площ[аіу])\s+(?:[А-ЯІЇЄҐ]\.\s*)?[А-ЯІЇЄҐа-яіїєґ'’-]+(?:\s+[А-ЯІЇЄҐа-яіїєґ'’-]+)?[,\s]+(?:буд\.?\s*)?(\d+[А-Яа-яA-Za-z/-]{0,3})\b/i
        )
      : null);
  return {
    street: matchedStreet,
    house: houseMatch ? houseMatch[1] : null,
  };
}

function normalizeHeating(raw?: string | null): Heating {
  const v = (raw ?? "").toLowerCase();
  if (v.includes("індивід") || v.includes("автоном") || v.includes("котел")) {
    return "individual";
  }
  if (v.includes("централ")) return "central";
  return "unknown";
}

function computeScore(
  priceUah: number,
  heating: Heating,
  seller: Seller
): number {
  let score = 5.0;
  if (heating === "individual") score += 1.0;
  if (seller === "owner") score += 1.0;
  if (priceUah > 0 && priceUah <= 18750) score += 1.0;
  else if (priceUah > 0 && priceUah <= 22500) score += 0.5;
  return Math.max(1, Math.min(5, Math.round(score / 2)));
}

function cardToUpsertInput(
  card: LunCard,
  fallbackDistrict: string
): UpsertListingInput | null {
  const rawId = card.id;
  const externalId =
    typeof rawId === "number" && Number.isFinite(rawId) && rawId > 0
      ? String(Math.trunc(rawId))
      : typeof rawId === "string" && rawId.trim().length > 0
        ? rawId.trim()
        : null;
  if (!externalId) return null;

  const url =
    sanitizeHttpUrl(card.urlRaw, LUN_ORIGIN) ?? "https://lun.ua/rent/lviv/flats";
  const priceAmount = Math.round(card.price ?? 0);
  if (!Number.isFinite(priceAmount) || priceAmount <= 0) return null;

  const rawCurr = (card.currency ?? "UAH").toUpperCase();
  const priceCurrency: "UAH" | "USD" | "EUR" =
    rawCurr === "USD" || rawCurr === "$"
      ? "USD"
      : rawCurr === "EUR" || rawCurr === "€"
        ? "EUR"
        : "UAH";

  const priceUah =
    priceCurrency === "USD"
      ? Math.round(priceAmount * USD_RATE)
      : priceCurrency === "EUR"
        ? Math.round(priceAmount * EUR_RATE)
        : priceAmount;
  const priceUsd =
    priceCurrency === "USD" ? priceAmount : Math.round(priceUah / USD_RATE);

  const rawLon =
    Array.isArray(card.location) && card.location.length >= 2
      ? card.location[0]
      : null;
  const rawLat =
    Array.isArray(card.location) && card.location.length >= 2
      ? card.location[1]
      : null;
  const lon =
    typeof rawLon === "number" &&
    Number.isFinite(rawLon) &&
    rawLon >= -180 &&
    rawLon <= 180
      ? rawLon
      : null;
  const lat =
    typeof rawLat === "number" &&
    Number.isFinite(rawLat) &&
    rawLat >= -90 &&
    rawLat <= 90
      ? rawLat
      : null;
  const geo = card.geo ?? "";
  const header = card.header ?? "";
  const cleanText =
    card.text && !/^\$[0-9a-f]{1,6}$/i.test(card.text.trim())
      ? card.text.trim()
      : "";
  const district = detectDistrict(geo, fallbackDistrict);
  const { street, house } = matchStreet(geo, header, cleanText);

  const heating = normalizeHeating(card.heatingSystemName);
  const seller: Seller =
    card.isOwner === true
      ? "owner"
      : card.isOwner === false
        ? "agency"
        : "unknown";

  const isDomria = url.includes("dom.ria.com");
  const isOlx =
    Boolean(card.site?.internalName?.includes("olx")) || url.includes("olx.");
  const isRieltor =
    Boolean(card.site?.internalName?.includes("rieltor")) ||
    url.includes("rieltor.ua");

  const rawImages = (card.images ?? []).slice(0, 10);
  const photos = Array.from(
    new Set(
      rawImages
        .map((img) => sanitizeLunImageUrl(img))
        .filter((u): u is string => Boolean(u))
    )
  );

  const categories = new Set(
    rawImages.map((img) => (img.category ?? "").toLowerCase())
  );
  const roomPhotoCount = rawImages.filter((img) =>
    (img.category ?? "").toLowerCase().includes("room")
  ).length;

  const missingFields: string[] = [];
  if (!street) missingFields.push("street");
  if (!card.areaTotal) missingFields.push("area");
  if (!card.floor) missingFields.push("floor");
  if (heating === "unknown") missingFields.push("heating");
  if (seller === "unknown") missingFields.push("seller");

  return {
    id: `lun-${externalId}`,
    externalId,
    source: isDomria ? "domria" : isOlx ? "olx" : "lun",
    sourceLabel: isDomria
      ? "DOM.RIA"
      : isOlx
        ? "OLX"
        : isRieltor
          ? "ЛУН · rieltor"
          : "ЛУН",
    url,
    title:
      header ||
      `${card.roomCount ?? 1}-кімн. квартира${street ? `, вул. ${street}` : ""}`,
    priceAmount,
    priceCurrency,
    priceUah,
    priceUsd,
    street,
    house,
    district,
    inZone: lat != null && lon != null ? inZone(lat, lon) : false,
    lat,
    lon,
    rooms: card.roomCount ?? null,
    studio: false,
    floor: card.floor ?? null,
    floorsTotal: card.floorCount ?? null,
    area: card.areaTotal ?? null,
    heating,
    seller,
    phone: card.phones?.[0] ?? null,
    publishedAt: new Date().toISOString(),
    score: computeScore(priceUah, heating, seller),
    internetPhoto: false,
    newAccount: false,
    remont: "unknown",
    doubleBed: "unknown",
    bathtub: "unknown",
    washingMachine: "unknown",
    roomsShown: Math.min(3, roomPhotoCount),
    hasKitchen: categories.has("kitchen"),
    hasBathroom: categories.has("bathroom"),
    hasBalcony: categories.has("balcony"),
    geminiNotes: [],
    missingFields,
    rawText: [header, geo, cleanText].filter(Boolean).join("\n\n"),
    photos,
  };
}

export async function syncLunListings(): Promise<{
  fetched: number;
  synced: number;
  errors?: string[];
}> {
  const errors: string[] = [];
  const pageResults = await Promise.all(
    LUN_DISTRICT_PAGES.map(async ({ district, url }) => {
      try {
        const res = await fetch(url, {
          headers: {
            "User-Agent": "telegram-lviv-flat-rent-bot (personal, sync)",
            Accept: "text/html,application/xhtml+xml",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(LUN_FETCH_TIMEOUT_MS),
        });
        if (!res.ok) {
          errors.push(`${district}: HTTP ${res.status}`);
          return [] as UpsertListingInput[];
        }
        const html = await res.text();
        return extractCardsFromHtml(html)
          .slice(0, 15)
          .map((c) => cardToUpsertInput(c, district))
          .filter((x): x is UpsertListingInput => Boolean(x));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${district}: ${msg}`);
        return [] as UpsertListingInput[];
      }
    })
  );

  const deduped = new Map<string, UpsertListingInput>();
  const seenSourceKeys = new Set<string>();
  for (const list of pageResults) {
    for (const item of list) {
      const sourceKey = `${item.source}:${item.externalId}`;
      if (!deduped.has(item.id) && !seenSourceKeys.has(sourceKey)) {
        deduped.set(item.id, item);
        seenSourceKeys.add(sourceKey);
      }
    }
  }

  let synced = 0;
  for (const input of deduped.values()) {
    try {
      await upsertListing(input);
      synced++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`upsert ${input.id}: ${msg}`);
    }
  }

  return errors.length > 0
    ? { fetched: deduped.size, synced, errors }
    : { fetched: deduped.size, synced };
}
