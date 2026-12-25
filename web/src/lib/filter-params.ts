import type {
  FlatFilters,
  FlatSource,
  FlatStatus,
  Heating,
  Remont,
  Seller,
} from "@/types/flat";

export const VALID_SOURCES = new Set<FlatSource>([
  "olx",
  "lun",
  "domria",
  "viktor",
]);

export const VALID_REMONTS = new Set<Remont>([
  "novobudova",
  "norm",
  "babkin",
  "vsratyi",
  "unknown",
]);

export const VALID_HEATINGS = new Set<Heating | "any">([
  "any",
  "individual",
  "central",
  "unknown",
]);

export const VALID_SELLERS = new Set<Seller | "any">([
  "any",
  "owner",
  "agency",
  "unknown",
]);

export const VALID_STATUSES = new Set<FlatStatus | "all">([
  "all",
  "new",
  "viewed",
  "saved",
  "contacted",
  "hidden",
]);

export const VALID_SORTS = new Set<NonNullable<FlatFilters["sort"]>>([
  "newest",
  "score",
  "price_asc",
  "price_desc",
]);

export function decodeMaybeDoubleEncoded(raw: string): string {
  if (!/%[0-9A-Fa-f]{2}/.test(raw)) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function dedupeStrings(values: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function dedupeNumbers(values: Iterable<number>): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const n of values) {
    if (!Number.isFinite(n) || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

export function sanitizeNonNegativeInt(raw: unknown): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return undefined;
    return Math.round(num);
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return undefined;
    return Math.round(raw);
  }
  return undefined;
}

export function sanitizeScore(raw: unknown): number | undefined {
  const num = sanitizeNonNegativeInt(raw);
  if (num === undefined || num < 1 || num > 5) return undefined;
  return num;
}

export function normalizePriceRange(
  minPrice: number | undefined,
  maxPrice: number | undefined
): { minPrice: number | undefined; maxPrice: number | undefined } {
  const min = sanitizeNonNegativeInt(minPrice);
  const max = sanitizeNonNegativeInt(maxPrice);
  if (min !== undefined && max !== undefined && min > max) {
    return { minPrice: max, maxPrice: min };
  }
  return { minPrice: min, maxPrice: max };
}

export function parseRoomToken(raw: string): number | undefined {
  const token = raw.trim().toLowerCase();
  if (!token) return undefined;
  if (token === "studio") return 0;
  if (!/^\d+$/.test(token)) return undefined;
  const num = Number(token);
  if (!Number.isSafeInteger(num) || num < 0 || num > 20) return undefined;
  return num;
}

export function isValidBounds(
  bounds: unknown
): bounds is [number, number, number, number] {
  if (!Array.isArray(bounds) || bounds.length !== 4) return false;
  const [west, south, east, north] = bounds;
  if (
    typeof west !== "number" ||
    typeof south !== "number" ||
    typeof east !== "number" ||
    typeof north !== "number"
  ) {
    return false;
  }
  if (
    !Number.isFinite(west) ||
    !Number.isFinite(south) ||
    !Number.isFinite(east) ||
    !Number.isFinite(north)
  ) {
    return false;
  }
  return (
    west >= -180 &&
    east <= 180 &&
    south >= -90 &&
    north <= 90 &&
    west <= east &&
    south <= north
  );
}

export function parseBoundsString(
  raw: string | null | undefined
): [number, number, number, number] | undefined {
  if (!raw) return undefined;
  const decoded = decodeMaybeDoubleEncoded(raw);
  const tokens = decoded.split(",");
  if (tokens.length !== 4) return undefined;
  const parts: number[] = [];
  for (const token of tokens) {
    const trimmed = token.trim();
    if (!trimmed) return undefined;
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return undefined;
    parts.push(num);
  }
  const tuple: [number, number, number, number] = [
    parts[0],
    parts[1],
    parts[2],
    parts[3],
  ];
  return isValidBounds(tuple) ? tuple : undefined;
}

function parseList(sp: URLSearchParams, key: string): string[] | undefined {
  const values = dedupeStrings(
    sp
      .getAll(key)
      .map((v) => decodeMaybeDoubleEncoded(v))
      .flatMap((v) => v.split(","))
  );
  return values.length > 0 ? values : undefined;
}

function parseBool(sp: URLSearchParams, key: string): boolean | undefined {
  const raw = sp.get(key);
  if (raw === null) return undefined;
  const val = raw.trim().toLowerCase();
  if (val === "true" || val === "1") return true;
  if (val === "false" || val === "0") return false;
  return undefined;
}

export function parseFlatFiltersFromSearchParams(
  sp: URLSearchParams,
  defaults: Partial<FlatFilters> = {}
): FlatFilters {
  const rawQ = sp.get("q");
  const parsedQ =
    rawQ !== null
      ? decodeMaybeDoubleEncoded(rawQ).trim() || undefined
      : undefined;

  const roomsRaw = parseList(sp, "rooms");
  const parsedRooms = roomsRaw
    ? dedupeNumbers(
        roomsRaw
          .map(parseRoomToken)
          .filter((n): n is number => n !== undefined)
      )
    : undefined;

  const sourcesRaw = parseList(sp, "sources");
  const parsedSources = sourcesRaw?.filter((s): s is FlatSource =>
    VALID_SOURCES.has(s as FlatSource)
  );

  const remontsRaw = parseList(sp, "remonts");
  const parsedRemonts = remontsRaw?.filter((r): r is Remont =>
    VALID_REMONTS.has(r as Remont)
  );

  const currencyParam = sp.get("currency")?.trim().toUpperCase();
  const currency: "UAH" | "USD" | undefined =
    currencyParam === "USD"
      ? "USD"
      : currencyParam === "UAH"
        ? "UAH"
        : defaults.currency;

  const heatingParam = sp.get("heating")?.trim();
  const heating: Heating | "any" | undefined =
    heatingParam && VALID_HEATINGS.has(heatingParam as Heating | "any")
      ? (heatingParam as Heating | "any")
      : defaults.heating;

  const sellerParam = sp.get("seller")?.trim();
  const seller: Seller | "any" | undefined =
    sellerParam && VALID_SELLERS.has(sellerParam as Seller | "any")
      ? (sellerParam as Seller | "any")
      : defaults.seller;

  const statusParam = sp.get("status")?.trim();
  const status: FlatStatus | "all" | undefined =
    statusParam && VALID_STATUSES.has(statusParam as FlatStatus | "all")
      ? (statusParam as FlatStatus | "all")
      : defaults.status;

  const sortParam = sp.get("sort")?.trim();
  const sort: NonNullable<FlatFilters["sort"]> =
    sortParam && VALID_SORTS.has(sortParam as NonNullable<FlatFilters["sort"]>)
      ? (sortParam as NonNullable<FlatFilters["sort"]>)
      : (defaults.sort ?? "newest");

  const { minPrice, maxPrice } = normalizePriceRange(
    sanitizeNonNegativeInt(sp.get("minPrice")) ?? defaults.minPrice,
    sanitizeNonNegativeInt(sp.get("maxPrice")) ?? defaults.maxPrice
  );

  const parsedBounds = parseBoundsString(sp.get("bounds"));
  const defaultBounds = isValidBounds(defaults.bounds)
    ? defaults.bounds
    : undefined;

  return {
    q: parsedQ ?? defaults.q,
    districts: parseList(sp, "districts") ?? defaults.districts,
    streets: parseList(sp, "streets") ?? defaults.streets,
    minPrice,
    maxPrice,
    currency,
    rooms:
      parsedRooms && parsedRooms.length > 0 ? parsedRooms : defaults.rooms,
    sources:
      parsedSources && parsedSources.length > 0
        ? parsedSources
        : defaults.sources,
    remonts:
      parsedRemonts && parsedRemonts.length > 0
        ? parsedRemonts
        : defaults.remonts,
    minScore:
      sanitizeScore(sp.get("minScore")) ?? sanitizeScore(defaults.minScore),
    heating,
    seller,
    onlyDoubleBed: parseBool(sp, "onlyDoubleBed") ?? defaults.onlyDoubleBed,
    onlyBathtub: parseBool(sp, "onlyBathtub") ?? defaults.onlyBathtub,
    onlyInZone: parseBool(sp, "onlyInZone") ?? defaults.onlyInZone,
    hideScam: parseBool(sp, "hideScam") ?? defaults.hideScam,
    hideHidden: parseBool(sp, "hideHidden") ?? defaults.hideHidden,
    status,
    sort,
    bounds: parsedBounds ?? defaultBounds,
  };
}
