import type {
  FlatFilters,
  FlatSource,
  FlatStatus,
  Heating,
  Remont,
  Seller,
} from "@/types/flat";

function parseList(sp: URLSearchParams, key: string): string[] | undefined {
  const values = sp
    .getAll(key)
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean);
  return values.length > 0 ? values : undefined;
}

function parseBool(sp: URLSearchParams, key: string): boolean | undefined {
  const val = sp.get(key);
  if (val === null) return undefined;
  return val === "true" || val === "1";
}

function parseNum(sp: URLSearchParams, key: string): number | undefined {
  const val = sp.get(key);
  if (val === null || val === "") return undefined;
  const num = Number(val);
  return Number.isFinite(num) ? num : undefined;
}

function parseBounds(
  sp: URLSearchParams
): [number, number, number, number] | undefined {
  const raw = sp.get("bounds");
  if (!raw) return undefined;
  const parts = raw.split(",").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n)))
    return undefined;
  return [parts[0], parts[1], parts[2], parts[3]];
}

export function parseFlatFiltersFromSearchParams(
  sp: URLSearchParams,
  defaults: Partial<FlatFilters> = {}
): FlatFilters {
  const roomsRaw = parseList(sp, "rooms");
  const rooms = roomsRaw
    ?.map((r) => (r === "studio" ? 0 : Number(r)))
    .filter((n) => Number.isFinite(n));

  const currencyParam = sp.get("currency");
  const currency =
    currencyParam === "USD"
      ? "USD"
      : currencyParam === "UAH"
        ? "UAH"
        : defaults.currency;

  const sortParam = sp.get("sort");
  const sort =
    sortParam === "score" ||
    sortParam === "price_asc" ||
    sortParam === "price_desc"
      ? sortParam
      : (defaults.sort ?? "newest");

  return {
    q: sp.get("q") ?? defaults.q,
    districts: parseList(sp, "districts") ?? defaults.districts,
    streets: parseList(sp, "streets") ?? defaults.streets,
    minPrice: parseNum(sp, "minPrice") ?? defaults.minPrice,
    maxPrice: parseNum(sp, "maxPrice") ?? defaults.maxPrice,
    currency,
    rooms: rooms && rooms.length > 0 ? rooms : defaults.rooms,
    sources:
      (parseList(sp, "sources") as FlatSource[] | undefined) ??
      defaults.sources,
    remonts:
      (parseList(sp, "remonts") as Remont[] | undefined) ?? defaults.remonts,
    minScore: parseNum(sp, "minScore") ?? defaults.minScore,
    heating:
      (sp.get("heating") as Heating | "any" | null) ?? defaults.heating,
    seller: (sp.get("seller") as Seller | "any" | null) ?? defaults.seller,
    onlyDoubleBed: parseBool(sp, "onlyDoubleBed") ?? defaults.onlyDoubleBed,
    onlyBathtub: parseBool(sp, "onlyBathtub") ?? defaults.onlyBathtub,
    onlyInZone: parseBool(sp, "onlyInZone") ?? defaults.onlyInZone,
    hideScam: parseBool(sp, "hideScam") ?? defaults.hideScam,
    hideHidden: parseBool(sp, "hideHidden") ?? defaults.hideHidden,
    status:
      (sp.get("status") as FlatStatus | "all" | null) ?? defaults.status,
    sort,
    bounds: parseBounds(sp) ?? defaults.bounds,
  };
}
