"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { createParser, useQueryStates } from "nuqs";
import {
  VALID_HEATINGS,
  VALID_REMONTS,
  VALID_SELLERS,
  VALID_SORTS,
  VALID_SOURCES,
  VALID_STATUSES,
  decodeMaybeDoubleEncoded,
  dedupeNumbers,
  dedupeStrings,
  isValidBounds,
  normalizePriceRange,
  parseBoundsString,
  parseRoomToken,
  sanitizeNonNegativeInt,
  sanitizeScore,
} from "@/lib/filter-params";
import { shortStreetName } from "@/lib/streets";
import type {
  FlatFilters,
  FlatSource,
  FlatStatus,
  Heating,
  Remont,
  Seller,
} from "@/types/flat";

function arraysEqual<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function queryValuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return arraysEqual(a, b);
  }
  return false;
}

function createStringListParser<T extends string = string>(
  transform?: (item: string) => T | undefined
) {
  return createParser<T[]>({
    parse: (raw) => {
      const parts = decodeMaybeDoubleEncoded(raw).split(",");
      const out: T[] = [];
      const seen = new Set<string>();
      for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const mapped = transform ? transform(trimmed) : (trimmed as T);
        if (!mapped || seen.has(mapped)) continue;
        seen.add(mapped);
        out.push(mapped);
      }
      return out.length > 0 ? out : null;
    },
    serialize: (values) => dedupeStrings(values).join(","),
    eq: arraysEqual,
  });
}

const parseCleanString = createParser<string>({
  parse: (raw) => {
    const trimmed = decodeMaybeDoubleEncoded(raw).trim();
    return trimmed ? trimmed : null;
  },
  serialize: (value) => value.trim(),
});

const parseNonNegativeInt = createParser<number>({
  parse: (raw) => sanitizeNonNegativeInt(raw) ?? null,
  serialize: (value) => String(Math.max(0, Math.round(value))),
});

const parseMinScore = createParser<number>({
  parse: (raw) => sanitizeScore(raw) ?? null,
  serialize: (value) => String(Math.round(value)),
});

const parseRooms = createParser<number[]>({
  parse: (raw) => {
    const tokens = decodeMaybeDoubleEncoded(raw).split(",");
    const rooms = dedupeNumbers(
      tokens.map(parseRoomToken).filter((n): n is number => n !== undefined)
    );
    return rooms.length > 0 ? rooms : null;
  },
  serialize: (values) =>
    dedupeNumbers(
      values.filter((n) => Number.isInteger(n) && n >= 0 && n <= 20)
    ).join(","),
  eq: arraysEqual,
});

const parseCurrency = createParser<"UAH" | "USD">({
  parse: (raw) => {
    const upper = raw.trim().toUpperCase();
    return upper === "USD" || upper === "UAH" ? upper : null;
  },
  serialize: (value) => value,
});

const parseHeating = createParser<Heating | "any">({
  parse: (raw) => {
    const val = raw.trim();
    return VALID_HEATINGS.has(val as Heating | "any")
      ? (val as Heating | "any")
      : null;
  },
  serialize: (value) => value,
});

const parseSeller = createParser<Seller | "any">({
  parse: (raw) => {
    const val = raw.trim();
    return VALID_SELLERS.has(val as Seller | "any")
      ? (val as Seller | "any")
      : null;
  },
  serialize: (value) => value,
});

const parseStatus = createParser<FlatStatus | "all">({
  parse: (raw) => {
    const val = raw.trim();
    return VALID_STATUSES.has(val as FlatStatus | "all")
      ? (val as FlatStatus | "all")
      : null;
  },
  serialize: (value) => value,
});

const parseSort = createParser<NonNullable<FlatFilters["sort"]>>({
  parse: (raw) => {
    const val = raw.trim();
    return VALID_SORTS.has(val as NonNullable<FlatFilters["sort"]>)
      ? (val as NonNullable<FlatFilters["sort"]>)
      : null;
  },
  serialize: (value) => value,
});

const parseStrictBoolean = createParser<boolean>({
  parse: (raw) => {
    const val = raw.trim().toLowerCase();
    if (val === "true" || val === "1") return true;
    if (val === "false" || val === "0") return false;
    return null;
  },
  serialize: (value) => String(value),
});

