import { NextRequest, NextResponse } from "next/server";
import { isGeminiChecked } from "@/components/flats/flat-utils";
import { parseFlatFiltersFromSearchParams } from "@/lib/filter-params";
import { queryFlats } from "@/lib/store";
import { shortStreetName } from "@/lib/streets";
import { LVIV_DISTRICTS, type FlatListing } from "@/types/flat";

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function summarize(items: FlatListing[]) {
  const count = items.length;
  const pricesUah = items.map((i) => i.priceUah).filter((v) => v > 0);
  const pricesUsd = items.map((i) => i.priceUsd).filter((v) => v > 0);
  const perSqm = items
    .filter((i) => i.area && i.area > 0 && i.priceUah > 0)
    .map((i) => Math.round(i.priceUah / (i.area as number)));

  const avgScore =
    count > 0
      ? Math.round((items.reduce((s, i) => s + i.score, 0) / count) * 10) / 10
      : null;

  const ownerCount = items.filter((i) => i.seller === "owner").length;
  const inZoneCount = items.filter((i) => i.inZone).length;
  const scamCount = items.filter(
    (i) => i.internetPhoto || i.newAccount
  ).length;

  return {
    count,
    medianPriceUah: median(pricesUah),
    medianPriceUsd: median(pricesUsd),
    medianPricePerSqm: median(perSqm),
    avgScore,
    ownerPct: count > 0 ? Math.round((ownerCount / count) * 100) : 0,
    inZonePct: count > 0 ? Math.round((inZoneCount / count) * 100) : 0,
    scamCount,
  };
}

function buildDailyTrends(items: FlatListing[]) {
  const byDay = new Map<string, FlatListing[]>();
  for (const item of items) {
    const day = (item.publishedAt || item.createdAt).slice(0, 10);
    if (!day) continue;
    const arr = byDay.get(day);
    if (arr) arr.push(item);
    else byDay.set(day, [item]);
  }
  return Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({
      date,
      count: list.length,
      medianPriceUah: median(list.map((i) => i.priceUah).filter((v) => v > 0)),
      avgScore:
        list.length > 0
          ? Math.round(
              (list.reduce((s, i) => s + i.score, 0) / list.length) * 10
            ) / 10
          : null,
    }));
}

const PRICE_BUCKETS = [
  { key: "<12k", label: "до 12к", min: 0, max: 11999 },
  { key: "12-16k", label: "12–16к", min: 12000, max: 15999 },
  { key: "16-20k", label: "16–20к", min: 16000, max: 19999 },
  { key: "20-25k", label: "20–25к", min: 20000, max: 25000 },
  { key: "25k+", label: "25к+", min: 25001, max: Number.MAX_SAFE_INTEGER },
];

