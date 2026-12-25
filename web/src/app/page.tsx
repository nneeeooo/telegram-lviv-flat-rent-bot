"use client";

import * as React from "react";
import { Suspense } from "react";
import dynamic from "next/dynamic";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  AlertCircle,
  Compass,
  List,
  Map as MapIcon,
  RefreshCw,
  RotateCcw,
  SearchX,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { FlatListing, FlatStatus, StreetStat, StreetTier } from "@/types/flat";
import { useFlatFilters } from "@/hooks/use-flat-filters";
import { FilterBar, type ExploreViewMode } from "@/components/filters/filter-bar";
import { FlatCard } from "@/components/flats/flat-card";
import { FlatDetailSheet } from "@/components/flats/flat-detail-sheet";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const LvivMap = dynamic(() => import("@/components/map/lviv-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center rounded-xl border bg-muted/40 text-sm text-muted-foreground">
      Завантаження карти...
    </div>
  ),
});

type FlatsResponse = FlatListing[] | { items: FlatListing[]; total?: number };
type MobileTab = "list" | "map";

function ExploreContent() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { filters, setFilters, resetFilters, activeFilterCount, toQueryString } =
    useFlatFilters();

  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [mobileTab, setMobileTab] = React.useState<MobileTab>("list");
  const [viewMode, setViewMode] = React.useState<ExploreViewMode>("split");
  const [feedbackError, setFeedbackError] = React.useState<string | null>(null);
  const feedbackTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("flats-explore-view");
      if (saved === "split" || saved === "list" || saved === "map") {
        queueMicrotask(() => setViewMode(saved));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleViewModeChange = React.useCallback((next: ExploreViewMode) => {
    setViewMode(next);
    try {
      localStorage.setItem("flats-explore-view", next);
    } catch {
      // ignore storage errors
    }
  }, []);

  React.useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const showFeedbackError = React.useCallback((message: string) => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }
    setFeedbackError(message);
    feedbackTimerRef.current = setTimeout(() => {
      setFeedbackError(null);
      feedbackTimerRef.current = null;
    }, 4500);
  }, []);

  const dismissFeedbackError = React.useCallback(() => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedbackError(null);
  }, []);

  const queryString = toQueryString();

  const {
    data,
    isLoading,
    isFetching,
    isPlaceholderData,
    isError,
    error,
    refetch,
  } = useQuery<FlatsResponse>({
    queryKey: ["flats", queryString],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const url = queryString ? `/api/flats?${queryString}` : "/api/flats";
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Помилка завантаження (${res.status})`);
      }
      return res.json();
    },
    refetchInterval: (query) => {
      const d = query.state.data;
      const items = d ? (Array.isArray(d) ? d : (d.items ?? [])) : [];
      return items.some(
        (f) =>
          f.recheckRequested ||
          f.recheckStatus === "pending" ||
          f.recheckStatus === "processing"
      )
        ? 10_000
        : false;
    },
  });

  const listings: FlatListing[] = React.useMemo(() => {
    if (!data) return [];
    return Array.isArray(data) ? data : (data.items ?? []);
  }, [data]);

  const totalCount = Array.isArray(data)
    ? listings.length
    : (data?.total ?? listings.length);

  const mappedCount = React.useMemo(
    () =>
      listings.filter(
        (item) =>
          item.lat != null &&
          item.lon != null &&
          Number.isFinite(item.lat) &&
          Number.isFinite(item.lon)
      ).length,
    [listings]
  );

  const selectedIndex = React.useMemo(
    () => (selectedId ? listings.findIndex((f) => f.id === selectedId) : -1),
    [listings, selectedId]
  );

  const selectedFlat = selectedIndex >= 0 ? listings[selectedIndex] : null;

  const selectionMedianPricePerSqm = React.useMemo(() => {
    const values = listings
      .filter((f) => f.area != null && f.area > 0 && f.priceUah > 0)
      .map((f) => Math.round(f.priceUah / f.area!))
      .sort((a, b) => a - b);
    if (values.length < 4) return null;
    const mid = Math.floor(values.length / 2);
    return values.length % 2 === 1
      ? values[mid]
      : Math.round((values[mid - 1] + values[mid]) / 2);
  }, [listings]);

  const scrollCardIntoView = React.useCallback((id: string) => {
    if (typeof document === "undefined") return;
    const escaped = id.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const candidates = document.querySelectorAll<HTMLElement>(
      `[data-flat-id="${escaped}"]`
    );
    for (const el of candidates) {
      if (el.offsetParent !== null) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        break;
      }
    }
  }, []);

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      patch,
    }: {
      id: string;
      patch: { status?: FlatStatus; userNote?: string };
    }) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        throw new Error(`Не вдалося оновити (${res.status})`);
      }
      return res.json();
    },
    onSuccess: (_data, variables) => {
      dismissFeedbackError();
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["flat", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    },
    onError: (err) => {
      showFeedbackError(
        err instanceof Error ? err.message : "Не вдалося оновити статус"
      );
    },
  });

  const recheckMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}/recheck`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(`Не вдалося поставити в чергу AI (${res.status})`);
      }
      return res.json();
    },
    onSuccess: (_data, id) => {
      dismissFeedbackError();
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["flat", id] });
      queryClient.invalidateQueries({ queryKey: ["ai-queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    },
    onError: (err) => {
      showFeedbackError(
        err instanceof Error
          ? err.message
          : "Не вдалося поставити оголошення в чергу AI"
      );
    },
  });

  const markViewedIfNew = React.useCallback(
    (flat: FlatListing | undefined) => {
      if (!flat || flat.status !== "new") return;
      updateMutation.mutate({ id: flat.id, patch: { status: "viewed" } });
    },
    [updateMutation]
  );

  const handleSelectFlat = React.useCallback(
    (flat: FlatListing) => {
      setSelectedId(flat.id);
      setSheetOpen(true);
      markViewedIfNew(flat);
    },
    [markViewedIfNew]
  );

  const handleSelectFromMap = React.useCallback(
    (flat: FlatListing) => {
      setSelectedId(flat.id);
      setSheetOpen(true);
      scrollCardIntoView(flat.id);
      markViewedIfNew(flat);
    },
    [scrollCardIntoView, markViewedIfNew]
  );

  const handleStatusChange = React.useCallback(
    (id: string, nextStatus: FlatStatus) => {
      const target = listings.find((f) => f.id === id);
      const prevStatus = target?.status ?? "viewed";
      const label = target?.street || target?.title || "Квартиру";
      updateMutation.mutate(
        { id, patch: { status: nextStatus } },
        {
          onSuccess: () => {
            if (nextStatus === "hidden") {
              toast({
                title: "Квартиру приховано",
                description: label,
                action: {
                  label: "Скасувати",
                  onClick: () =>
                    updateMutation.mutate({
                      id,
                      patch: { status: prevStatus },
                    }),
                },
              });
            } else if (nextStatus === "saved") {
              toast({
                tone: "success",
                title: "Збережено у вибране",
                description: label,
                href: { label: "Збережені", to: "/saved" },
              });
            }
          },
        }
      );
    },
    [listings, toast, updateMutation]
  );

  const handleUpdateFlat = React.useCallback(
    async (id: string, patch: { status?: FlatStatus; userNote?: string }) => {
      const target = listings.find((f) => f.id === id);
      const prevStatus = target?.status ?? "viewed";
      await updateMutation.mutateAsync({ id, patch });
      if (patch.status === "hidden") {
        toast({
          title: "Квартиру приховано",
          action: {
            label: "Скасувати",
            onClick: () =>
              updateMutation.mutate({ id, patch: { status: prevStatus } }),
          },
        });
      }
    },
    [listings, toast, updateMutation]
  );

  const handleRecheck = React.useCallback(
    async (id: string) => {
      await recheckMutation.mutateAsync(id);
      toast({
        tone: "success",
        title: "Додано в чергу Gemini AI",
        href: { label: "Черга AI", to: "/queue?tab=ai" },
      });
    },
    [recheckMutation, toast]
  );

  const hasLocationFilters = Boolean(
    filters.districts?.length ||
      filters.streets?.length ||
      filters.onlyInZone ||
      filters.bounds
  );
  const hasPriceFilters =
    filters.minPrice != null || filters.maxPrice != null;

  const currency = filters.currency ?? "UAH";

  const listPanel = (
    <div className="space-y-4">
      {isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/35 bg-destructive/8 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {error instanceof Error
                ? error.message
                : "Не вдалося завантажити оголошення."}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isFetching}
            onClick={() => void refetch()}
            className="shrink-0 gap-1.5 border-destructive/30 bg-background/80 text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <RefreshCw className={cn("h-3 w-3", isFetching && "animate-spin")} />
            <span>Повторити</span>
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-2xl border border-border/60 bg-card"
            >
              <div className="aspect-[16/10] w-full animate-pulse bg-muted" />
              <div className="space-y-2.5 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-5 w-32 animate-pulse rounded-md bg-muted" />
                  <div className="h-3.5 w-16 animate-pulse rounded bg-muted" />
                </div>
                <div className="space-y-1.5">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                  <div className="h-3.5 w-5/6 animate-pulse rounded bg-muted/80" />
                </div>
                <div className="flex items-center justify-between border-t border-border/40 pt-2">
                  <div className="h-3 w-16 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-14 animate-pulse rounded bg-muted" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : isError && listings.length === 0 ? null : listings.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-border/80 bg-card/50 px-6 py-16 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <SearchX className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-foreground">
              {activeFilterCount > 0
                ? "За цими фільтрами квартир не знайдено"
                : "Оголошень поки немає"}
            </p>
            <p className="max-w-sm text-xs text-muted-foreground">
              {activeFilterCount > 0
                ? "Спробуйте розширити область пошуку або скинути частину обмежень."
                : "Оновіть список або поверніться трохи пізніше."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {activeFilterCount > 0 ? (
              <>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={resetFilters}
                  className="gap-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Скинути фільтри</span>
                </Button>
                {hasLocationFilters && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setFilters({
                        districts: [],
                        streets: [],
                        onlyInZone: false,
                        bounds: null,
                      })
                    }
                    className="gap-1.5"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    <span>Переглянути всі райони</span>
                  </Button>
                )}
                {hasPriceFilters && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setFilters({ minPrice: undefined, maxPrice: undefined })
                    }
                  >
                    Без ліміту ціни
                  </Button>
                )}
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isFetching}
                onClick={() => void refetch()}
                className="gap-1.5"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", isFetching && "animate-spin")}
                />
                <span>Оновити</span>
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "grid grid-cols-1 gap-4 transition-opacity duration-150 md:grid-cols-2",
            viewMode === "list" && "lg:grid-cols-3 xl:grid-cols-4",
            isPlaceholderData && "opacity-65"
          )}
        >
          {listings.map((flat) => (
            <FlatCard
              key={flat.id}
              flat={flat}
              currency={currency}
              selected={flat.id === selectedId || flat.id === hoveredId}
              medianPricePerSqm={selectionMedianPricePerSqm}
              onSelect={handleSelectFlat}
              onHover={setHoveredId}
              onStatusChange={handleStatusChange}
              onQuickRecheck={handleRecheck}
            />
          ))}
        </div>
      )}
    </div>
  );

  const { data: streetsData } = useQuery<{ streets: StreetStat[] }>({
    queryKey: ["streets"],
    queryFn: async () => {
      const res = await fetch("/api/streets");
      if (!res.ok) return { streets: [] };
      return res.json();
    },
    staleTime: 60_000,
  });

  const streetTiers = React.useMemo(() => {
    const map: Record<string, StreetTier> = {};
    for (const s of streetsData?.streets ?? []) {
      map[s.shortName] = s.tier;
    }
    return map;
  }, [streetsData]);

  const handleToggleStreet = React.useCallback(
    (shortName: string) => {
      const current = filters.streets ?? [];
      const next = current.includes(shortName)
        ? current.filter((s) => s !== shortName)
        : [...current, shortName];
      setFilters({ streets: next.length > 0 ? next : undefined });
    },
    [filters.streets, setFilters]
  );

  const handleBoundsChange = React.useCallback(
    (bounds: [number, number, number, number] | null) => {
      setFilters({ bounds });
    },
    [setFilters]
  );

  const mapNode = (className: string) => (
    <LvivMap
      listings={listings}
      currency={currency}
      hoveredId={hoveredId}
      selectedId={selectedId}
      onSelectFlat={handleSelectFromMap}
      onHoverFlat={setHoveredId}
      onBoundsChange={handleBoundsChange}
      activeBounds={filters.bounds ?? null}
      selectedStreets={filters.streets ?? []}
      onToggleStreet={handleToggleStreet}
      streetTiers={streetTiers}
      className={className}
    />
  );

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col">
      <div className="sticky top-13 z-30 border-b border-border/70 bg-background/90 px-4 py-2.5 backdrop-blur-md">
        <FilterBar
          filters={filters}
          setFilters={setFilters}
          resetFilters={resetFilters}
          activeFilterCount={activeFilterCount}
          totalCount={totalCount}
          isLoading={isLoading}
          analysisHref={queryString ? `/analysis?${queryString}` : "/analysis"}
          streets={streetsData?.streets}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
        />

        {feedbackError && (
          <div className="mt-2 flex justify-center sm:justify-start">
            <div
              role="alert"
              className="inline-flex max-w-full items-center gap-2 rounded-full border border-destructive/30 bg-destructive/10 px-3 py-1 text-xs font-medium text-destructive"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{feedbackError}</span>
              <button
                type="button"
                aria-label="Закрити повідомлення"
                onClick={dismissFeedbackError}
                className="shrink-0 cursor-pointer rounded-full p-0.5 transition-colors hover:bg-destructive/15"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Desktop layout: Split / List-only / Wide-map */}
      {viewMode === "list" ? (
        <div className="hidden p-4 lg:block">{listPanel}</div>
      ) : viewMode === "map" ? (
        <div className="hidden p-4 lg:block">
          <div className="h-[calc(100vh-9.75rem)] overflow-hidden rounded-2xl border border-border/70 shadow-xs">
            {mapNode("h-full w-full")}
          </div>
        </div>
      ) : (
        <div className="hidden gap-4 p-4 lg:grid lg:grid-cols-[1fr_46%]">
          <div>{listPanel}</div>
          <div className="sticky top-[8.75rem] h-[calc(100vh-9.75rem)] overflow-hidden rounded-2xl border border-border/70 shadow-xs">
            {mapNode("h-full w-full")}
          </div>
        </div>
      )}

      {/* Mobile Tabs (List / Map) */}
      <div className="p-4 pb-20 lg:hidden">
        <Tabs
          value={mobileTab}
          onValueChange={(val) => setMobileTab(val as MobileTab)}
        >
          <TabsList className="mb-3 grid h-10 w-full grid-cols-2 rounded-xl p-1">
            <TabsTrigger
              value="list"
              className="gap-1.5 rounded-lg text-xs font-medium"
            >
              <List className="h-3.5 w-3.5" />
              <span>Список</span>
              <span className="rounded-full bg-foreground/10 px-1.5 py-0.2 text-[11px] font-semibold tabular-nums">
                {totalCount}
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="map"
              className="gap-1.5 rounded-lg text-xs font-medium"
            >
              <MapIcon className="h-3.5 w-3.5" />
              <span>Карта</span>
              <span className="rounded-full bg-foreground/10 px-1.5 py-0.2 text-[11px] font-semibold tabular-nums">
                {mappedCount}
              </span>
            </TabsTrigger>
          </TabsList>
          <TabsContent value="list">{listPanel}</TabsContent>
          <TabsContent value="map">
            <div className="h-[calc(100vh-13rem)] overflow-hidden rounded-xl border border-border/70">
              {mapNode("h-full w-full")}
            </div>
          </TabsContent>
        </Tabs>

        {!sheetOpen && (
          <div className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center lg:hidden">
            <Button
              type="button"
              size="sm"
              onClick={() =>
                setMobileTab((prev) => (prev === "list" ? "map" : "list"))
              }
              className="pointer-events-auto h-9 gap-2 rounded-full px-4 text-xs font-semibold shadow-lg ring-1 ring-black/10 dark:ring-white/15"
            >
              {mobileTab === "list" ? (
                <>
                  <MapIcon className="h-3.5 w-3.5" />
                  <span>Карта</span>
                  <span className="rounded-full bg-primary-foreground/20 px-1.5 py-0.2 text-[11px] tabular-nums">
                    {mappedCount}
                  </span>
                </>
              ) : (
                <>
                  <List className="h-3.5 w-3.5" />
                  <span>Список</span>
                  <span className="rounded-full bg-primary-foreground/20 px-1.5 py-0.2 text-[11px] tabular-nums">
                    {totalCount}
                  </span>
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      <FlatDetailSheet
        flat={selectedFlat}
        open={sheetOpen && Boolean(selectedFlat)}
        onOpenChange={setSheetOpen}
        currency={currency}
        onUpdateFlat={handleUpdateFlat}
        onRecheck={handleRecheck}
        onPrevFlat={
          selectedIndex > 0
            ? () => {
                const prevFlat = listings[selectedIndex - 1];
                setSelectedId(prevFlat.id);
                scrollCardIntoView(prevFlat.id);
                markViewedIfNew(prevFlat);
              }
            : undefined
        }
        onNextFlat={
          selectedIndex >= 0 && selectedIndex < listings.length - 1
            ? () => {
                const nextFlat = listings[selectedIndex + 1];
                setSelectedId(nextFlat.id);
                scrollCardIntoView(nextFlat.id);
                markViewedIfNew(nextFlat);
              }
            : undefined
        }
        currentIndex={selectedIndex >= 0 ? selectedIndex : undefined}
        totalCount={listings.length}
        isUpdating={updateMutation.isPending}
        isRechecking={recheckMutation.isPending}
      />
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1600px] p-4 text-sm text-muted-foreground">
          Завантаження...
        </div>
      }
    >
      <ExploreContent />
    </Suspense>
  );
}
