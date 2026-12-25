"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Paintbrush, Plus, RotateCcw, Search, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ALL_STREETS, STREETS_DATA } from "@/lib/streets";
import { cn } from "@/lib/utils";
import type { FlatListing, StreetStat, StreetTier } from "@/types/flat";

const LvivMap = dynamic(() => import("@/components/map/lviv-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[380px] items-center justify-center rounded-xl border bg-muted/30 text-sm text-muted-foreground">
      Завантаження карти...
    </div>
  ),
});

interface StreetsApiResponse {
  hull: [number, number][];
  streets: StreetStat[];
}

interface FlatsApiResponse {
  listings?: FlatListing[];
  items?: FlatListing[];
}

const NEXT_TIER: Record<StreetTier, StreetTier> = {
  listed: "adjacent",
  adjacent: "excluded",
  excluded: "listed",
};

const TIER_BUTTONS: { value: StreetTier; label: string; activeClass: string }[] = [
  {
    value: "listed",
    label: "Список",
    activeClass: "bg-emerald-600 text-white hover:bg-emerald-700",
  },
  {
    value: "adjacent",
    label: "Прилегла",
    activeClass: "bg-amber-600 text-white hover:bg-amber-700",
  },
  {
    value: "excluded",
    label: "Вимкнено",
    activeClass: "bg-zinc-600 text-white hover:bg-zinc-700",
  },
];

type BrushMode = "cycle" | StreetTier;

const BRUSH_MODES: { value: BrushMode; label: string; activeClass?: string }[] = [
  { value: "cycle", label: "Цикл" },
  {
    value: "listed",
    label: "У список",
    activeClass: "bg-emerald-600 text-white hover:bg-emerald-700",
  },
  {
    value: "adjacent",
    label: "Прилегла",
    activeClass: "bg-amber-600 text-white hover:bg-amber-700",
  },
  {
    value: "excluded",
    label: "Вимкнути",
    activeClass: "bg-zinc-600 text-white hover:bg-zinc-700",
  },
];

