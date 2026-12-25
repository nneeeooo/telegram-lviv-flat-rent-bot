"use client";

import { useCallback, useMemo } from "react";
import {
  parseAsArrayOf,
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  useQueryStates,
} from "nuqs";
import type {
  FlatFilters,
  FlatSource,
  FlatStatus,
  Heating,
  Remont,
  Seller,
} from "@/types/flat";

const parsers = {
  q: parseAsString,
  districts: parseAsArrayOf(parseAsString),
  streets: parseAsArrayOf(parseAsString),
  minPrice: parseAsInteger,
  maxPrice: parseAsInteger,
  currency: parseAsString,
  rooms: parseAsArrayOf(parseAsInteger),
  sources: parseAsArrayOf(parseAsString),
  remonts: parseAsArrayOf(parseAsString),
  minScore: parseAsInteger,
  heating: parseAsString,
  seller: parseAsString,
  onlyDoubleBed: parseAsBoolean,
  onlyBathtub: parseAsBoolean,
  onlyInZone: parseAsBoolean,
  hideScam: parseAsBoolean,
  hideHidden: parseAsBoolean,
  status: parseAsString,
  sort: parseAsString,
  bounds: parseAsString,
};

function parseBounds(raw: string | null): [number, number, number, number] | null {
  if (!raw) return null;
  const parts = raw.split(",").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  return [parts[0], parts[1], parts[2], parts[3]];
}

export function serializeFlatFilters(filters: FlatFilters): string {
  const params = new URLSearchParams();

  if (filters.q?.trim()) {
    params.set("q", filters.q.trim());
  }
  if (filters.districts?.length) {
    params.set("districts", filters.districts.join(","));
  }
  if (filters.streets?.length) {
    params.set("streets", filters.streets.join(","));
  }
  if (filters.minPrice != null) {
    params.set("minPrice", String(filters.minPrice));
  }
  if (filters.maxPrice != null) {
    params.set("maxPrice", String(filters.maxPrice));
  }
  if (filters.currency) {
    params.set("currency", filters.currency);
  }
  if (filters.rooms?.length) {
    params.set("rooms", filters.rooms.join(","));
  }
  if (filters.sources?.length) {
    params.set("sources", filters.sources.join(","));
  }
  if (filters.remonts?.length) {
    params.set("remonts", filters.remonts.join(","));
  }
  if (filters.minScore != null) {
    params.set("minScore", String(filters.minScore));
  }
  if (filters.heating && filters.heating !== "any") {
    params.set("heating", filters.heating);
  }
  if (filters.seller && filters.seller !== "any") {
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
  if (filters.status && filters.status !== "all") {
    params.set("status", filters.status);
  }
  if (filters.sort) {
    params.set("sort", filters.sort);
  }
  if (filters.bounds) {
    params.set("bounds", filters.bounds.join(","));
  }

  return params.toString();
}

export function useFlatFilters() {
  const [query, setQuery] = useQueryStates(parsers, {
    history: "replace",
    shallow: false,
  });

  const filters: FlatFilters = useMemo(
    () => ({
      q: query.q ?? undefined,
      districts: query.districts?.length ? query.districts : undefined,
      streets: query.streets?.length ? query.streets : undefined,
      minPrice: query.minPrice ?? undefined,
      maxPrice: query.maxPrice ?? undefined,
      currency: (query.currency === "USD" ? "USD" : "UAH") as "UAH" | "USD",
      rooms: query.rooms?.length ? query.rooms : undefined,
      sources: query.sources?.length ? (query.sources as FlatSource[]) : undefined,
      remonts: query.remonts?.length ? (query.remonts as Remont[]) : undefined,
      minScore: query.minScore ?? undefined,
      heating: (query.heating as Heating | "any" | null) ?? "any",
      seller: (query.seller as Seller | "any" | null) ?? "any",
      onlyDoubleBed: query.onlyDoubleBed ?? false,
      onlyBathtub: query.onlyBathtub ?? false,
      onlyInZone: query.onlyInZone ?? false,
      hideScam: query.hideScam ?? false,
      hideHidden: query.hideHidden ?? true,
      status: (query.status as FlatStatus | "all" | null) ?? "all",
      sort:
        (query.sort as FlatFilters["sort"] | null) ?? "newest",
      bounds: parseBounds(query.bounds),
    }),
    [query]
  );

  const setFilters = useCallback(
    (patch: Partial<FlatFilters>) => {
      const next: Record<string, unknown> = {};

      if ("q" in patch) {
        next.q = patch.q?.trim() ? patch.q : null;
      }
      if ("districts" in patch) {
        next.districts = patch.districts?.length ? patch.districts : null;
      }
      if ("streets" in patch) {
        next.streets = patch.streets?.length ? patch.streets : null;
      }
      if ("minPrice" in patch) {
        next.minPrice = patch.minPrice ?? null;
      }
      if ("maxPrice" in patch) {
        next.maxPrice = patch.maxPrice ?? null;
      }
      if ("currency" in patch) {
        next.currency =
          patch.currency && patch.currency !== "UAH" ? patch.currency : null;
      }
      if ("rooms" in patch) {
        next.rooms = patch.rooms?.length ? patch.rooms : null;
      }
      if ("sources" in patch) {
        next.sources = patch.sources?.length ? patch.sources : null;
      }
      if ("remonts" in patch) {
        next.remonts = patch.remonts?.length ? patch.remonts : null;
      }
      if ("minScore" in patch) {
        next.minScore = patch.minScore ?? null;
      }
      if ("heating" in patch) {
        next.heating =
          patch.heating && patch.heating !== "any" ? patch.heating : null;
      }
      if ("seller" in patch) {
        next.seller =
          patch.seller && patch.seller !== "any" ? patch.seller : null;
      }
      if ("onlyDoubleBed" in patch) {
        next.onlyDoubleBed = patch.onlyDoubleBed ? true : null;
      }
      if ("onlyBathtub" in patch) {
        next.onlyBathtub = patch.onlyBathtub ? true : null;
      }
      if ("onlyInZone" in patch) {
        next.onlyInZone = patch.onlyInZone ? true : null;
      }
      if ("hideScam" in patch) {
        next.hideScam = patch.hideScam ? true : null;
      }
      if ("hideHidden" in patch) {
        next.hideHidden = patch.hideHidden === false ? false : null;
      }
      if ("status" in patch) {
        next.status =
          patch.status && patch.status !== "all" ? patch.status : null;
      }
      if ("sort" in patch) {
        next.sort = patch.sort && patch.sort !== "newest" ? patch.sort : null;
      }
      if ("bounds" in patch) {
        next.bounds = patch.bounds ? patch.bounds.join(",") : null;
      }

      void setQuery(next);
    },
    [setQuery]
  );

  const resetFilters = useCallback(() => {
    void setQuery({
      q: null,
      districts: null,
      streets: null,
      minPrice: null,
      maxPrice: null,
      currency: null,
      rooms: null,
      sources: null,
      remonts: null,
      minScore: null,
      heating: null,
      seller: null,
      onlyDoubleBed: null,
      onlyBathtub: null,
      onlyInZone: null,
      hideScam: null,
      hideHidden: null,
      status: null,
      sort: null,
      bounds: null,
    });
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