export async function GET(request: NextRequest) {
  const filters = parseFlatFiltersFromSearchParams(
    request.nextUrl.searchParams,
    { hideHidden: true, sort: "newest" }
  );

  const [overallItems, selectionItems] = await Promise.all([
    queryFlats({ hideHidden: false, sort: "newest" }),
    queryFlats(filters),
  ]);

  const hasSelectionFilter = Boolean(
    filters.q ||
      filters.districts?.length ||
      filters.streets?.length ||
      filters.minPrice !== undefined ||
      filters.maxPrice !== undefined ||
      filters.rooms?.length ||
      filters.sources?.length ||
      filters.remonts?.length ||
      filters.minScore !== undefined ||
      (filters.heating && filters.heating !== "any") ||
      (filters.seller && filters.seller !== "any") ||
      filters.onlyDoubleBed ||
      filters.onlyBathtub ||
      filters.onlyInZone ||
      filters.hideScam ||
      (filters.status && filters.status !== "all") ||
      filters.bounds
  );

  const priceBuckets = PRICE_BUCKETS.map((b) => ({
    key: b.key,
    label: b.label,
    overallCount: overallItems.filter(
      (i) => i.priceUah >= b.min && i.priceUah <= b.max
    ).length,
    selectionCount: selectionItems.filter(
      (i) => i.priceUah >= b.min && i.priceUah <= b.max
    ).length,
  }));

  const bySource = (["olx", "lun", "domria", "viktor"] as const).map(
    (source) => {
      const list = selectionItems.filter((i) => i.source === source);
      return {
        source,
        count: list.length,
        medianPriceUah: median(
          list.map((i) => i.priceUah).filter((v) => v > 0)
        ),
      };
    }
  );

  const byRooms = [
    {
      key: "studio",
      label: "Студія",
      match: (i: FlatListing) => i.studio || i.rooms === 0,
    },
    {
      key: "1",
      label: "1 кімн.",
      match: (i: FlatListing) => !i.studio && i.rooms === 1,
    },
    {
      key: "2",
      label: "2 кімн.",
      match: (i: FlatListing) => !i.studio && i.rooms === 2,
    },
    {
      key: "3+",
      label: "3+ кімн.",
      match: (i: FlatListing) => !i.studio && i.rooms !== null && i.rooms >= 3,
    },
  ].map((group) => {
    const list = selectionItems.filter(group.match);
    return {
      key: group.key,
      label: group.label,
      count: list.length,
      medianPriceUah: median(list.map((i) => i.priceUah).filter((v) => v > 0)),
    };
  });

  const byScore = [5, 4, 3, 2, 1].map((score) => {
    const list = selectionItems.filter((i) => i.score === score);
    return {
      score,
      count: list.length,
      medianPriceUah: median(list.map((i) => i.priceUah).filter((v) => v > 0)),
    };
  });

  const byRemont = (
    ["novobudova", "norm", "babkin", "vsratyi", "unknown"] as const
  ).map((remont) => {
    const list = selectionItems.filter((i) => i.remont === remont);
    return {
      remont,
      count: list.length,
      medianPriceUah: median(list.map((i) => i.priceUah).filter((v) => v > 0)),
    };
  });

  const districtMap = new Map<string, FlatListing[]>();
  for (const district of LVIV_DISTRICTS) {
    districtMap.set(district, []);
  }
  const canonicalDistrictByLower = new Map<string, string>(
    LVIV_DISTRICTS.map((d) => [d.toLowerCase(), d])
  );
  for (const item of selectionItems) {
    const raw = item.district?.trim();
    if (!raw) continue;
    const canonical = canonicalDistrictByLower.get(raw.toLowerCase()) ?? raw;
    const arr = districtMap.get(canonical);
    if (arr) arr.push(item);
    else districtMap.set(canonical, [item]);
  }
  const byDistrict = Array.from(districtMap.entries())
    .map(([district, list]) => {
      const perSqm = list
        .filter((i) => i.area && i.area > 0 && i.priceUah > 0)
        .map((i) => Math.round(i.priceUah / (i.area as number)));
      return {
        district,
        count: list.length,
        medianPriceUah: median(
          list.map((i) => i.priceUah).filter((v) => v > 0)
        ),
        medianPerSqm: median(perSqm),
        avgScore:
          list.length > 0
            ? Math.round(
                (list.reduce((s, i) => s + i.score, 0) / list.length) * 10
              ) / 10
            : null,
      };
    })
    .sort((a, b) => b.count - a.count);

  const checkedCount = selectionItems.filter((i) => isGeminiChecked(i)).length;
  const totalCount = selectionItems.length;
  const aiCoverage = {
    checkedCount,
    totalCount,
    checkedPct:
      totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0,
  };

  const ownerItems = selectionItems.filter((i) => i.seller === "owner");
  const agencyItems = selectionItems.filter((i) => i.seller === "agency");
  const sellerComparison = {
    ownerCount: ownerItems.length,
    ownerMedianUah: median(
      ownerItems.map((i) => i.priceUah).filter((v) => v > 0)
    ),
    agencyCount: agencyItems.length,
    agencyMedianUah: median(
      agencyItems.map((i) => i.priceUah).filter((v) => v > 0)
    ),
  };

  const droppedItems = selectionItems
    .filter(
      (i): i is FlatListing & { previousPriceUah: number } =>
        i.previousPriceUah != null &&
        i.previousPriceUah > 0 &&
        i.priceUah > 0 &&
        i.previousPriceUah > i.priceUah
    )
    .map((i) => {
      const dropUah = i.previousPriceUah - i.priceUah;
      const dropPct = Math.round((dropUah / i.previousPriceUah) * 100);
      return {
        id: i.id,
        street: i.street ? shortStreetName(i.street) : null,
        title: i.title,
        priceUah: i.priceUah,
        previousPriceUah: i.previousPriceUah,
        dropUah,
        dropPct,
      };
    })
    .sort((a, b) => b.dropUah - a.dropUah || b.dropPct - a.dropPct);

  const priceDrops = {
    count: droppedItems.length,
    items: droppedItems.slice(0, 5),
  };

  const streetMap = new Map<string, FlatListing[]>();
  for (const item of selectionItems) {
    if (!item.street) continue;
    const sn = shortStreetName(item.street);
    const arr = streetMap.get(sn);
    if (arr) arr.push(item);
    else streetMap.set(sn, [item]);
  }
  const topStreets = Array.from(streetMap.entries())
    .map(([shortName, list]) => {
      const perSqm = list
        .filter((i) => i.area && i.area > 0 && i.priceUah > 0)
        .map((i) => Math.round(i.priceUah / (i.area as number)));
      return {
        shortName,
        count: list.length,
        medianPriceUah: median(
          list.map((i) => i.priceUah).filter((v) => v > 0)
        ),
        medianPerSqm: median(perSqm),
        avgScore:
          Math.round(
            (list.reduce((s, i) => s + i.score, 0) / list.length) * 10
          ) / 10,
      };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const history = selectionItems.slice(0, 25).map((i) => ({
    id: i.id,
    publishedAt: i.publishedAt,
    createdAt: i.createdAt,
    title: i.title,
    street: i.street ? shortStreetName(i.street) : null,
    priceUah: i.priceUah,
    priceUsd: i.priceUsd,
    area: i.area,
    rooms: i.rooms,
    score: i.score,
    source: i.source,
    sourceLabel: i.sourceLabel,
    status: i.status,
    inZone: i.inZone,
  }));

  return NextResponse.json({
    hasSelectionFilter,
    overall: summarize(overallItems),
    selection: summarize(selectionItems),
    trends: {
      overall: buildDailyTrends(overallItems),
      selection: buildDailyTrends(selectionItems),
    },
    priceBuckets,
    bySource,
    byRooms,
    byScore,
    byRemont,
    byDistrict,
    aiCoverage,
    sellerComparison,
    priceDrops,
    topStreets,
    history,
  });
}