export default function StreetsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<"all" | StreetTier>("all");
  const [brushMode, setBrushMode] = useState<BrushMode>("cycle");
  const [hoveredRowStreet, setHoveredRowStreet] = useState<string | null>(null);
  const [lastChange, setLastChange] = useState<{
    shortName: string;
    fullName?: string;
    prevTier: StreetTier;
    nextTier: StreetTier;
  } | null>(null);
  const [newStreetName, setNewStreetName] = useState("");
  const [newStreetTier, setNewStreetTier] = useState<"listed" | "adjacent">("listed");

  const { data: streetsRes, isLoading: streetsLoading } =
    useQuery<StreetsApiResponse>({
      queryKey: ["streets"],
      queryFn: async () => {
        const res = await fetch("/api/streets");
        if (!res.ok) throw new Error(`Failed to fetch streets (${res.status})`);
        return res.json();
      },
    });

  const { data: flatsRes } = useQuery<FlatsApiResponse | FlatListing[]>({
    queryKey: ["flats", "streets-map"],
    queryFn: async () => {
      const res = await fetch("/api/flats");
      if (!res.ok) throw new Error(`Failed to fetch flats (${res.status})`);
      return res.json();
    },
  });

  const updateTierMutation = useMutation({
    mutationFn: async ({
      shortName,
      fullName,
      tier,
    }: {
      shortName: string;
      fullName?: string;
      tier: StreetTier;
    }) => {
      const res = await fetch("/api/streets", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shortName, fullName, tier }),
      });
      if (!res.ok) throw new Error("Failed to update street tier");
      return res.json();
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(["streets"], {
        hull: updated.hull,
        streets: updated.streets,
      });
    },
  });

  const addStreetMutation = useMutation({
    mutationFn: async ({
      name,
      tier,
    }: {
      name: string;
      tier: "listed" | "adjacent";
    }) => {
      const res = await fetch("/api/streets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, tier }),
      });
      if (!res.ok) throw new Error("Failed to add street");
      return res.json();
    },
    onSuccess: (updated) => {
      setNewStreetName("");
      queryClient.setQueryData(["streets"], {
        hull: updated.hull,
        streets: updated.streets,
      });
    },
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/streets", { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to reset streets");
      return res.json();
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(["streets"], {
        hull: updated.hull,
        streets: updated.streets,
      });
    },
  });

  const listings = useMemo(() => {
    if (!flatsRes) return [];
    if (Array.isArray(flatsRes)) return flatsRes;
    return flatsRes.listings ?? flatsRes.items ?? [];
  }, [flatsRes]);

  const streets = useMemo<StreetStat[]>(() => {
    if (streetsRes?.streets?.length) return streetsRes.streets;
    return ALL_STREETS.map((s) => ({
      name: s.name,
      shortName: s.shortName,
      tier: s.tier,
      count: 0,
      medianPriceUah: null,
      avgScore: null,
    }));
  }, [streetsRes]);

  const streetTiers = useMemo(() => {
    const map: Record<string, StreetTier> = {};
    for (const s of streets) {
      map[s.shortName] = s.tier;
    }
    return map;
  }, [streets]);

  const counts = useMemo(
    () => ({
      listed: streets.filter((s) => s.tier === "listed").length,
      adjacent: streets.filter((s) => s.tier === "adjacent").length,
      excluded: streets.filter((s) => s.tier === "excluded").length,
    }),
    [streets]
  );

  const filteredStreets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return streets.filter((s) => {
      if (tierFilter !== "all" && s.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.shortName.toLowerCase().includes(q)
      );
    });
  }, [streets, search, tierFilter]);

  const handleSetTier = (
    shortName: string,
    nextTier: StreetTier,
    fullName?: string,
    recordUndo = true
  ) => {
    const prevTier = streetTiers[shortName] ?? "adjacent";
    if (prevTier === nextTier) return;
    if (recordUndo) {
      setLastChange({ shortName, fullName, prevTier, nextTier });
    }
    updateTierMutation.mutate({ shortName, fullName, tier: nextTier });
  };

  const handleToggleStreetOnMap = (shortName: string) => {
    const current = streetTiers[shortName] ?? "adjacent";
    const full = streets.find((s) => s.shortName === shortName)?.name;
    const next = brushMode === "cycle" ? NEXT_TIER[current] : brushMode;
    handleSetTier(shortName, next, full);
  };

  const handleExportJson = () => {
    const exported = {
      source: STREETS_DATA.source,
      district: STREETS_DATA.district,
      listed: streets
        .filter((s) => s.tier === "listed")
        .map((s) => s.name)
        .sort((a, b) => a.localeCompare(b, "uk")),
      adjacent: streets
        .filter((s) => s.tier === "adjacent")
        .map((s) => s.name)
        .sort((a, b) => a.localeCompare(b, "uk")),
      hull: streetsRes?.hull ?? STREETS_DATA.hull,
    };
    const blob = new Blob([JSON.stringify(exported, null, 1)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "streets.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Зона та редактор вулиць
          </h1>
          <p className="text-sm text-muted-foreground">
            {counts.listed} у списку · {counts.adjacent} прилеглих ·{" "}
            {counts.excluded} вимкнено. Клік по вулиці на карті змінює її статус.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportJson}
          >
            <Download className="h-3.5 w-3.5" />
            Експорт streets.json
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={resetMutation.isPending}
            onClick={() => resetMutation.mutate()}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Скинути до дефолту
          </Button>
        </div>
      </div>

      {/* Map Brush Mode & Undo Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Paintbrush className="h-3.5 w-3.5" />
            Клік по вулиці:
          </span>
          <div className="inline-flex rounded-md border p-0.5">
            {BRUSH_MODES.map((m) => {
              const active = brushMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setBrushMode(m.value)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? (m.activeClass ?? "bg-primary text-primary-foreground")
                      : "text-muted-foreground hover:bg-muted"
                  )}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {lastChange && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground">
              <b>{lastChange.shortName}</b> →{" "}
              {TIER_BUTTONS.find((b) => b.value === lastChange.nextTier)?.label}
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                handleSetTier(
                  lastChange.shortName,
                  lastChange.prevTier,
                  lastChange.fullName,
                  false
                );
                setLastChange(null);
              }}
            >
              <Undo2 className="h-3 w-3" />
              Скасувати
            </Button>
          </div>
        )}
      </div>

      <Card className="overflow-hidden p-0">
        <LvivMap
          listings={listings}
          streetTiers={streetTiers}
          highlightedStreet={hoveredRowStreet}
          onToggleStreet={handleToggleStreetOnMap}
          className="h-[420px] w-full"
          initialCenter={[24.013, 49.825]}
          initialZoom={13.5}
        />
      </Card>

      {/* Add custom street */}
      <Card className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = newStreetName.trim();
            if (trimmed.length < 2) return;
            addStreetMutation.mutate({ name: trimmed, tier: newStreetTier });
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <Input
            value={newStreetName}
            onChange={(e) => setNewStreetName(e.target.value)}
            placeholder="Додати нову вулицю (напр. вулиця Кульпарківська)..."
            className="min-w-[240px] flex-1"
          />
          <div className="inline-flex rounded-md border p-0.5">
            {(["listed", "adjacent"] as const).map((tier) => (
              <Button
                key={tier}
                type="button"
                size="xs"
                variant={newStreetTier === tier ? "default" : "ghost"}
                onClick={() => setNewStreetTier(tier)}
              >
                {tier === "listed" ? "Список" : "Прилегла"}
              </Button>
            ))}
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={
              newStreetName.trim().length < 2 || addStreetMutation.isPending
            }
          >
            <Plus className="h-4 w-4" />
            Додати вулицю
          </Button>
        </form>
      </Card>

      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Пошук вулиці..."
              className="pl-8"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { value: "all", label: `Усі (${streets.length})` },
                { value: "listed", label: `Список (${counts.listed})` },
                { value: "adjacent", label: `Прилеглі (${counts.adjacent})` },
                { value: "excluded", label: `Вимкнені (${counts.excluded})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setTierFilter(tab.value)}
                className={buttonVariants({
                  variant: tierFilter === tab.value ? "default" : "outline",
                  size: "sm",
                })}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {streetsLoading ? (
          <div className="h-40 animate-pulse rounded-lg bg-muted/40" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Вулиця</TableHead>
                <TableHead>Статус в зоні</TableHead>
                <TableHead className="text-right">Квартир</TableHead>
                <TableHead className="text-right">Медіана ₴</TableHead>
                <TableHead className="text-right">AI бал</TableHead>
                <TableHead className="text-right">Оголошення</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredStreets.map((street) => (
                <TableRow
                  key={street.shortName}
                  onMouseEnter={() => setHoveredRowStreet(street.shortName)}
                  onMouseLeave={() => setHoveredRowStreet(null)}
                  className={cn(street.tier === "excluded" && "opacity-60")}
                >
                  <TableCell className="font-medium">
                    <Link
                      href={`/?streets=${encodeURIComponent(street.shortName)}`}
                      className="hover:underline"
                    >
                      {street.shortName}
                    </Link>
                    {street.isCustom && (
                      <Badge variant="outline" className="ml-2 text-[10px]">
                        власна
                      </Badge>
                    )}
                    {street.shortName !== street.name && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {street.name}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="inline-flex rounded-md border p-0.5">
                      {TIER_BUTTONS.map((btn) => {
                        const active = street.tier === btn.value;
                        return (
                          <button
                            key={btn.value}
                            type="button"
                            disabled={updateTierMutation.isPending}
                            onClick={() =>
                              handleSetTier(
                                street.shortName,
                                btn.value,
                                street.name
                              )
                            }
                            className={cn(
                              "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                              active
                                ? btn.activeClass
                                : "text-muted-foreground hover:bg-muted"
                            )}
                          >
                            {btn.label}
                          </button>
                        );
                      })}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">{street.count}</TableCell>
                  <TableCell className="text-right">
                    {street.medianPriceUah
                      ? `${street.medianPriceUah.toLocaleString("uk-UA")} ₴`
                      : "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    {street.avgScore != null ? street.avgScore.toFixed(1) : "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={`/?streets=${encodeURIComponent(street.shortName)}`}
                      className={buttonVariants({ variant: "ghost", size: "xs" })}
                    >
                      Показати →
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
