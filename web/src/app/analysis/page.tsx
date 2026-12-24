"use client";

import * as React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  MapPin,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useFlatFilters } from "@/hooks/use-flat-filters";
import { cn } from "@/lib/utils";
import type { FlatSource, FlatStatus, Remont } from "@/types/flat";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SourceBadge, SourceLogo } from "@/components/flats/source-badge";
import {
  REMONT_LABELS,
  STATUS_LABELS,
  formatMoney,
  formatPublishedDate,
  getScoreMeta,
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

function AnalysisContent() {
  const { filters, resetFilters, activeFilterCount, toQueryString } =
    useFlatFilters();
  const [scope, setScope] = React.useState<"selection" | "overall">("selection");
  const [hoveredDay, setHoveredDay] = React.useState<DailyTrend | null>(null);

  const queryString = toQueryString();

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

  const maxBucketCount = React.useMemo(() => {
    if (!data?.priceBuckets.length) return 1;
    return Math.max(
      1,
      ...data.priceBuckets.map((b) => Math.max(b.overallCount, b.selectionCount))
    );
  }, [data]);

  const maxTrendCount = React.useMemo(
    () => Math.max(1, ...activeTrends.map((t) => t.count)),
    [activeTrends]
  );

  const maxTrendPrice = React.useMemo(
    () =>
      Math.max(
        1,
        ...activeTrends.map((t) => t.medianPriceUah ?? 0)
      ),
    [activeTrends]
  );

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-4 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <BarChart3 className="h-5 w-5" />
            Аналітика та історія ринку
          </h1>
          <p className="text-xs text-muted-foreground">
            {data?.hasSelectionFilter
              ? `Порівняння поточної вибірки (${data.selection.count}) із загальною базою (${data.overall.count})`
              : `Огляд усіх зібраних оголошень (${data?.overall.count ?? "…"})`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border bg-background p-0.5">
            <Button
              type="button"
              size="xs"
              variant={scope === "selection" ? "default" : "ghost"}
              onClick={() => setScope("selection")}
            >
              Вибірка ({data?.selection.count ?? 0})
            </Button>
            <Button
              type="button"
              size="xs"
              variant={scope === "overall" ? "default" : "ghost"}
              onClick={() => setScope("overall")}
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
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Скинути фільтри ({activeFilterCount})
            </Button>
          )}

          <Link
            href={queryString ? `/?${queryString}` : "/"}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <MapPin className="h-3.5 w-3.5" />
            На карту
          </Link>
        </div>
      </div>

      {/* Active selection notice */}
      {data?.hasSelectionFilter && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
          <span className="font-medium">Активні фільтри:</span>
          {filters.streets?.length ? (
            <Badge variant="secondary">
              Вулиці: {filters.streets.join(", ")}
            </Badge>
          ) : null}
          {filters.rooms?.length ? (
            <Badge variant="secondary">
              Кімнати: {filters.rooms.join(", ")}
            </Badge>
          ) : null}
          {filters.maxPrice ? (
            <Badge variant="secondary">До {filters.maxPrice}</Badge>
          ) : null}
          {filters.minScore ? (
            <Badge variant="secondary">AI {filters.minScore}+</Badge>
          ) : null}
          {filters.q ? (
            <Badge variant="secondary">«{filters.q}»</Badge>
          ) : null}
        </div>
      )}

      {isError && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          Не вдалося завантажити аналітику.
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Квартир у вибірці
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {isLoading ? "—" : (activeStats?.count ?? 0)}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Всього в базі: {data?.overall.count ?? 0}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Медіанна ціна
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold">
                {activeStats?.medianPriceUah
                  ? formatMoney(activeStats.medianPriceUah, "UAH")
                  : "—"}
              </span>
              {priceDeltaPct !== null && priceDeltaPct !== 0 && scope === "selection" && (
                <span
                  className={cn(
                    "inline-flex items-center text-[11px] font-medium",
                    priceDeltaPct < 0 ? "text-emerald-600" : "text-rose-600"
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
            <p className="text-[11px] text-muted-foreground">
              {activeStats?.medianPriceUsd
                ? `~${formatMoney(activeStats.medianPriceUsd, "USD")} · ринок ${
                    data?.overall.medianPriceUah
                      ? formatMoney(data.overall.medianPriceUah, "UAH")
                      : "—"
                  }`
                : "Недостатньо даних"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Медіана за м²
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {activeStats?.medianPricePerSqm
                ? `${formatMoney(activeStats.medianPricePerSqm, "UAH")}/м²`
                : "—"}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Ринок:{" "}
              {data?.overall.medianPricePerSqm
                ? `${formatMoney(data.overall.medianPricePerSqm, "UAH")}/м²`
                : "—"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Середній AI рейтинг
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-1.5 text-2xl font-bold">
              <Sparkles className="h-4 w-4 text-amber-500" />
              {activeStats?.avgScore != null ? `${activeStats.avgScore}/5` : "—"}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Підозрілих: {activeStats?.scamCount ?? 0}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Власники · У зоні
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {activeStats ? `${activeStats.ownerPct}%` : "—"}
            </div>
            <p className="text-[11px] text-muted-foreground">
              У межах зони: {activeStats ? `${activeStats.inZonePct}%` : "—"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Trends by Date */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
          <div>
            <CardTitle className="text-sm font-semibold">
              Динаміка надходжень та медіанної ціни по днях
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Наведіть на стовпчик, щоб побачити дату, кількість та медіанну ціну
            </p>
          </div>
          {hoveredDay && (
            <div className="flex items-center gap-3 rounded-md border bg-muted/50 px-3 py-1 text-xs">
              <span className="font-semibold">{formatDayShort(hoveredDay.date)}</span>
              <span>{hoveredDay.count} кв.</span>
              <span>
                {hoveredDay.medianPriceUah
                  ? formatMoney(hoveredDay.medianPriceUah, "UAH")
                  : "—"}
              </span>
              {hoveredDay.avgScore != null && (
                <span>AI {hoveredDay.avgScore}/5</span>
              )}
            </div>
          )}
        </CardHeader>
        <CardContent>
          {activeTrends.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              Немає даних для тренду.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex h-40 items-end gap-2 border-b pb-2">
                {activeTrends.map((day) => {
                  const countHeight = Math.max(
                    12,
                    Math.round((day.count / maxTrendCount) * 100)
                  );
                  const pricePct = day.medianPriceUah
                    ? Math.round((day.medianPriceUah / maxTrendPrice) * 100)
                    : 0;
                  return (
                    <div
                      key={day.date}
                      onMouseEnter={() => setHoveredDay(day)}
                      onMouseLeave={() => setHoveredDay(null)}
                      className="group flex flex-1 cursor-pointer flex-col items-center justify-end gap-1 h-full"
                    >
                      <span className="text-[10px] font-medium text-muted-foreground">
                        {day.count}
                      </span>
                      <div className="relative flex w-full max-w-12 items-end justify-center gap-1 h-28">
                        <div
                          style={{ height: `${countHeight}%` }}
                          className="w-1/2 rounded-t bg-zinc-900 transition-opacity group-hover:opacity-80 dark:bg-zinc-100"
                          title={`Кількість: ${day.count}`}
                        />
                        {pricePct > 0 && (
                          <div
                            style={{ height: `${Math.max(12, pricePct)}%` }}
                            className="w-1/2 rounded-t bg-emerald-500/80 transition-opacity group-hover:opacity-100"
                            title={`Медіана: ${formatMoney(day.medianPriceUah!, "UAH")}`}
                          />
                        )}
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        {formatDayShort(day.date)}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-zinc-900 dark:bg-zinc-100" />
                  Кількість оголошень
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500/80" />
                  Медіанна ціна
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Price Distribution + Breakdowns */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Price Histogram: Overall vs Selection */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              Розподіл цін (вибірка vs увесь ринок)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(data?.priceBuckets ?? []).map((b) => {
              const overallPct = Math.round(
                (b.overallCount / maxBucketCount) * 100
              );
              const selPct = Math.round(
                (b.selectionCount / maxBucketCount) * 100
              );
              return (
                <div key={b.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{b.label}</span>
                    <span className="text-muted-foreground">
                      Вибірка: <b>{b.selectionCount}</b> · Ринок: {b.overallCount}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        style={{ width: `${selPct}%` }}
                        className="h-full rounded-full bg-primary transition-all"
                      />
                    </div>
                    {data?.hasSelectionFilter && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
                        <div
                          style={{ width: `${overallPct}%` }}
                          className="h-full rounded-full bg-zinc-400/70 transition-all"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Breakdowns Tabs */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              Зрізи по вибірці
            </CardTitle>
          </CardHeader>
          <CardContent>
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
                    className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <SourceLogo source={row.source} />
                      <span className="font-medium uppercase">{row.source}</span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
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
                    className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
                  >
                    <span className="font-medium">{row.label}</span>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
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
                      className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
                    >
                      <Badge className={meta.badgeClass}>{meta.label}</Badge>
                      <div className="flex items-center gap-3 text-xs text-muted-foreground">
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
                    className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
                  >
                    <span className="font-medium">
                      {REMONT_LABELS[row.remont]}
                    </span>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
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
          </CardContent>
        </Card>
      </div>

      {/* Top Streets */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">
            Топ вулиць у вибірці
          </CardTitle>
        </CardHeader>
        <CardContent>
          {(data?.topStreets ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Немає прив&apos;язаних вулиць у цій вибірці.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Вулиця</TableHead>
                  <TableHead className="text-right">Кількість</TableHead>
                  <TableHead className="text-right">Медіана</TableHead>
                  <TableHead className="text-right">За м²</TableHead>
                  <TableHead className="text-right">AI бал</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.topStreets ?? []).map((st) => (
                  <TableRow key={st.shortName}>
                    <TableCell>
                      <Link
                        href={`/?streets=${encodeURIComponent(st.shortName)}`}
                        className="font-medium hover:underline"
                      >
                        вул. {st.shortName}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right">{st.count}</TableCell>
                    <TableCell className="text-right">
                      {st.medianPriceUah
                        ? formatMoney(st.medianPriceUah, "UAH")
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {st.medianPerSqm
                        ? `${formatMoney(st.medianPerSqm, "UAH")}/м²`
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">{st.avgScore}/5</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* History Timeline */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="h-4 w-4" />
            Історія надходжень (останні {data?.history.length ?? 0})
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="divide-y">
            {(data?.history ?? []).map((item) => {
              const scoreMeta = getScoreMeta(item.score);
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="w-24 shrink-0 text-xs text-muted-foreground">
                      {formatPublishedDate(item.publishedAt)}
                    </span>
                    <SourceBadge
                      source={item.source}
                      sourceLabel={item.sourceLabel}
                    />
                    <Badge className={cn("text-[11px]", scoreMeta.badgeClass)}>
                      {scoreMeta.label}
                    </Badge>
                    <Link
                      href={`/flats/${item.id}`}
                      className="truncate font-medium hover:underline"
                    >
                      {item.street ? `вул. ${item.street} · ` : ""}
                      {item.title}
                    </Link>
                  </div>

                  <div className="flex items-center gap-3 text-xs">
                    <Badge variant="outline">
                      {STATUS_LABELS[item.status]}
                    </Badge>
                    <span className="font-semibold">
                      {formatMoney(item.priceUah, "UAH")}
                    </span>
                    {item.area && (
                      <span className="text-muted-foreground">
                        {item.area} м²
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AnalysisPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1400px] p-4 text-sm text-muted-foreground">
          Завантаження аналітики...
        </div>
      }
    >
      <AnalysisContent />
    </Suspense>
  );
}
