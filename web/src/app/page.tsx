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
import { BarChart3, List, Map as MapIcon } from "lucide-react";
import Link from "next/link";
import type { FlatListing, FlatStatus, StreetStat, StreetTier } from "@/types/flat";
import { useFlatFilters } from "@/hooks/use-flat-filters";
import { FilterBar } from "@/components/filters/filter-bar";
import { FlatCard } from "@/components/flats/flat-card";
import { FlatDetailSheet } from "@/components/flats/flat-detail-sheet";
import { Button, buttonVariants } from "@/components/ui/button";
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

function ExploreContent() {
  const queryClient = useQueryClient();
  const { filters, setFilters, resetFilters, activeFilterCount, toQueryString } =
    useFlatFilters();

  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);

  const queryString = toQueryString();

  const { data, isLoading, isError, error } = useQuery<FlatsResponse>({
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
  });

  const listings: FlatListing[] = React.useMemo(() => {
    if (!data) return [];
    return Array.isArray(data) ? data : (data.items ?? []);
  }, [data]);

  const totalCount = Array.isArray(data)
    ? listings.length
    : (data?.total ?? listings.length);

  const selectedIndex = React.useMemo(
    () => (selectedId ? listings.findIndex((f) => f.id === selectedId) : -1),
    [listings, selectedId]
  );

  const selectedFlat = selectedIndex >= 0 ? listings[selectedIndex] : null;

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      patch,
    }: {
      id: string;
      patch: { status?: FlatStatus; userNote?: string };
    }) => {
      const res = await fetch(`/api/flats/${id}`, {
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
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["flat", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    },
  });

  const recheckMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/flats/${id}/recheck`, { method: "POST" });
      if (!res.ok) {
        throw new Error(`Не вдалося поставити в чергу (${res.status})`);
      }
      return res.json();
    },
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["flat", id] });
    },
  });

  const handleSelectFlat = React.useCallback((flat: FlatListing) => {
    setSelectedId(flat.id);
    setSheetOpen(true);
  }, []);

  const handleStatusChange = React.useCallback(
    (id: string, nextStatus: FlatStatus) => {
      updateMutation.mutate({ id, patch: { status: nextStatus } });
    },
    [updateMutation]
  );

  const handleUpdateFlat = React.useCallback(
    async (id: string, patch: { status?: FlatStatus; userNote?: string }) => {
      await updateMutation.mutateAsync({ id, patch });
    },
    [updateMutation]
  );

  const handleRecheck = React.useCallback(
    async (id: string) => {
      await recheckMutation.mutateAsync(id);
    },
    [recheckMutation]
  );

  const currency = filters.currency ?? "UAH";

  const listPanel = (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {isLoading ? "Завантаження..." : `Знайдено: ${totalCount}`}
        </span>
        <div className="flex items-center gap-2">
          <Link
            href={queryString ? `/analysis?${queryString}` : "/analysis"}
            className={buttonVariants({ variant: "outline", size: "xs" })}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Аналіз вибірки
          </Link>
          {activeFilterCount > 0 && (
            <Button type="button" variant="ghost" size="xs" onClick={resetFilters}>
              Скинути фільтри ({activeFilterCount})
            </Button>
          )}
        </div>
      </div>

      {isError && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error instanceof Error ? error.message : "Не вдалося завантажити оголошення."}
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-80 animate-pulse rounded-xl border bg-muted/50"
            />
          ))}
        </div>
      ) : listings.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <p className="text-sm font-medium">За цими фільтрами квартир не знайдено</p>
          {activeFilterCount > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
              Скинути фільтри
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {listings.map((flat) => (
            <FlatCard
              key={flat.id}
              flat={flat}
              currency={currency}
              selected={flat.id === selectedId || flat.id === hoveredId}
              onSelect={handleSelectFlat}
              onHover={setHoveredId}
              onStatusChange={handleStatusChange}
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
      hoveredId={hoveredId}
      selectedId={selectedId}
      onSelectFlat={handleSelectFlat}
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
    <div className="mx-auto flex max-w-[1600px] flex-col bg-muted/25">
      <div className="sticky top-12 z-30 border-b bg-background/95 px-4 py-2.5 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <FilterBar
          filters={filters}
          setFilters={setFilters}
          resetFilters={resetFilters}
          activeFilterCount={activeFilterCount}
          totalCount={totalCount}
          streets={streetsData?.streets}
        />
      </div>

      {/* Desktop split layout */}
      <div className="hidden gap-4 p-4 lg:grid lg:grid-cols-[1fr_46%]">
        <div>{listPanel}</div>
        <div className="sticky top-[6.75rem] h-[calc(100vh-7.75rem)] overflow-hidden rounded-xl border">
          {mapNode("h-full w-full")}
        </div>
      </div>

      {/* Mobile Tabs (List / Map) */}
      <div className="p-4 lg:hidden">
        <Tabs defaultValue="list">
          <TabsList className="mb-3 grid w-full grid-cols-2">
            <TabsTrigger value="list">
              <List className="h-4 w-4" />
              Список ({totalCount})
            </TabsTrigger>
            <TabsTrigger value="map">
              <MapIcon className="h-4 w-4" />
              Карта
            </TabsTrigger>
          </TabsList>
          <TabsContent value="list">{listPanel}</TabsContent>
          <TabsContent value="map">
            <div className="h-[calc(100vh-13rem)] overflow-hidden rounded-xl border">
              {mapNode("h-full w-full")}
            </div>
          </TabsContent>
        </Tabs>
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
            ? () => setSelectedId(listings[selectedIndex - 1].id)
            : undefined
        }
        onNextFlat={
          selectedIndex >= 0 && selectedIndex < listings.length - 1
            ? () => setSelectedId(listings[selectedIndex + 1].id)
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
