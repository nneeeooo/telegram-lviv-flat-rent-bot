"use client";

import * as React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Building2,
  ChevronRight,
  Clock,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  User,
} from "lucide-react";
import { useFlatFilters } from "@/hooks/use-flat-filters";
import { cn } from "@/lib/utils";
import type { FlatSource, FlatStatus, Remont } from "@/types/flat";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GeminiIcon } from "@/components/flats/gemini-badge";
import { SourceLogo } from "@/components/flats/source-badge";
import {
  HEATING_LABELS,
  REMONT_LABELS,
  SELLER_LABELS,
  SOURCE_LABELS,
  STATUS_LABELS,
  formatMoney,
  formatPublishedDate,
  getScoreMeta,
  getSourceLabel,
} from "@/components/flats/flat-utils";

interface SummaryStats {
  count: number;
  medianPriceUah: number | null;
  medianPriceUsd: number | null;
  medianPricePerSqm: number | null;
  avgScore: number | null;
  ownerPct: number;
  inZonePct: number;
  scamCount: number;
}

interface DailyTrend {
  date: string;
  count: number;
  medianPriceUah: number | null;
  avgScore: number | null;
}

interface DistrictBreakdown {
  district: string;
  count: number;
  medianPriceUah: number | null;
  medianPerSqm: number | null;
  avgScore: number | null;
}

interface AiCoverageStats {
  checkedCount: number;
  totalCount: number;
  checkedPct: number;
}

interface SellerComparisonStats {
  ownerCount: number;
  ownerMedianUah: number | null;
  agencyCount: number;
  agencyMedianUah: number | null;
}

interface PriceDropItem {
  id: string;
  street: string | null;
  title: string;
  priceUah: number;
  previousPriceUah: number;
  dropUah: number;
  dropPct: number;
}

interface AnalysisResponse {
  hasSelectionFilter: boolean;
  overall: SummaryStats;
  selection: SummaryStats;
  trends: {
    overall: DailyTrend[];
    selection: DailyTrend[];
  };
  priceBuckets: Array<{
    key: string;
    label: string;
    overallCount: number;
    selectionCount: number;
  }>;
  bySource: Array<{
    source: FlatSource;
    count: number;
    medianPriceUah: number | null;
  }>;
  byRooms: Array<{
    key: string;
    label: string;
    count: number;
    medianPriceUah: number | null;
  }>;
  byScore: Array<{
    score: number;
    count: number;
    medianPriceUah: number | null;
  }>;
  byRemont: Array<{
    remont: Remont;
    count: number;
    medianPriceUah: number | null;
  }>;
  byDistrict: DistrictBreakdown[];
  aiCoverage: AiCoverageStats;
  sellerComparison: SellerComparisonStats;
  priceDrops: {
    count: number;
    items: PriceDropItem[];
  };
  topStreets: Array<{
    shortName: string;
    count: number;
    medianPriceUah: number | null;
    medianPerSqm: number | null;
    avgScore: number;
  }>;
  history: Array<{
    id: string;
    publishedAt: string;
    createdAt: string;
    title: string;
    street: string | null;
    priceUah: number;
    priceUsd: number;
    area: number | null;
    rooms: number | null;
    score: number;
    source: FlatSource;
    sourceLabel: string;
    status: FlatStatus;
    inZone: boolean;
  }>;
}

function formatDayShort(isoDate: string): string {
  const [, m, d] = isoDate.split("-");
  return d && m ? `${d}.${m}` : isoDate;
}

function pluralizeUk(
  count: number,
  one: string,
  few: string,
  many: string
): string {
  const abs = Math.abs(count);
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 19) return many;
  const mod10 = abs % 10;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

function AnalysisContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { filters, resetFilters, activeFilterCount, toQueryString } =
    useFlatFilters();
  const [scope, setScope] = React.useState<"selection" | "overall">("selection");
  const [hoveredDate, setHoveredDate] = React.useState<string | null>(null);

  const queryString = toQueryString();
  const rawSearchString = searchParams.toString();
  const backToSearchHref = rawSearchString ? `/?${rawSearchString}` : "/";

  const { data, isLoading, isError } = useQuery<AnalysisResponse>({
    queryKey: ["analysis", queryString],
    queryFn: async () => {
      const url = queryString
        ? `/api/analysis?${queryString}`
        : "/api/analysis";
      const res = await fetch(url);
      if (!res.ok) throw new Error("Failed to load analysis");
      return res.json();
    },
  });

  const activeStats =
    scope === "overall" ? data?.overall : data?.selection;
  const activeTrends = React.useMemo(
    () =>
      (scope === "overall" ? data?.trends.overall : data?.trends.selection) ??
      [],
    [scope, data]
  );

  const hoveredDay = React.useMemo(
    () =>
      hoveredDate
        ? (activeTrends.find((day) => day.date === hoveredDate) ?? null)
        : null,
    [activeTrends, hoveredDate]
  );

  const priceDeltaPct = React.useMemo(() => {
    if (
      !data?.hasSelectionFilter ||
      !data.overall.medianPriceUah ||
      !data.selection.medianPriceUah
    ) {
      return null;
    }
    return Math.round(
      ((data.selection.medianPriceUah - data.overall.medianPriceUah) /
        data.overall.medianPriceUah) *
        100
    );
  }, [data]);

  const sellerDelta = React.useMemo(() => {
    const owner = data?.sellerComparison.ownerMedianUah;
    const agency = data?.sellerComparison.agencyMedianUah;
    if (!owner || !agency || agency <= 0) return null;
    const diffUah = owner - agency;
    const diffPct = Math.round((diffUah / agency) * 100);
    return { diffUah, diffPct };
  }, [data]);

  const maxBucketCount = React.useMemo(() => {
    if (!data?.priceBuckets.length) return 1;
    return Math.max(
      1,
      ...data.priceBuckets.map((b) => Math.max(b.overallCount, b.selectionCount))
    );
  }, [data]);

  const maxDistrictCount = React.useMemo(() => {
    if (!data?.byDistrict.length) return 1;
    return Math.max(1, ...data.byDistrict.map((d) => d.count));
  }, [data]);

  const maxTrendCount = React.useMemo(
    () => Math.max(1, ...activeTrends.map((t) => t.count)),
    [activeTrends]
  );

  const maxTrendPrice = React.useMemo(
    () => Math.max(1, ...activeTrends.map((t) => t.medianPriceUah ?? 0)),
    [activeTrends]
  );

  const activeFilterChips = React.useMemo(() => {
    const chips: string[] = [];
    if (filters.districts?.length) {
      chips.push(`Райони: ${filters.districts.join(", ")}`);
    }
    if (filters.streets?.length) {
      chips.push(`Вулиці: ${filters.streets.join(", ")}`);
    }
    if (filters.rooms?.length) {
      const roomLabels = filters.rooms.map((r) =>
        r === 0 ? "Студія" : r >= 3 ? "3+" : String(r)
      );
      chips.push(`Кімнати: ${roomLabels.join(", ")}`);
    }
    if (filters.minPrice != null || filters.maxPrice != null) {
      const cur = filters.currency === "USD" ? "USD" : "UAH";
      if (filters.minPrice != null && filters.maxPrice != null) {
        chips.push(
          `Ціна: ${formatMoney(filters.minPrice, cur)} – ${formatMoney(filters.maxPrice, cur)}`
        );
      } else if (filters.minPrice != null) {
        chips.push(`Від ${formatMoney(filters.minPrice, cur)}`);
      } else if (filters.maxPrice != null) {
        chips.push(`До ${formatMoney(filters.maxPrice, cur)}`);
      }
    }
    if (filters.minScore != null) {
      chips.push(`AI ${filters.minScore}+`);
    }
    if (filters.sources?.length) {
      chips.push(
        `Джерела: ${filters.sources.map((s) => SOURCE_LABELS[s] ?? s).join(", ")}`
      );
    }
    if (filters.remonts?.length) {
      chips.push(
        `Ремонт: ${filters.remonts.map((r) => REMONT_LABELS[r]).join(", ")}`
      );
    }
    if (filters.heating && filters.heating !== "any") {
      chips.push(`Опалення: ${HEATING_LABELS[filters.heating]}`);
    }
    if (filters.seller && filters.seller !== "any") {
      chips.push(`Продавець: ${SELLER_LABELS[filters.seller]}`);
    }
    if (filters.status && filters.status !== "all") {
      chips.push(`Статус: ${STATUS_LABELS[filters.status]}`);
    }
    if (filters.onlyInZone) chips.push("Лише в зоні");
    if (filters.onlyDoubleBed) chips.push("Двоспальне ліжко");
    if (filters.onlyBathtub) chips.push("Ванна");
    if (filters.hideScam) chips.push("Без підозрілих");
    if (filters.bounds) chips.push("Область карти");
    if (filters.q?.trim()) chips.push(`«${filters.q.trim()}»`);
    return chips;
  }, [filters]);

  const selectedDistrictSet = React.useMemo(
    () => new Set((filters.districts ?? []).map((d) => d.toLowerCase())),
    [filters.districts]
  );

  const selectionTotal = data?.selection.count ?? 0;
  const aiCoverage = data?.aiCoverage;
  const sellerComparison = data?.sellerComparison;
  const unknownSellerCount = Math.max(
    0,
    selectionTotal -
      (sellerComparison?.ownerCount ?? 0) -
      (sellerComparison?.agencyCount ?? 0)
  );
  const priceDrops = data?.priceDrops;
  const hasDistrictData = (data?.byDistrict ?? []).some((d) => d.count > 0);

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 px-4 py-6 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
            <BarChart3 className="h-5 w-5 text-muted-foreground" />
            Аналітика та тренди ринку
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {data?.hasSelectionFilter
              ? `Порівняння поточної вибірки (${data.selection.count}) із загальною базою (${data.overall.count})`
              : `Огляд ринку оренди Львова · ${data?.overall.count ?? "—"} ${pluralizeUk(data?.overall.count ?? 0, "оголошення", "оголошення", "оголошень")} у базі`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border/70 bg-muted/40 p-0.5">
            <Button
              type="button"
              size="xs"
              variant={scope === "selection" ? "default" : "ghost"}
              onClick={() => setScope("selection")}
              className="tabular-nums"
            >
              Вибірка ({data?.selection.count ?? 0})
            </Button>
            <Button
              type="button"
              size="xs"
              variant={scope === "overall" ? "default" : "ghost"}
              onClick={() => setScope("overall")}
              className="tabular-nums"
            >
              Увесь ринок ({data?.overall.count ?? 0})
            </Button>
          </div>

          {activeFilterCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={resetFilters}
              className="gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Скинути фільтри ({activeFilterCount})
            </Button>
          )}

          <Link
            href={backToSearchHref}
            className={cn(
              buttonVariants({ variant: "secondary", size: "sm" }),
              "gap-1.5"
            )}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Повернутися до пошуку
          </Link>
        </div>
      </div>

      {/* Active selection filters */}
      {data?.hasSelectionFilter && activeFilterChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-2.5 text-xs">
          <span className="mr-1 font-medium text-muted-foreground">
            Активні фільтри:
          </span>
          {activeFilterChips.map((chip) => (
            <span
              key={chip}
              className="inline-flex items-center rounded-md border border-border/70 bg-card px-2 py-0.5 text-[11px] font-medium text-foreground"
            >
              {chip}
            </span>
          ))}
        </div>
      )}

      {isError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          Не вдалося завантажити аналітику. Спробуйте оновити сторінку.
        </div>
      )}

      {/* 5-Metric KPI Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="text-xs text-muted-foreground">
            {scope === "overall" ? "Квартир у базі" : "Квартир у вибірці"}
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {isLoading ? (
              <div className="h-7 w-16 animate-pulse rounded bg-muted" />
            ) : (
              (activeStats?.count ?? 0)
            )}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
            Всього в базі: {data?.overall.count ?? 0}
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
            <span>Медіанна ціна</span>
            {priceDeltaPct !== null &&
              priceDeltaPct !== 0 &&
              scope === "selection" && (
                <span
                  className={cn(
                    "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums",
                    priceDeltaPct < 0
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                  )}
                >
                  {priceDeltaPct < 0 ? (
                    <ArrowDownRight className="h-3 w-3" />
                  ) : (
                    <ArrowUpRight className="h-3 w-3" />
                  )}
                  {Math.abs(priceDeltaPct)}%
                </span>
              )}
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {isLoading ? (
              <div className="h-7 w-28 animate-pulse rounded bg-muted" />
            ) : activeStats?.medianPriceUah ? (
              formatMoney(activeStats.medianPriceUah, "UAH")
            ) : (
              "—"
            )}
          </div>
          <div className="mt-0.5 truncate text-[11px] tabular-nums text-muted-foreground">
            {activeStats?.medianPriceUsd
              ? `~${formatMoney(activeStats.medianPriceUsd, "USD")} · ринок ${
                  data?.overall.medianPriceUah
                    ? formatMoney(data.overall.medianPriceUah, "UAH")
                    : "—"
                }`
              : "Недостатньо даних"}
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Медіана за м²</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {isLoading ? (
              <div className="h-7 w-24 animate-pulse rounded bg-muted" />
            ) : activeStats?.medianPricePerSqm ? (
              `${formatMoney(activeStats.medianPricePerSqm, "UAH")}/м²`
            ) : (
              "—"
            )}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
            Ринок:{" "}
            {data?.overall.medianPricePerSqm
              ? `${formatMoney(data.overall.medianPricePerSqm, "UAH")}/м²`
              : "—"}
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Середній бал</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {isLoading ? (
              <div className="h-7 w-16 animate-pulse rounded bg-muted" />
            ) : (
              <>
                <Sparkles className="h-4 w-4 text-amber-500" />
                {activeStats?.avgScore != null
                  ? `${activeStats.avgScore}/5`
                  : "—"}
              </>
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
            {(activeStats?.scamCount ?? 0) > 0 ? (
              <>
                <ShieldAlert className="h-3 w-3 text-rose-500" />
                <span>Базовий + AI · Підозрілих: {activeStats?.scamCount}</span>
              </>
            ) : (
              <span>Базовий + AI · Підозрілих: 0</span>
            )}
          </div>
        </div>

        <div className="col-span-2 rounded-xl border border-border/70 bg-card p-3.5 md:col-span-1">
          <div className="text-xs text-muted-foreground">Власники · У зоні</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {isLoading ? (
              <div className="h-7 w-14 animate-pulse rounded bg-muted" />
            ) : activeStats ? (
              `${activeStats.ownerPct}%`
            ) : (
              "—"
            )}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
            У межах зони: {activeStats ? `${activeStats.inZonePct}%` : "—"}
          </div>
        </div>
      </div>

      {/* Insight Strip: Owners vs Agencies + Gemini AI Coverage */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* Owners vs Agencies */}
        <section className="flex flex-col justify-between gap-3 rounded-xl border border-border/70 bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Власники vs Ріелтори</h2>
            </div>

            {sellerDelta && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                  sellerDelta.diffUah < 0
                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                    : sellerDelta.diffUah > 0
                      ? "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                      : "bg-muted text-muted-foreground"
                )}
              >
                {sellerDelta.diffUah < 0 ? (
                  <>
                    <ArrowDownRight className="h-3 w-3" />
                    Власники дешевші на {Math.abs(sellerDelta.diffPct)}% (−
                    {formatMoney(Math.abs(sellerDelta.diffUah), "UAH")})
                  </>
                ) : sellerDelta.diffUah > 0 ? (
                  <>
                    <ArrowUpRight className="h-3 w-3" />
                    Власники дорожчі на {sellerDelta.diffPct}% (+
                    {formatMoney(sellerDelta.diffUah, "UAH")})
                  </>
                ) : (
                  "Медіанна ціна однакова"
                )}
              </span>
            )}
          </div>

          {isLoading ? (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="h-20 animate-pulse rounded-lg bg-muted/50" />
              <div className="h-20 animate-pulse rounded-lg bg-muted/50" />
            </div>
          ) : (sellerComparison?.ownerCount ?? 0) === 0 &&
            (sellerComparison?.agencyCount ?? 0) === 0 ? (
            <p className="py-4 text-xs text-muted-foreground">
              Недостатньо даних про продавців у поточній вибірці.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  href="/?seller=owner"
                  className="group rounded-lg border border-border/60 bg-muted/20 p-3 transition-colors hover:border-border hover:bg-muted/45"
                >
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                      <User className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Власники
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 opacity-50 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" />
                  </div>
                  <div className="mt-1.5 text-lg font-semibold tracking-tight tabular-nums">
                    {sellerComparison?.ownerMedianUah
                      ? formatMoney(sellerComparison.ownerMedianUah, "UAH")
                      : "—"}
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                    {sellerComparison?.ownerCount ?? 0}{" "}
                    {pluralizeUk(
                      sellerComparison?.ownerCount ?? 0,
                      "оголошення",
                      "оголошення",
                      "оголошень"
                    )}
                    {selectionTotal > 0 && sellerComparison
                      ? ` · ${Math.round((sellerComparison.ownerCount / selectionTotal) * 100)}%`
                      : ""}
                  </div>
                </Link>

                <Link
                  href="/?seller=agency"
                  className="group rounded-lg border border-border/60 bg-muted/20 p-3 transition-colors hover:border-border hover:bg-muted/45"
                >
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                      <Briefcase className="h-3.5 w-3.5 text-muted-foreground" />
                      Ріелтори
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 opacity-50 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" />
                  </div>
                  <div className="mt-1.5 text-lg font-semibold tracking-tight tabular-nums">
                    {sellerComparison?.agencyMedianUah
                      ? formatMoney(sellerComparison.agencyMedianUah, "UAH")
                      : "—"}
                  </div>
                  <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                    {sellerComparison?.agencyCount ?? 0}{" "}
                    {pluralizeUk(
                      sellerComparison?.agencyCount ?? 0,
                      "оголошення",
                      "оголошення",
                      "оголошень"
                    )}
                    {selectionTotal > 0 && sellerComparison
                      ? ` · ${Math.round((sellerComparison.agencyCount / selectionTotal) * 100)}%`
                      : ""}
                  </div>
                </Link>
              </div>

              {unknownSellerCount > 0 && (
                <p className="text-[11px] tabular-nums text-muted-foreground">
                  Ще {unknownSellerCount}{" "}
                  {pluralizeUk(
                    unknownSellerCount,
                    "оголошення",
                    "оголошення",
                    "оголошень"
                  )}{" "}
                  без вказаного типу продавця
                </p>
              )}
            </>
          )}
        </section>

        {/* Gemini AI Coverage */}
        <section className="flex flex-col justify-between gap-3 rounded-xl border border-border/70 bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GeminiIcon className="h-4 w-4" />
              <h2 className="text-sm font-semibold">Покриття Gemini AI</h2>
            </div>

            <Link
              href="/queue"
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Черга AI
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {isLoading ? (
            <div className="space-y-2.5">
              <div className="h-8 w-36 animate-pulse rounded bg-muted" />
              <div className="h-2 w-full animate-pulse rounded-full bg-muted" />
            </div>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tracking-tight tabular-nums">
                    {aiCoverage?.checkedPct ?? 0}%
                  </span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {aiCoverage?.checkedCount ?? 0} із{" "}
                    {aiCoverage?.totalCount ?? 0} перевірено
                  </span>
                </div>
                <span className="text-xs tabular-nums text-muted-foreground">
                  Без AI:{" "}
                  {Math.max(
                    0,
                    (aiCoverage?.totalCount ?? 0) -
                      (aiCoverage?.checkedCount ?? 0)
                  )}
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  style={{ width: `${aiCoverage?.checkedPct ?? 0}%` }}
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-rose-500 transition-all duration-500"
                />
              </div>

              <p className="text-[11px] text-muted-foreground">
                {(aiCoverage?.totalCount ?? 0) === 0
                  ? "Немає оголошень у поточній вибірці."
                  : (aiCoverage?.checkedCount ?? 0) ===
                      (aiCoverage?.totalCount ?? 0)
                    ? "Усі квартири в поточній вибірці вже проаналізовано Gemini AI."
                    : "Gemini аналізує фото на стан ремонту, ліжко, ванну, пральну машину та підозрілі ознаки."}
              </p>
            </>
          )}
        </section>
      </div>

      {/* Price Drops (conditionally shown when drops exist) */}
      {priceDrops && priceDrops.count > 0 && (
        <section className="overflow-hidden rounded-xl border border-border/70 bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
            <div className="flex items-center gap-2">
              <TrendingDown className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold">Останні зниження цін</h2>
              <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                {priceDrops.count}{" "}
                {pluralizeUk(
                  priceDrops.count,
                  "зниження",
                  "зниження",
                  "знижень"
                )}
              </span>
            </div>
            <span className="text-xs text-muted-foreground">
              Топ {priceDrops.items.length} найбільших падінь у вибірці
            </span>
          </div>

          <div className="divide-y divide-border/60">
            {priceDrops.items.map((drop) => (
              <Link
                key={drop.id}
                href={`/flats/${encodeURIComponent(drop.id)}`}
                className="group flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/35"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="truncate text-sm font-medium text-foreground group-hover:underline">
                    {drop.street ? `вул. ${drop.street}` : drop.title}
                  </div>
                  {drop.street && (
                    <div className="truncate text-xs text-muted-foreground">
                      {drop.title}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
                  <span className="text-xs line-through tabular-nums text-muted-foreground">
                    {formatMoney(drop.previousPriceUah, "UAH")}
                  </span>
                  <span className="text-sm font-semibold tabular-nums">
                    {formatMoney(drop.priceUah, "UAH")}
                  </span>
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    <ArrowDownRight className="h-3 w-3" />−
                    {formatMoney(drop.dropUah, "UAH")} (−{drop.dropPct}%)
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Lviv Districts Breakdown */}
      <section className="overflow-hidden rounded-xl border border-border/70 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Райони Львова</h2>
          </div>
          <span className="text-xs text-muted-foreground">
            Клікніть по району, щоб відкрити оголошення у пошуку
          </span>
        </div>

        {isLoading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-11 animate-pulse rounded-lg bg-muted/40"
              />
            ))}
          </div>
        ) : !hasDistrictData ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            Немає оголошень по районах у поточній вибірці.
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {(data?.byDistrict ?? []).map((row) => {
              const barPct =
                row.count > 0
                  ? Math.max(4, Math.round((row.count / maxDistrictCount) * 100))
                  : 0;
              const sharePct =
                selectionTotal > 0
                  ? Math.round((row.count / selectionTotal) * 100)
                  : 0;
              const isSelected = selectedDistrictSet.has(
                row.district.toLowerCase()
              );

              return (
                <Link
                  key={row.district}
                  href={`/?districts=${encodeURIComponent(row.district)}`}
                  className={cn(
                    "group block px-4 py-3 transition-colors hover:bg-muted/35",
                    row.count === 0 && "opacity-55",
                    isSelected && "bg-muted/25"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-foreground group-hover:underline">
                        {row.district}
                      </span>
                      {isSelected && (
                        <span className="rounded-full bg-primary/10 px-1.5 py-0.2 text-[10px] font-medium text-primary">
                          обрано
                        </span>
                      )}
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {row.count} кв.
                        {row.count > 0 ? ` (${sharePct}%)` : ""}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs tabular-nums sm:gap-4">
                      <span className="font-semibold text-foreground">
                        {row.medianPriceUah
                          ? formatMoney(row.medianPriceUah, "UAH")
                          : "—"}
                      </span>
                      <span className="hidden text-muted-foreground sm:inline">
                        {row.medianPerSqm
                          ? `${formatMoney(row.medianPerSqm, "UAH")}/м²`
                          : "—"}
                      </span>
                      <span className="w-12 text-right text-muted-foreground">
                        {row.avgScore != null ? `AI ${row.avgScore}` : "—"}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                    </div>
                  </div>

                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      style={{ width: `${barPct}%` }}
                      className="h-full rounded-full bg-primary/80 transition-all duration-300 group-hover:bg-primary"
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Trends by Date */}
      <section className="rounded-xl border border-border/70 bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <h2 className="text-sm font-semibold">
              Динаміка надходжень та медіанної ціни по днях
            </h2>
            <p className="text-xs text-muted-foreground">
              Наведіть на стовпчик, щоб побачити дату, кількість та медіанну ціну
            </p>
          </div>

          {hoveredDay ? (
            <div className="flex items-center gap-3 rounded-lg border border-border/70 bg-muted/40 px-3 py-1 text-xs tabular-nums">
              <span className="font-semibold">
                {formatDayShort(hoveredDay.date)}
              </span>
              <span>{hoveredDay.count} кв.</span>
              <span className="font-medium">
                {hoveredDay.medianPriceUah
                  ? formatMoney(hoveredDay.medianPriceUah, "UAH")
                  : "—"}
              </span>
              {hoveredDay.avgScore != null && (
                <span className="text-muted-foreground">
                  AI {hoveredDay.avgScore}/5
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-foreground/85" />
                Оголошення
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500/80" />
                Медіанна ціна
              </span>
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="h-44 animate-pulse rounded-lg bg-muted/40" />
        ) : activeTrends.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted-foreground">
            Немає даних для побудови динаміки.
          </div>
        ) : (
          <div className="overflow-x-auto pb-1">
            <div
              className={cn(
                "flex h-44 min-w-full items-end border-b border-border/60 pb-2",
                activeTrends.length < 6
                  ? "justify-center gap-6"
                  : "gap-2"
              )}
            >
              {activeTrends.map((day) => {
                const countHeight = Math.max(
                  10,
                  Math.round((day.count / maxTrendCount) * 100)
                );
                const pricePct = day.medianPriceUah
                  ? Math.round((day.medianPriceUah / maxTrendPrice) * 100)
                  : 0;
                const isActive = hoveredDate === day.date;

                return (
                  <div
                    key={day.date}
                    onMouseEnter={() => setHoveredDate(day.date)}
                    onMouseLeave={() => setHoveredDate(null)}
                    className={cn(
                      "group flex h-full cursor-pointer flex-col items-center justify-end gap-1 rounded-md px-1.5 py-1 transition-colors",
                      activeTrends.length < 6
                        ? "w-24 shrink-0"
                        : "min-w-[34px] flex-1",
                      isActive ? "bg-muted/50" : "hover:bg-muted/30"
                    )}
                  >
                    <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                      {day.count}
                    </span>
                    <div className="relative flex h-28 w-full max-w-11 items-end justify-center gap-1">
                      <div
                        style={{ height: `${countHeight}%` }}
                        className="w-1/2 rounded-t-sm bg-foreground/85 transition-opacity group-hover:opacity-100"
                        title={`Кількість: ${day.count}`}
                      />
                      {pricePct > 0 && (
                        <div
                          style={{ height: `${Math.max(10, pricePct)}%` }}
                          className="w-1/2 rounded-t-sm bg-emerald-500/80 transition-opacity group-hover:bg-emerald-500"
                          title={`Медіана: ${formatMoney(day.medianPriceUah!, "UAH")}`}
                        />
                      )}
                    </div>
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      {formatDayShort(day.date)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Price Distribution + Breakdowns */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Price Histogram */}
        <section className="rounded-xl border border-border/70 bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              Розподіл цін{" "}
              {data?.hasSelectionFilter
                ? "(вибірка vs ринок)"
                : scope === "overall"
                  ? "(увесь ринок)"
                  : "(активні оголошення)"}
            </h2>
            {data?.hasSelectionFilter && (
              <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  Вибірка
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-muted-foreground/45" />
                  Ринок
                </span>
              </div>
            )}
          </div>

          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-8 animate-pulse rounded bg-muted/40"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {(data?.priceBuckets ?? []).map((b) => {
                const overallPct = Math.round(
                  (b.overallCount / maxBucketCount) * 100
                );
                const selPct = Math.round(
                  (b.selectionCount / maxBucketCount) * 100
                );
                const shownCount =
                  !data?.hasSelectionFilter && scope === "overall"
                    ? b.overallCount
                    : b.selectionCount;
                return (
                  <div key={b.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{b.label}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {data?.hasSelectionFilter ? "Вибірка: " : "Оголошень: "}
                        <strong className="font-semibold text-foreground">
                          {shownCount}
                        </strong>
                        {data?.hasSelectionFilter && (
                          <> · Ринок: {b.overallCount}</>
                        )}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          style={{ width: `${selPct}%` }}
                          className="h-full rounded-full bg-primary transition-all duration-300"
                        />
                      </div>
                      {data?.hasSelectionFilter && (
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
                          <div
                            style={{ width: `${overallPct}%` }}
                            className="h-full rounded-full bg-muted-foreground/45 transition-all duration-300"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Breakdowns Tabs */}
        <section className="rounded-xl border border-border/70 bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">Зрізи по вибірці</h2>

          <Tabs defaultValue="source">
            <TabsList className="mb-3 grid w-full grid-cols-4">
              <TabsTrigger value="source">Джерела</TabsTrigger>
              <TabsTrigger value="rooms">Кімнати</TabsTrigger>
              <TabsTrigger value="score">AI бал</TabsTrigger>
              <TabsTrigger value="remont">Ремонт</TabsTrigger>
            </TabsList>

            <TabsContent value="source" className="space-y-2">
              {(data?.bySource ?? []).map((row) => (
                <div
                  key={row.source}
                  className={cn(
                    "flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 text-sm transition-colors hover:bg-muted/35",
                    row.count === 0 && "opacity-55"
                  )}
                >
                  <div className="flex items-center gap-2">
                    <SourceLogo source={row.source} />
                    <span className="font-medium">
                      {SOURCE_LABELS[row.source]}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
                    <span>{row.count} кв.</span>
                    <span className="font-semibold text-foreground">
                      {row.medianPriceUah
                        ? formatMoney(row.medianPriceUah, "UAH")
                        : "—"}
                    </span>
                  </div>
                </div>
              ))}
            </TabsContent>

            <TabsContent value="rooms" className="space-y-2">
              {(data?.byRooms ?? []).map((row) => (
                <div
                  key={row.key}
                  className={cn(
                    "flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 text-sm transition-colors hover:bg-muted/35",
                    row.count === 0 && "opacity-55"
                  )}
                >
                  <span className="font-medium">{row.label}</span>
                  <div className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
                    <span>{row.count} кв.</span>
                    <span className="font-semibold text-foreground">
                      {row.medianPriceUah
                        ? formatMoney(row.medianPriceUah, "UAH")
                        : "—"}
                    </span>
                  </div>
                </div>
              ))}
            </TabsContent>

            <TabsContent value="score" className="space-y-2">
              {(data?.byScore ?? []).map((row) => {
                const meta = getScoreMeta(row.score);
                return (
                  <div
                    key={row.score}
                    className={cn(
                      "flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 text-sm transition-colors hover:bg-muted/35",
                      row.count === 0 && "opacity-55"
                    )}
                  >
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                        meta.badgeClass
                      )}
                    >
                      {meta.label}
                    </span>
                    <div className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
                      <span>{row.count} кв.</span>
                      <span className="font-semibold text-foreground">
                        {row.medianPriceUah
                          ? formatMoney(row.medianPriceUah, "UAH")
                          : "—"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </TabsContent>

            <TabsContent value="remont" className="space-y-2">
              {(data?.byRemont ?? []).map((row) => (
                <div
                  key={row.remont}
                  className={cn(
                    "flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 text-sm transition-colors hover:bg-muted/35",
                    row.count === 0 && "opacity-55"
                  )}
                >
                  <span className="font-medium">
                    {REMONT_LABELS[row.remont]}
                  </span>
                  <div className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
                    <span>{row.count} кв.</span>
                    <span className="font-semibold text-foreground">
                      {row.medianPriceUah
                        ? formatMoney(row.medianPriceUah, "UAH")
                        : "—"}
                    </span>
                  </div>
                </div>
              ))}
            </TabsContent>
          </Tabs>
        </section>
      </div>

      {/* Top Streets */}
      <section className="overflow-hidden rounded-xl border border-border/70 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
          <h2 className="text-sm font-semibold">Топ вулиць у вибірці</h2>
          <span className="text-xs text-muted-foreground">
            Натисніть на рядок, щоб відфільтрувати за вулицею
          </span>
        </div>

        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="h-9 animate-pulse rounded bg-muted/40"
              />
            ))}
          </div>
        ) : (data?.topStreets ?? []).length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            Немає прив&apos;язаних вулиць у цій вибірці.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Вулиця</TableHead>
                  <TableHead className="text-right">Кількість</TableHead>
                  <TableHead className="text-right">Медіана</TableHead>
                  <TableHead className="text-right">За м²</TableHead>
                  <TableHead className="text-right">AI бал</TableHead>
                  <TableHead className="w-8 pr-4" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.topStreets ?? []).map((st) => {
                  const href = `/?streets=${encodeURIComponent(st.shortName)}`;
                  return (
                    <TableRow
                      key={st.shortName}
                      onClick={() => router.push(href)}
                      className="group cursor-pointer transition-colors hover:bg-muted/40"
                    >
                      <TableCell className="pl-4 font-medium">
                        <Link
                          href={href}
                          onClick={(e) => e.stopPropagation()}
                          className="group-hover:underline"
                        >
                          вул. {st.shortName}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {st.count}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {st.medianPriceUah
                          ? formatMoney(st.medianPriceUah, "UAH")
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {st.medianPerSqm
                          ? `${formatMoney(st.medianPerSqm, "UAH")}/м²`
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {st.avgScore}/5
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        <ChevronRight className="ml-auto h-3.5 w-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {/* History Timeline */}
      <section className="overflow-hidden rounded-xl border border-border/70 bg-card">
        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="h-4 w-4 text-muted-foreground" />
            Історія надходжень
          </h2>
          <span className="text-xs tabular-nums text-muted-foreground">
            Останні {data?.history.length ?? 0}
          </span>
        </div>

        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-10 animate-pulse rounded bg-muted/40"
              />
            ))}
          </div>
        ) : (data?.history ?? []).length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-muted-foreground">
            Немає надходжень у поточній вибірці.
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {(data?.history ?? []).map((item) => {
              const scoreMeta = getScoreMeta(item.score);
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted/35"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="w-24 shrink-0 text-xs tabular-nums text-muted-foreground">
                      {formatPublishedDate(item.publishedAt)}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                      <SourceLogo
                        source={item.source}
                        sourceLabel={item.sourceLabel}
                        className="h-3.5 w-3.5"
                      />
                      <span className="hidden sm:inline">
                        {getSourceLabel(item)}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                        scoreMeta.badgeClass
                      )}
                    >
                      {scoreMeta.label}
                    </span>
                    <Link
                      href={`/flats/${encodeURIComponent(item.id)}`}
                      className="truncate font-medium hover:underline"
                    >
                      {item.street ? `вул. ${item.street} · ` : ""}
                      {item.title}
                    </Link>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 text-xs tabular-nums">
                    <span className="text-muted-foreground">
                      {STATUS_LABELS[item.status]}
                    </span>
                    <span className="font-semibold text-foreground">
                      {formatMoney(item.priceUah, "UAH")}
                    </span>
                    {item.area != null && (
                      <span className="text-muted-foreground">
                        {item.area} м²
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default function AnalysisPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1400px] px-4 py-6 text-sm text-muted-foreground">
          Завантаження аналітики...
        </div>
      }
    >
      <AnalysisContent />
    </Suspense>
  );
}