const parseBounds = createParser<[number, number, number, number]>({
  parse: (raw) => parseBoundsString(raw) ?? null,
  serialize: (value) => value.join(","),
  eq: arraysEqual,
});

const parsers = {
  q: parseCleanString,
  districts: createStringListParser(),
  streets: createStringListParser((s) => shortStreetName(s) || undefined),
  minPrice: parseNonNegativeInt,
  maxPrice: parseNonNegativeInt,
  currency: parseCurrency,
  rooms: parseRooms,
  sources: createStringListParser<FlatSource>((s) =>
    VALID_SOURCES.has(s as FlatSource) ? (s as FlatSource) : undefined
  ),
  remonts: createStringListParser<Remont>((r) =>
    VALID_REMONTS.has(r as Remont) ? (r as Remont) : undefined
  ),
  minScore: parseMinScore,
  heating: parseHeating,
  seller: parseSeller,
  onlyDoubleBed: parseStrictBoolean,
  onlyBathtub: parseStrictBoolean,
  onlyInZone: parseStrictBoolean,
  hideScam: parseStrictBoolean,
  hideHidden: parseStrictBoolean,
  status: parseStatus,
  sort: parseSort,
  bounds: parseBounds,
};

type FilterQueryKey = keyof typeof parsers;
type FilterQueryState = {
  [K in FilterQueryKey]: ReturnType<(typeof parsers)[K]["parse"]>;
};

const FILTER_KEYS = Object.keys(parsers) as FilterQueryKey[];

const EMPTY_QUERY = Object.fromEntries(
  FILTER_KEYS.map((k) => [k, null])
) as Record<FilterQueryKey, null>;

function hasRawSearchParam(key: FilterQueryKey): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).has(key);
}

function hasAnyRawFilterParam(): boolean {
  if (typeof window === "undefined") return false;
  const sp = new URLSearchParams(window.location.search);
  return FILTER_KEYS.some((key) => sp.has(key));
}

export function serializeFlatFilters(filters: FlatFilters): string {
  const params = new URLSearchParams();

  const q = filters.q?.trim();
  if (q) {
    params.set("q", q);
  }

  const districts = filters.districts?.length
    ? dedupeStrings(filters.districts)
    : [];
  if (districts.length > 0) {
    params.set("districts", districts.join(","));
  }

  const streets = filters.streets?.length
    ? dedupeStrings(filters.streets)
    : [];
  if (streets.length > 0) {
    params.set("streets", streets.join(","));
  }

  const { minPrice, maxPrice } = normalizePriceRange(
    filters.minPrice,
    filters.maxPrice
  );
  if (minPrice !== undefined) {
    params.set("minPrice", String(minPrice));
  }
  if (maxPrice !== undefined) {
    params.set("maxPrice", String(maxPrice));
  }

  if (filters.currency === "USD") {
    params.set("currency", "USD");
  }

  const rooms = filters.rooms?.length
    ? dedupeNumbers(
        filters.rooms.filter(
          (r) => Number.isInteger(r) && r >= 0 && r <= 20
        )
      )
    : [];
  if (rooms.length > 0) {
    params.set("rooms", rooms.join(","));
  }

  const sources = filters.sources?.length
    ? dedupeStrings(filters.sources).filter((s): s is FlatSource =>
        VALID_SOURCES.has(s as FlatSource)
      )
    : [];
  if (sources.length > 0) {
    params.set("sources", sources.join(","));
  }

  const remonts = filters.remonts?.length
    ? dedupeStrings(filters.remonts).filter((r): r is Remont =>
        VALID_REMONTS.has(r as Remont)
      )
    : [];
  if (remonts.length > 0) {
    params.set("remonts", remonts.join(","));
  }

  const minScore = sanitizeScore(filters.minScore);
  if (minScore !== undefined) {
    params.set("minScore", String(minScore));
  }

  if (
    filters.heating &&
    filters.heating !== "any" &&
    VALID_HEATINGS.has(filters.heating)
  ) {
    params.set("heating", filters.heating);
  }

  if (
    filters.seller &&
    filters.seller !== "any" &&
    VALID_SELLERS.has(filters.seller)
  ) {
    params.set("seller", filters.seller);
  }

  if (filters.onlyDoubleBed) {
    params.set("onlyDoubleBed", "true");
  }
  if (filters.onlyBathtub) {
    params.set("onlyBathtub", "true");
  }
  if (filters.onlyInZone) {
    params.set("onlyInZone", "true");
  }
  if (filters.hideScam) {
    params.set("hideScam", "true");
  }
  if (filters.hideHidden !== undefined) {
    params.set("hideHidden", String(filters.hideHidden));
  }

  if (
    filters.status &&
    filters.status !== "all" &&
    VALID_STATUSES.has(filters.status)
  ) {
    params.set("status", filters.status);
  }

  if (
    filters.sort &&
    filters.sort !== "newest" &&
    VALID_SORTS.has(filters.sort)
  ) {
    params.set("sort", filters.sort);
  }

  if (isValidBounds(filters.bounds)) {
    params.set("bounds", filters.bounds.join(","));
  }

  return params.toString();
}

