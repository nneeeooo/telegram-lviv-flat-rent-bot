"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Download,
  Loader2,
  Paintbrush,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Undo2,
  X,
} from "lucide-react";
import { formatMoney } from "@/components/flats/flat-utils";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ALL_STREETS, STREETS_DATA, shortStreetName } from "@/lib/streets";
import { cn } from "@/lib/utils";
import type { FlatListing, StreetStat, StreetTier } from "@/types/flat";

const LvivMap = dynamic(() => import("@/components/map/lviv-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[420px] items-center justify-center bg-muted/30 text-sm text-muted-foreground">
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

interface TierChangeEntry {
  shortName: string;
  fullName?: string;
  prevTier: StreetTier;
  nextTier: StreetTier;
}

interface InlineFeedback {
  type: "success" | "error";
  message: string;
}

type BrushMode = "cycle" | StreetTier;
type SortField = "name" | "count" | "medianPrice" | "avgScore";
type SortDir = "asc" | "desc";

const MAX_UNDO_HISTORY = 15;
const MAX_STREET_NAME_LENGTH = 120;

const NEXT_TIER: Record<StreetTier, StreetTier> = {
  listed: "adjacent",
  adjacent: "excluded",
  excluded: "listed",
};

const TIER_LABELS: Record<StreetTier, string> = {
  listed: "У списку",
  adjacent: "Прилегла",
  excluded: "Вимкнено",
};

const TIER_BUTTONS: {
  value: StreetTier;
  label: string;
  activeClass: string;
}[] = [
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

const BRUSH_MODES: {
  value: BrushMode;
  label: string;
  hint: string;
  dotClass?: string;
  activeClass?: string;
}[] = [
  {
    value: "cycle",
    label: "Цикл",
    hint: "Клік перемикає: Список → Прилегла → Вимкнено",
  },
  {
    value: "listed",
    label: "У список",
    hint: "Клік додає вулицю до основного списку",
    dotClass: "bg-emerald-600",
    activeClass: "bg-emerald-600 text-white hover:bg-emerald-700",
  },
  {
    value: "adjacent",
    label: "Прилегла",
    hint: "Клік позначає вулицю як прилеглу",
    dotClass: "bg-amber-500",
    activeClass: "bg-amber-600 text-white hover:bg-amber-700",
  },
  {
    value: "excluded",
    label: "Вимкнути",
    hint: "Клік вимикає вулицю із зони пошуку",
    dotClass: "bg-zinc-500",
    activeClass: "bg-zinc-600 text-white hover:bg-zinc-700",
  },
];

const SORT_OPTIONS: { value: SortField; label: string; defaultDir: SortDir }[] =
  [
    { value: "name", label: "За назвою", defaultDir: "asc" },
    { value: "count", label: "За кількістю квартир", defaultDir: "desc" },
    { value: "medianPrice", label: "За медіаною ціни", defaultDir: "desc" },
    { value: "avgScore", label: "За рейтингом", defaultDir: "desc" },
  ];

const SORT_LABELS: Record<SortField, string> = {
  name: "За назвою",
  count: "За кількістю квартир",
  medianPrice: "За медіаною ціни",
  avgScore: "За рейтингом",
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const payload = (await res.json()) as { error?: unknown };
    if (typeof payload.error === "string" && payload.error.trim().length > 0) {
      return payload.error.trim();
    }
  } catch {
    // Response is not JSON; fall back to generic message.
  }
  return fallback;
}

function scoreToneClass(score: number): string {
  if (score >= 4) {
    return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  }
  if (score >= 3) {
    return "bg-amber-500/12 text-amber-700 dark:text-amber-300";
  }
  return "bg-rose-500/12 text-rose-700 dark:text-rose-300";
}

export default function StreetsPage() {
  const queryClient = useQueryClient();
  const tierMutationSeqRef = useRef(0);

  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<"all" | StreetTier>("all");
  const [onlyWithListings, setOnlyWithListings] = useState(false);
  const [sortBy, setSortBy] = useState<SortField>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const [brushMode, setBrushMode] = useState<BrushMode>("cycle");
  const [hoveredRowStreet, setHoveredRowStreet] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<TierChangeEntry[]>([]);

  const [newStreetName, setNewStreetName] = useState("");
  const [newStreetTier, setNewStreetTier] = useState<"listed" | "adjacent">(
    "listed"
  );
  const [addFeedback, setAddFeedback] = useState<InlineFeedback | null>(null);
  const [pageFeedback, setPageFeedback] = useState<InlineFeedback | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const {
    data: streetsRes,
    isLoading: streetsLoading,
    isError: streetsError,
    refetch: refetchStreets,
  } = useQuery<StreetsApiResponse>({
    queryKey: ["streets"],
    queryFn: async () => {
      const res = await fetch("/api/streets");
      if (!res.ok) {
        throw new Error(
          await readErrorMessage(res, "Не вдалося завантажити список вулиць")
        );
      }
      return res.json();
    },
  });

  const { data: flatsRes } = useQuery<FlatsApiResponse | FlatListing[]>({
    queryKey: ["flats", "streets-map"],
    queryFn: async () => {
      const res = await fetch("/api/flats");
      if (!res.ok) {
        throw new Error("Не вдалося завантажити оголошення для карти");
      }
      return res.json();
    },
  });

  const updateTierMutation = useMutation({
    mutationKey: ["update-street-tier"],
    mutationFn: async ({
      shortName,
      fullName,
      tier,
    }: {
      shortName: string;
      fullName?: string;
      tier: StreetTier;
      seq: number;
    }) => {
      const res = await fetch("/api/streets", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shortName, fullName, tier }),
      });
      if (!res.ok) {
        throw new Error(
          await readErrorMessage(res, "Не вдалося оновити статус вулиці")
        );
      }
      return res.json() as Promise<{
        ok: boolean;
        hull: [number, number][];
        streets: StreetStat[];
      }>;
    },
    onMutate: ({ shortName, tier }) => {
      void queryClient.cancelQueries({ queryKey: ["streets"] });
      queryClient.setQueryData<StreetsApiResponse>(["streets"], (old) => {
        if (!old) return old;
        return {
          ...old,
          streets: old.streets.map((s) =>
            s.shortName === shortName ? { ...s, tier } : s
          ),
        };
      });
    },
    onSuccess: (updated, variables) => {
      if (variables.seq === tierMutationSeqRef.current) {
        queryClient.setQueryData(["streets"], {
          hull: updated.hull,
          streets: updated.streets,
        });
      }
    },
    onError: (err) => {
      void queryClient.invalidateQueries({ queryKey: ["streets"] });
      setPageFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Не вдалося оновити статус вулиці",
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
      if (!res.ok) {
        throw new Error(
          await readErrorMessage(res, "Не вдалося додати вулицю")
        );
      }
      return res.json() as Promise<{
        ok: boolean;
        hull: [number, number][];
        streets: StreetStat[];
      }>;
    },
    onSuccess: (updated, variables) => {
      const addedShort = shortStreetName(variables.name);
      setNewStreetName("");
      setAddFeedback({
        type: "success",
        message: `Вулицю «${addedShort}» додано до категорії «${TIER_LABELS[variables.tier]}».`,
      });
      queryClient.setQueryData(["streets"], {
        hull: updated.hull,
        streets: updated.streets,
      });
    },
    onError: (err) => {
      setAddFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Не вдалося додати вулицю",
      });
    },
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/streets", { method: "DELETE" });
      if (!res.ok) {
        throw new Error(
          await readErrorMessage(res, "Не вдалося скинути зміни")
        );
      }
      return res.json() as Promise<{
        ok: boolean;
        hull: [number, number][];
        streets: StreetStat[];
      }>;
    },
    onSuccess: (updated) => {
      setConfirmReset(false);
      setUndoStack([]);
      setAddFeedback(null);
      setPageFeedback({
        type: "success",
        message: "Усі зміни вулиць скинуто до стандартної зони.",
      });
      queryClient.setQueryData(["streets"], {
        hull: updated.hull,
        streets: updated.streets,
      });
    },
    onError: (err) => {
      setConfirmReset(false);
      setPageFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Не вдалося скинути зміни вулиць",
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

  const unlistedActiveStreets = useMemo(() => {
    const knownKeys = new Set(
      streets.map((s) => shortStreetName(s.shortName).toLowerCase())
    );
    const groups = new Map<
      string,
      { shortName: string; count: number; prices: number[] }
    >();

    for (const flat of listings) {
      if (flat.status === "hidden" || !flat.street) continue;
      const short = shortStreetName(flat.street).trim();
      if (short.length < 3) continue;
      const key = short.toLowerCase();
      if (knownKeys.has(key)) continue;
      const existing = groups.get(key);
      if (existing) {
        existing.count += 1;
        if (flat.priceUah > 0) existing.prices.push(flat.priceUah);
      } else {
        groups.set(key, {
          shortName: short,
          count: 1,
          prices: flat.priceUah > 0 ? [flat.priceUah] : [],
        });
      }
    }

    return Array.from(groups.values())
      .map((g) => {
        const sorted = [...g.prices].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const medianPrice =
          sorted.length === 0
            ? null
            : sorted.length % 2 === 1
              ? sorted[mid]
              : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
        return { shortName: g.shortName, count: g.count, medianPrice };
      })
      .sort((a, b) =>
        b.count !== a.count
          ? b.count - a.count
          : a.shortName.localeCompare(b.shortName, "uk")
      )
      .slice(0, 12);
  }, [listings, streets]);

  const summary = useMemo(() => {
    let listed = 0;
    let adjacent = 0;
    let excluded = 0;
    let listedFlats = 0;
    let adjacentFlats = 0;
    let excludedFlats = 0;
    let totalListings = 0;
    let streetsWithListings = 0;

    for (const s of streets) {
      totalListings += s.count;
      if (s.count > 0) streetsWithListings += 1;
      if (s.tier === "listed") {
        listed += 1;
        listedFlats += s.count;
      } else if (s.tier === "adjacent") {
        adjacent += 1;
        adjacentFlats += s.count;
      } else {
        excluded += 1;
        excludedFlats += s.count;
      }
    }

    return {
      listed,
      adjacent,
      excluded,
      listedFlats,
      adjacentFlats,
      excludedFlats,
      totalListings,
      streetsWithListings,
    };
  }, [streets]);

  const filteredAndSortedStreets = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = streets.filter((s) => {
      if (tierFilter !== "all" && s.tier !== tierFilter) return false;
      if (onlyWithListings && s.count === 0) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.shortName.toLowerCase().includes(q)
      );
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === "name") {
        return a.shortName.localeCompare(b.shortName, "uk") * dir;
      }
      if (sortBy === "count") {
        if (a.count !== b.count) return (a.count - b.count) * dir;
        return a.shortName.localeCompare(b.shortName, "uk");
      }
      if (sortBy === "medianPrice") {
        const aNull = a.medianPriceUah === null;
        const bNull = b.medianPriceUah === null;
        if (aNull !== bNull) return aNull ? 1 : -1;
        if (a.medianPriceUah !== null && b.medianPriceUah !== null) {
          if (a.medianPriceUah !== b.medianPriceUah) {
            return (a.medianPriceUah - b.medianPriceUah) * dir;
          }
        }
        if (a.count !== b.count) return b.count - a.count;
        return a.shortName.localeCompare(b.shortName, "uk");
      }
      // avgScore
      const aNull = a.avgScore === null;
      const bNull = b.avgScore === null;
      if (aNull !== bNull) return aNull ? 1 : -1;
      if (a.avgScore !== null && b.avgScore !== null) {
        if (a.avgScore !== b.avgScore) {
          return (a.avgScore - b.avgScore) * dir;
        }
      }
      if (a.count !== b.count) return b.count - a.count;
      return a.shortName.localeCompare(b.shortName, "uk");
    });
  }, [streets, search, tierFilter, onlyWithListings, sortBy, sortDir]);

  const handleSetTier = useCallback(
    (
      shortName: string,
      nextTier: StreetTier,
      fullName?: string,
      recordUndo = true
    ) => {
      const prevTier = streetTiers[shortName] ?? "adjacent";
      if (prevTier === nextTier) return;

      setPageFeedback(null);
      if (recordUndo) {
        setUndoStack((prev) => [
          ...prev.slice(-(MAX_UNDO_HISTORY - 1)),
          { shortName, fullName, prevTier, nextTier },
        ]);
      }

      const seq = ++tierMutationSeqRef.current;
      updateTierMutation.mutate({ shortName, fullName, tier: nextTier, seq });
    },
    [streetTiers, updateTierMutation]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const lastEntry = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    handleSetTier(
      lastEntry.shortName,
      lastEntry.prevTier,
      lastEntry.fullName,
      false
    );
  }, [undoStack, handleSetTier]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && confirmReset) {
        setConfirmReset(false);
        return;
      }

      if (isTypingTarget(e.target)) return;
      const isUndoCombo =
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        (e.code === "KeyZ" || e.key.toLowerCase() === "z");

      if (isUndoCombo && undoStack.length > 0) {
        e.preventDefault();
        handleUndo();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmReset, undoStack.length, handleUndo]);

  const handleToggleStreetOnMap = useCallback(
    (shortName: string) => {
      const current = streetTiers[shortName] ?? "adjacent";
      const full = streets.find((s) => s.shortName === shortName)?.name;
      const next = brushMode === "cycle" ? NEXT_TIER[current] : brushMode;
      handleSetTier(shortName, next, full);
    },
    [streetTiers, streets, brushMode, handleSetTier]
  );

  const handleSelectSort = (field: SortField) => {
    const option = SORT_OPTIONS.find((opt) => opt.value === field);
    setSortBy(field);
    setSortDir(option?.defaultDir ?? "asc");
  };

  const handleColumnSort = (field: SortField) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    handleSelectSort(field);
  };

  const handleAddStreetSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = newStreetName.trim().replace(/\s+/g, " ");
    if (!trimmed) {
      setAddFeedback({
        type: "error",
        message: "Введіть назву вулиці.",
      });
      return;
    }
    if (trimmed.length < 2) {
      setAddFeedback({
        type: "error",
        message: "Назва вулиці має містити щонайменше 2 символи.",
      });
      return;
    }
    if (trimmed.length > MAX_STREET_NAME_LENGTH) {
      setAddFeedback({
        type: "error",
        message: `Назва занадто довга (максимум ${MAX_STREET_NAME_LENGTH} символів).`,
      });
      return;
    }

    const candidateShort = shortStreetName(trimmed).toLowerCase();
    const existing = streets.find(
      (s) => s.shortName.toLowerCase() === candidateShort
    );
    if (existing) {
      setAddFeedback({
        type: "error",
        message: `Вулиця «${existing.shortName}» вже є у списку (${TIER_LABELS[existing.tier]}).`,
      });
      return;
    }

    setAddFeedback(null);
    addStreetMutation.mutate({ name: trimmed, tier: newStreetTier });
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

  const hasActiveTableFilters =
    search.trim().length > 0 || tierFilter !== "all" || onlyWithListings;

  const activeBrush =
    BRUSH_MODES.find((m) => m.value === brushMode) ?? BRUSH_MODES[0];
  const latestUndo =
    undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;

  const renderSortIcon = (field: SortField) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3" />
    ) : (
      <ArrowDown className="h-3 w-3" />
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Зона та редактор вулиць
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Налаштовуйте пріоритетні та прилеглі вулиці на карті чи в таблиці.
            Історія скасування підтримує до {MAX_UNDO_HISTORY} кроків (Ctrl+Z).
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

          {confirmReset ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/5 px-2.5 py-1">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-destructive" />
              <span className="text-xs font-medium text-destructive">
                Скинути всі зміни?
              </span>
              <Button
                type="button"
                variant="destructive"
                size="xs"
                disabled={resetMutation.isPending}
                onClick={() => resetMutation.mutate()}
              >
                {resetMutation.isPending ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : null}
                Підтвердити
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={resetMutation.isPending}
                onClick={() => setConfirmReset(false)}
              >
                Скасувати
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={resetMutation.isPending}
              onClick={() => {
                setPageFeedback(null);
                setConfirmReset(true);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Скинути всі зміни
            </Button>
          )}
        </div>
      </div>

      {/* Inline Page Feedback / Fetch Error */}
      {streetsError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Не вдалося завантажити дані вулиць. Показано стандартний перелік.
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void refetchStreets()}
          >
            <RefreshCw className="h-3 w-3" />
            Повторити
          </Button>
        </div>
      )}

      {pageFeedback && (
        <div
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs sm:text-sm",
            pageFeedback.type === "error"
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          )}
        >
          <span className="inline-flex items-center gap-2">
            {pageFeedback.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            {pageFeedback.message}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Закрити повідомлення"
            onClick={() => setPageFeedback(null)}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* 4-Tile KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>У списку</span>
            <span className="h-2 w-2 rounded-full bg-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {streetsLoading ? "—" : summary.listed}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
            {summary.listedFlats} оголошень · основна зона
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Прилеглі</span>
            <span className="h-2 w-2 rounded-full bg-amber-500" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {streetsLoading ? "—" : summary.adjacent}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
            {summary.adjacentFlats} оголошень · буферна зона
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Вимкнені</span>
            <span className="h-2 w-2 rounded-full bg-zinc-500" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {streetsLoading ? "—" : summary.excluded}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
            {summary.excludedFlats} оголошень поза зоною
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Оголошень на вулицях</span>
            <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {streetsLoading ? "—" : summary.totalListings}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
            На {summary.streetsWithListings} із {streets.length} вулиць
          </div>
        </div>
      </div>

      {/* Brush Mode & Multi-Step Undo Bar */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-card px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Paintbrush className="h-3.5 w-3.5" />
            Пензель карти:
          </span>

          <div
            role="group"
            aria-label="Режим кліку по вулиці на карті"
            className="inline-flex rounded-lg border border-border/70 bg-muted/40 p-0.5"
          >
            {BRUSH_MODES.map((mode) => {
              const active = brushMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setBrushMode(mode.value)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? (mode.activeClass ??
                        "bg-primary text-primary-foreground")
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  {mode.dotClass && (
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        active ? "bg-white/90" : mode.dotClass
                      )}
                    />
                  )}
                  {mode.label}
                </button>
              );
            })}
          </div>

          <span className="text-xs text-muted-foreground">
            {updateTierMutation.isPending ? (
              <span className="inline-flex items-center gap-1.5 text-foreground">
                <Loader2 className="h-3 w-3 animate-spin" />
                Збереження...
              </span>
            ) : (
              activeBrush.hint
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {latestUndo ? (
            <span className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                {latestUndo.shortName}
              </span>{" "}
              ({TIER_LABELS[latestUndo.prevTier]} →{" "}
              {TIER_LABELS[latestUndo.nextTier]})
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              Змін для скасування немає
            </span>
          )}

          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Скасувати останню зміну (Ctrl+Z)"
          >
            <Undo2 className="h-3 w-3" />
            <span>Скасувати</span>
            {undoStack.length > 0 && (
              <span className="rounded bg-muted px-1 py-0.2 text-[10px] font-semibold tabular-nums text-foreground">
                {undoStack.length}
              </span>
            )}
            <kbd className="hidden rounded border border-border/70 bg-muted/60 px-1 text-[10px] font-normal text-muted-foreground sm:inline">
              Ctrl+Z
            </kbd>
          </Button>
        </div>
      </div>

      {/* Interactive Map */}
      <div className="overflow-hidden rounded-xl border border-border/70 bg-card">
        <LvivMap
          listings={listings}
          streetTiers={streetTiers}
          highlightedStreet={hoveredRowStreet}
          onToggleStreet={handleToggleStreetOnMap}
          className="h-[420px] w-full"
          initialCenter={[24.013, 49.825]}
          initialZoom={13.5}
        />
      </div>

      {/* Add Custom Street */}
      <div className="space-y-3 rounded-xl border border-border/70 bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Додати власну вулицю</h2>
          <span className="text-xs text-muted-foreground">
            Наприклад: «вулиця Кульпарківська» або «Наукова»
          </span>
        </div>

        <form
          onSubmit={handleAddStreetSubmit}
          className="flex flex-wrap items-center gap-2"
        >
          <Input
            value={newStreetName}
            maxLength={MAX_STREET_NAME_LENGTH}
            aria-invalid={addFeedback?.type === "error"}
            onChange={(e) => {
              setNewStreetName(e.target.value);
              if (addFeedback) setAddFeedback(null);
            }}
            placeholder="Введіть назву вулиці..."
            className="min-w-[240px] flex-1"
          />

          <div
            role="group"
            aria-label="Початковий статус нової вулиці"
            className="inline-flex rounded-lg border border-border/70 bg-muted/40 p-0.5"
          >
            {(["listed", "adjacent"] as const).map((tier) => {
              const active = newStreetTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setNewStreetTier(tier)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? tier === "listed"
                        ? "bg-emerald-600 text-white"
                        : "bg-amber-600 text-white"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  {tier === "listed" ? "У список" : "Прилегла"}
                </button>
              );
            })}
          </div>

          <Button
            type="submit"
            size="sm"
            disabled={addStreetMutation.isPending}
          >
            {addStreetMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            Додати вулицю
          </Button>
        </form>

        {addFeedback && (
          <div
            role={addFeedback.type === "error" ? "alert" : "status"}
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs",
              addFeedback.type === "error"
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            )}
          >
            {addFeedback.type === "error" ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{addFeedback.message}</span>
          </div>
        )}

        {unlistedActiveStreets.length > 0 && (
          <div className="space-y-2 border-t border-border/60 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                Активні вулиці з оголошень (поза списком)
              </span>
              <span>Клікніть +, щоб додати у «{TIER_LABELS[newStreetTier]}»</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {unlistedActiveStreets.map((item) => (
                <div
                  key={item.shortName}
                  className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/35 py-0.5 pr-1 pl-2.5 text-xs"
                >
                  <Link
                    href={`/?streets=${encodeURIComponent(item.shortName)}`}
                    className="font-medium text-foreground hover:underline"
                  >
                    {item.shortName}
                  </Link>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    · {item.count} кв.
                  </span>
                  <button
                    type="button"
                    disabled={addStreetMutation.isPending}
                    onClick={() =>
                      addStreetMutation.mutate({
                        name: item.shortName,
                        tier: newStreetTier,
                      })
                    }
                    title={`Додати «${item.shortName}» у ${TIER_LABELS[newStreetTier]}`}
                    aria-label={`Додати вулицю ${item.shortName}`}
                    className="ml-0.5 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-background text-foreground transition-colors hover:bg-emerald-600 hover:text-white disabled:opacity-50"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Streets Table */}
      <div className="overflow-hidden rounded-xl border border-border/70 bg-card">
        <div className="space-y-3 border-b border-border/60 p-4">
          {/* Row 1: Search & Tier Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Пошук вулиці..."
                className="pr-8 pl-8"
              />
              {search.length > 0 && (
                <button
                  type="button"
                  aria-label="Очистити пошук"
                  onClick={() => setSearch("")}
                  className="absolute top-2 right-2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { value: "all", label: "Усі", count: streets.length },
                  { value: "listed", label: "Список", count: summary.listed },
                  {
                    value: "adjacent",
                    label: "Прилеглі",
                    count: summary.adjacent,
                  },
                  {
                    value: "excluded",
                    label: "Вимкнені",
                    count: summary.excluded,
                  },
                ] as const
              ).map((tab) => {
                const active = tierFilter === tab.value;
                return (
                  <button
                    key={tab.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTierFilter(tab.value)}
                    className={cn(
                      buttonVariants({
                        variant: active ? "default" : "outline",
                        size: "sm",
                      }),
                      "tabular-nums"
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        "ml-0.5 text-[11px]",
                        active
                          ? "text-primary-foreground/80"
                          : "text-muted-foreground"
                      )}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: Only-with-listings toggle, Sort controls, Count */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground select-none">
                <Switch
                  size="sm"
                  checked={onlyWithListings}
                  onCheckedChange={(checked) => setOnlyWithListings(checked)}
                />
                <span>Лише з оголошеннями</span>
                <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                  {summary.streetsWithListings}
                </span>
              </label>

              <span className="text-xs tabular-nums text-muted-foreground">
                Показано {filteredAndSortedStreets.length} із {streets.length}
              </span>

              {hasActiveTableFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setSearch("");
                    setTierFilter("all");
                    setOnlyWithListings(false);
                  }}
                >
                  <X className="h-3 w-3" />
                  Скинути фільтри
                </Button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Сортування:</span>
              <Select
                value={sortBy}
                onValueChange={(val) => {
                  if (
                    val === "name" ||
                    val === "count" ||
                    val === "medianPrice" ||
                    val === "avgScore"
                  ) {
                    handleSelectSort(val);
                  }
                }}
              >
                <SelectTrigger size="sm" className="w-[185px] text-xs">
                  <SelectValue>{SORT_LABELS[sortBy]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={() =>
                  setSortDir((prev) => (prev === "asc" ? "desc" : "asc"))
                }
                title={
                  sortDir === "asc"
                    ? "За зростанням (перемкнути)"
                    : "За спаданням (перемкнути)"
                }
                aria-label={
                  sortDir === "asc"
                    ? "Сортування за зростанням"
                    : "Сортування за спаданням"
                }
              >
                {sortDir === "asc" ? (
                  <ArrowUp className="h-3.5 w-3.5" />
                ) : (
                  <ArrowDown className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>
          </div>
        </div>

        {streetsLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-10 animate-pulse rounded-lg bg-muted/40"
              />
            ))}
          </div>
        ) : filteredAndSortedStreets.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-12 text-center">
            <p className="text-sm font-medium">
              За поточними фільтрами вулиць не знайдено
            </p>
            <p className="text-xs text-muted-foreground">
              Спробуйте змінити пошуковий запит або вимкнути фільтр оголошень.
            </p>
            {hasActiveTableFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setTierFilter("all");
                  setOnlyWithListings(false);
                }}
              >
                Скинути фільтри
              </Button>
            )}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/25 hover:bg-muted/25">
                <TableHead className="pl-4">
                  <button
                    type="button"
                    onClick={() => handleColumnSort("name")}
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Вулиця
                    {renderSortIcon("name")}
                  </button>
                </TableHead>
                <TableHead className="text-xs font-medium text-muted-foreground">
                  Статус в зоні
                </TableHead>
                <TableHead className="text-right">
                  <button
                    type="button"
                    onClick={() => handleColumnSort("count")}
                    className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Квартир
                    {renderSortIcon("count")}
                  </button>
                </TableHead>
                <TableHead className="text-right">
                  <button
                    type="button"
                    onClick={() => handleColumnSort("medianPrice")}
                    className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Медіана ₴
                    {renderSortIcon("medianPrice")}
                  </button>
                </TableHead>
                <TableHead className="text-right">
                  <button
                    type="button"
                    onClick={() => handleColumnSort("avgScore")}
                    className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    AI бал
                    {renderSortIcon("avgScore")}
                  </button>
                </TableHead>
                <TableHead className="pr-4 text-right text-xs font-medium text-muted-foreground">
                  Оголошення
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredAndSortedStreets.map((street) => {
                const streetHref = `/?streets=${encodeURIComponent(street.shortName)}`;
                const isHovered = hoveredRowStreet === street.shortName;

                return (
                  <TableRow
                    key={street.shortName}
                    onMouseEnter={() => setHoveredRowStreet(street.shortName)}
                    onMouseLeave={() => setHoveredRowStreet(null)}
                    className={cn(
                      "border-border/60 transition-colors",
                      isHovered && "bg-sky-500/8 hover:bg-sky-500/8",
                      street.tier === "excluded" && "opacity-65"
                    )}
                  >
                    <TableCell className="pl-4 font-medium">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Link href={streetHref} className="hover:underline">
                          {street.shortName}
                        </Link>
                        {street.isCustom && (
                          <Badge variant="outline" className="text-[10px]">
                            власна
                          </Badge>
                        )}
                        {street.shortName !== street.name && (
                          <span className="text-xs font-normal text-muted-foreground">
                            {street.name}
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="inline-flex rounded-lg border border-border/70 bg-muted/40 p-0.5">
                        {TIER_BUTTONS.map((btn) => {
                          const active = street.tier === btn.value;
                          return (
                            <button
                              key={btn.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                handleSetTier(
                                  street.shortName,
                                  btn.value,
                                  street.name
                                )
                              }
                              className={cn(
                                "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                                active
                                  ? btn.activeClass
                                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
                              )}
                            >
                              {btn.label}
                            </button>
                          );
                        })}
                      </div>
                    </TableCell>

                    <TableCell className="text-right tabular-nums">
                      {street.count > 0 ? (
                        <Link
                          href={streetHref}
                          title={`Переглянути оголошення на ${street.name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary"
                        >
                          <span>{street.count}</span>
                          <ArrowUpRight className="h-3 w-3 opacity-70" />
                        </Link>
                      ) : (
                        <Link
                          href={streetHref}
                          title={`Відкрити фільтр для ${street.name}`}
                          className="text-xs tabular-nums text-muted-foreground/70 hover:text-foreground hover:underline"
                        >
                          0
                        </Link>
                      )}
                    </TableCell>

                    <TableCell className="text-right tabular-nums">
                      {street.medianPriceUah != null ? (
                        <span className="font-medium">
                          {formatMoney(street.medianPriceUah, "UAH")}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>

                    <TableCell className="text-right tabular-nums">
                      {street.avgScore != null ? (
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                            scoreToneClass(street.avgScore)
                          )}
                        >
                          {street.avgScore.toFixed(1)}/5
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>

                    <TableCell className="pr-4 text-right">
                      <Link
                        href={streetHref}
                        className={buttonVariants({
                          variant: "ghost",
                          size: "xs",
                        })}
                      >
                        Показати
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
