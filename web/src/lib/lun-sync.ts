import { ALL_STREETS, inZone } from "@/lib/streets";
import { upsertListing, type UpsertListingInput } from "@/lib/store";
import type { Heating, Seller } from "@/types/flat";

const LUN_PAGE = "https://lun.ua/rent/lviv/flats-frankivskyi-district";
const IMAGE_BASE = "https://market-images.lunstatic.net/lun-ua/1200/1200/images/";
const USD_RATE = 41.5;
const EUR_RATE = 45.0;

interface LunCard {
  id: number;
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
  images?: Array<{ imageId?: string | number; category?: string | null }> | null;
  phones?: string[] | null;
}

function extractCardsFromHtml(html: string): LunCard[] {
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
    return Array.isArray(parsed) ? (parsed as LunCard[]) : [];
  } catch {
    return [];
  }
}

function matchStreet(geo: string, header: string): { street: string | null; house: string | null } {
  const combined = `${geo} ${header}`.toLowerCase();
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

  const houseMatch = geo.match(/,\s*(\d+[А-Яа-яA-Za-z0-9/-]{0,4})\b/);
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

function cardToUpsertInput(card: LunCard): UpsertListingInput | null {
  const url = card.urlRaw ?? `https://lun.ua/rent/lviv/flats-frankivskyi-district`;
  const priceAmount = Math.round(card.price ?? 0);
  if (priceAmount <= 0) return null;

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
    priceCurrency === "USD"
      ? priceAmount
      : Math.round(priceUah / USD_RATE);

  const lon = Array.isArray(card.location) && card.location.length >= 2 ? card.location[0] : null;
  const lat = Array.isArray(card.location) && card.location.length >= 2 ? card.location[1] : null;
  const geo = card.geo ?? "";
  const header = card.header ?? "";
  const { street, house } = matchStreet(geo, header);

  const heating = normalizeHeating(card.heatingSystemName);
  const seller: Seller =
    card.isOwner === true ? "owner" : card.isOwner === false ? "agency" : "unknown";

  const isDomria = url.includes("dom.ria.com");
  const isOlx =
    Boolean(card.site?.internalName?.includes("olx")) || url.includes("olx.");
  const isRieltor =
    Boolean(card.site?.internalName?.includes("rieltor")) || url.includes("rieltor.ua");

  const rawImages = (card.images ?? []).slice(0, 10);
  const photos = rawImages
    .map((img) => {
      const id = img.imageId;
      if (typeof id === "string" && id.length > 0) {
        return `${IMAGE_BASE}${id}.jpg`;
      }
      if (typeof id === "number" && Number.isFinite(id) && id > 0) {
        return `${IMAGE_BASE}${id}.jpg`;
      }
      return null;
    })
    .filter((u): u is string => Boolean(u));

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
    id: `lun-${card.id}`,
    externalId: String(card.id),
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
    district: "Франківський",
    inZone: lat != null && lon != null ? inZone(lat, lon) : Boolean(street),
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
    rawText: [header, geo, card.text].filter(Boolean).join("\n\n"),
    photos,
  };
}

export async function syncLunListings(): Promise<{
  fetched: number;
  synced: number;
}> {
  const res = await fetch(LUN_PAGE, {
    headers: {
      "User-Agent": "telegram-lviv-flat-rent-bot (personal, sync)",
      Accept: "text/html,application/xhtml+xml",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`LUN fetch failed: ${res.status}`);
  }
  const html = await res.text();
  const cards = extractCardsFromHtml(html);

  let synced = 0;
  for (const card of cards.slice(0, 40)) {
    const input = cardToUpsertInput(card);
    if (!input) continue;
    await upsertListing(input);
    synced++;
  }

  return { fetched: cards.length, synced };
}