export function useFlatFilters() {
  const [query, setQuery] = useQueryStates(parsers, {
    history: "replace",
    shallow: true,
  });

  const queryRef = useRef<FilterQueryState>(query);
  useEffect(() => {
    queryRef.current = query;
  }, [query]);

  const filters: FlatFilters = useMemo(() => {
    const { minPrice, maxPrice } = normalizePriceRange(
      query.minPrice ?? undefined,
      query.maxPrice ?? undefined
    );

    return {
      q: query.q ?? undefined,
      districts: query.districts?.length ? query.districts : undefined,
      streets: query.streets?.length ? query.streets : undefined,
      minPrice,
      maxPrice,
      currency: query.currency === "USD" ? "USD" : "UAH",
      rooms: query.rooms?.length ? query.rooms : undefined,
      sources: query.sources?.length ? query.sources : undefined,
      remonts: query.remonts?.length ? query.remonts : undefined,
      minScore: query.minScore ?? undefined,
      heating: query.heating ?? "any",
      seller: query.seller ?? "any",
      onlyDoubleBed: query.onlyDoubleBed ?? false,
      onlyBathtub: query.onlyBathtub ?? false,
      onlyInZone: query.onlyInZone ?? false,
      hideScam: query.hideScam ?? false,
      hideHidden: query.hideHidden ?? true,
      status: query.status ?? "all",
      sort: query.sort ?? "newest",
      bounds: query.bounds ?? null,
    };
  }, [query]);

  const setFilters = useCallback(
    (patch: Partial<FlatFilters>) => {
      const current = queryRef.current;
      const candidates: Partial<FilterQueryState> = {};

      if ("q" in patch) {
        const trimmed = patch.q?.trim();
        candidates.q = trimmed ? trimmed : null;
      }

      if ("districts" in patch) {
        const cleaned = patch.districts?.length
          ? dedupeStrings(patch.districts)
          : [];
        candidates.districts = cleaned.length > 0 ? cleaned : null;
      }

      if ("streets" in patch) {
        const cleaned = patch.streets?.length
          ? dedupeStrings(patch.streets.map((s) => shortStreetName(s)))
          : [];
        candidates.streets = cleaned.length > 0 ? cleaned : null;
      }

      if ("minPrice" in patch || "maxPrice" in patch) {
        const rawMin =
          "minPrice" in patch
            ? sanitizeNonNegativeInt(patch.minPrice)
            : sanitizeNonNegativeInt(current.minPrice ?? undefined);
        const rawMax =
          "maxPrice" in patch
            ? sanitizeNonNegativeInt(patch.maxPrice)
            : sanitizeNonNegativeInt(current.maxPrice ?? undefined);
        const normalized = normalizePriceRange(rawMin, rawMax);
        const swapped =
          rawMin !== undefined && rawMax !== undefined && rawMin > rawMax;

        if ("minPrice" in patch || swapped) {
          candidates.minPrice = normalized.minPrice ?? null;
        }
        if ("maxPrice" in patch || swapped) {
          candidates.maxPrice = normalized.maxPrice ?? null;
        }
      }

      if ("currency" in patch) {
        candidates.currency = patch.currency === "USD" ? "USD" : null;
      }

      if ("rooms" in patch) {
        const cleaned = patch.rooms?.length
          ? dedupeNumbers(
              patch.rooms.filter(
                (r) => Number.isInteger(r) && r >= 0 && r <= 20
              )
            )
          : [];
        candidates.rooms = cleaned.length > 0 ? cleaned : null;
      }

      if ("sources" in patch) {
        const cleaned = patch.sources?.length
          ? dedupeStrings(patch.sources).filter((s): s is FlatSource =>
              VALID_SOURCES.has(s as FlatSource)
            )
          : [];
        candidates.sources = cleaned.length > 0 ? cleaned : null;
      }

      if ("remonts" in patch) {
        const cleaned = patch.remonts?.length
          ? dedupeStrings(patch.remonts).filter((r): r is Remont =>
              VALID_REMONTS.has(r as Remont)
            )
          : [];
        candidates.remonts = cleaned.length > 0 ? cleaned : null;
      }

      if ("minScore" in patch) {
        candidates.minScore = sanitizeScore(patch.minScore) ?? null;
      }

      if ("heating" in patch) {
        candidates.heating =
          patch.heating &&
          patch.heating !== "any" &&
          VALID_HEATINGS.has(patch.heating)
            ? patch.heating
            : null;
      }

      if ("seller" in patch) {
        candidates.seller =
          patch.seller &&
          patch.seller !== "any" &&
          VALID_SELLERS.has(patch.seller)
            ? patch.seller
            : null;
      }

      if ("onlyDoubleBed" in patch) {
        candidates.onlyDoubleBed = patch.onlyDoubleBed ? true : null;
      }
      if ("onlyBathtub" in patch) {
        candidates.onlyBathtub = patch.onlyBathtub ? true : null;
      }
      if ("onlyInZone" in patch) {
        candidates.onlyInZone = patch.onlyInZone ? true : null;
      }
      if ("hideScam" in patch) {
        candidates.hideScam = patch.hideScam ? true : null;
      }
      if ("hideHidden" in patch) {
        candidates.hideHidden = patch.hideHidden === false ? false : null;
      }

      if ("status" in patch) {
        candidates.status =
          patch.status &&
          patch.status !== "all" &&
          VALID_STATUSES.has(patch.status)
            ? patch.status
            : null;
      }

      if ("sort" in patch) {
        candidates.sort =
          patch.sort &&
          patch.sort !== "newest" &&
          VALID_SORTS.has(patch.sort)
            ? patch.sort
            : null;
      }

      if ("bounds" in patch) {
        candidates.bounds = isValidBounds(patch.bounds) ? patch.bounds : null;
      }

      const diff: Partial<FilterQueryState> = {};
      let hasChanges = false;

      for (const key of Object.keys(candidates) as FilterQueryKey[]) {
        const nextVal = candidates[key];
        const prevVal = current[key];

        if (nextVal === null) {
          if (prevVal !== null || hasRawSearchParam(key)) {
            (diff as Record<string, unknown>)[key] = null;
            hasChanges = true;
          }
        } else if (!queryValuesEqual(prevVal, nextVal)) {
          (diff as Record<string, unknown>)[key] = nextVal;
          hasChanges = true;
        }
      }

      if (!hasChanges) return;

      queryRef.current = { ...current, ...diff };
      void setQuery(diff);
    },
    [setQuery]
  );

  const resetFilters = useCallback(() => {
    const current = queryRef.current;
    const hasActiveQuery = FILTER_KEYS.some((k) => current[k] !== null);
    if (!hasActiveQuery && !hasAnyRawFilterParam()) return;

    queryRef.current = { ...EMPTY_QUERY };
    void setQuery(EMPTY_QUERY);
  }, [setQuery]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.q?.trim()) count++;
    if (filters.districts?.length) count++;
    if (filters.streets?.length) count++;
    if (filters.minPrice != null || filters.maxPrice != null) count++;
    if (filters.rooms?.length) count++;
    if (filters.sources?.length) count++;
    if (filters.remonts?.length) count++;
    if (filters.minScore != null) count++;
    if (filters.heating && filters.heating !== "any") count++;
    if (filters.seller && filters.seller !== "any") count++;
    if (filters.onlyDoubleBed) count++;
    if (filters.onlyBathtub) count++;
    if (filters.onlyInZone) count++;
    if (filters.hideScam) count++;
    if (filters.hideHidden === false) count++;
    if (filters.status && filters.status !== "all") count++;
    if (filters.bounds) count++;
    return count;
  }, [filters]);

  const toQueryString = useCallback(
    () => serializeFlatFilters(filters),
    [filters]
  );

  return {
    filters,
    setFilters,
    resetFilters,
    activeFilterCount,
    toQueryString,
  };
}
