"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BarChart3Icon,
  ChevronDownIcon,
  Columns2Icon,
  LayoutGridIcon,
  MapIcon,
  MapPinIcon,
  RotateCcwIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ALL_STREETS, shortStreetName } from "@/lib/streets";
import { cn } from "@/lib/utils";
import { SourceLogo } from "@/components/flats/source-badge";
import { SavedSearches } from "@/components/filters/saved-searches";
import {
  LVIV_DISTRICTS,
  type FlatFilters,
  type FlatSource,
  type FlatStatus,
  type Heating,
  type Remont,
  type Seller,
  type StreetStat,
} from "@/types/flat";

export type ExploreViewMode = "split" | "list" | "map";

export interface FilterBarProps {
  filters: FlatFilters;
  setFilters: (patch: Partial<FlatFilters>) => void;
  resetFilters: () => void;
  activeFilterCount: number;
  totalCount?: number;
  isLoading?: boolean;
  analysisHref?: string;
  streets?: StreetStat[];
  viewMode?: ExploreViewMode;
  onViewModeChange?: (mode: ExploreViewMode) => void;
}

const ROOM_OPTIONS: { label: string; value: number }[] = [
  { label: "Студія", value: 0 },
  { label: "1к", value: 1 },
  { label: "2к", value: 2 },
  { label: "3к+", value: 3 },
];

const SOURCE_OPTIONS: { value: FlatSource; label: string }[] = [
  { value: "olx", label: "OLX" },
  { value: "lun", label: "ЛУН" },
  { value: "domria", label: "DOM.RIA" },
  { value: "viktor", label: "Viktor" },
];

const REMONT_OPTIONS: { value: Remont; label: string }[] = [
  { value: "novobudova", label: "Новобудова" },
  { value: "norm", label: "Норм ремонт" },
  { value: "babkin", label: "Бабкин" },
  { value: "vsratyi", label: "Всратий" },
];

const SELLER_OPTIONS: { value: Seller | "any"; label: string }[] = [
  { value: "any", label: "Будь-хто" },
  { value: "owner", label: "Власник" },
  { value: "agency", label: "Ріелтор" },
];

const HEATING_OPTIONS: { value: Heating | "any"; label: string }[] = [
  { value: "any", label: "Будь-яке" },
  { value: "individual", label: "Індивідуальне" },
  { value: "central", label: "Центральне" },
];

const STATUS_OPTIONS: { value: FlatStatus | "all"; label: string }[] = [
  { value: "all", label: "Усі" },
  { value: "new", label: "Нові" },
  { value: "viewed", label: "Переглянуті" },
  { value: "saved", label: "Збережені" },
  { value: "contacted", label: "Зв'язались" },
  { value: "hidden", label: "Приховані" },
];

const SORT_OPTIONS: {
  value: NonNullable<FlatFilters["sort"]>;
  label: string;
}[] = [
  { value: "newest", label: "Спочатку нові" },
  { value: "score", label: "За рейтингом AI" },
  { value: "price_asc", label: "Дешевші спочатку" },
  { value: "price_desc", label: "Дорожчі спочатку" },
];

const UAH_PRESETS = [
  { label: "до 15 000 ₴", max: 15000 },
  { label: "до 20 000 ₴", max: 20000 },
  { label: "до 25 000 ₴", max: 25000 },
];

const USD_PRESETS = [
  { label: "до $400", max: 400 },
  { label: "до $500", max: 500 },
  { label: "до $600", max: 600 },
];

function toggleInArray<T>(list: T[] | undefined, item: T): T[] {
  const current = list ?? [];
  return current.includes(item)
    ? current.filter((v) => v !== item)
    : [...current, item];
}

function formatNumber(value: number): string {
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function formatPriceRange(
  minPrice: number | undefined,
  maxPrice: number | undefined,
  currency: "UAH" | "USD",
  emptyLabel: string
): string {
  const hasMin = minPrice != null && Number.isFinite(minPrice);
  const hasMax = maxPrice != null && Number.isFinite(maxPrice);

  if (!hasMin && !hasMax) return emptyLabel;

  if (currency === "USD") {
    if (hasMin && hasMax) {
      return `$${formatNumber(minPrice)}–$${formatNumber(maxPrice)}`;
    }
    if (hasMin) return `від $${formatNumber(minPrice)}`;
    return `до $${formatNumber(maxPrice!)}`;
  }

  if (hasMin && hasMax) {
    return `${formatNumber(minPrice)}–${formatNumber(maxPrice)} ₴`;
  }
  if (hasMin) return `від ${formatNumber(minPrice)} ₴`;
  return `до ${formatNumber(maxPrice!)} ₴`;
}

function pluralizeUk(
  count: number,
  [one, few, many]: [string, string, string]
): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

function formatFlatsCount(count: number): string {
  return `${formatNumber(count)} ${pluralizeUk(count, [
    "квартира",
    "квартири",
    "квартир",
  ])}`;
}

function formatFlatsCountAccusative(count: number): string {
  return `${formatNumber(count)} ${pluralizeUk(count, [
    "квартиру",
    "квартири",
    "квартир",
  ])}`;
}

function formatActiveFiltersCount(count: number): string {
  return `${count} ${pluralizeUk(count, [
    "активний фільтр",
    "активні фільтри",
    "активних фільтрів",
  ])}`;
}

function parsePositivePriceInput(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return Math.round(num);
}

function sortStreetsByActivity(items: StreetStat[]): StreetStat[] {
  return [...items].sort((a, b) => {
    const aActive = a.count > 0 ? 1 : 0;
    const bActive = b.count > 0 ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    if (b.count !== a.count) return b.count - a.count;
    return a.shortName.localeCompare(b.shortName, "uk");
  });
}

const ACTIVE_PILL =
  "border-foreground/30 bg-foreground/8 text-foreground hover:bg-foreground/12";

const QUICK_PILL_BASE =
  "inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full px-2.5 text-[11px] font-medium transition-colors";
const QUICK_PILL_INACTIVE =
  "bg-muted/75 text-muted-foreground hover:bg-muted hover:text-foreground";
const QUICK_PILL_ACTIVE =
  "bg-foreground text-background hover:bg-foreground/90";

export function FilterBar({
  filters,
  setFilters,
  resetFilters,
  activeFilterCount,
  totalCount,
  isLoading,
  analysisHref,
  streets: liveStreets,
  viewMode,
  onViewModeChange,
}: FilterBarProps) {
  const [districtsOpen, setDistrictsOpen] = useState(false);
  const [streetsOpen, setStreetsOpen] = useState(false);
  const [priceOpen, setPriceOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const [searchDraft, setSearchDraft] = useState<{
    synced: string;
    value: string;
  }>({ synced: filters.q ?? "", value: filters.q ?? "" });

  const searchValue =
    searchDraft.synced === (filters.q ?? "")
      ? searchDraft.value
      : (filters.q ?? "");

  // Debounced search commit
  useEffect(() => {
    const trimmed = searchValue.trim();
    const current = (filters.q ?? "").trim();
    if (trimmed === current) return;
    const t = setTimeout(() => {
      setFilters({ q: trimmed || undefined });
    }, 250);
    return () => clearTimeout(t);
  }, [searchValue, filters.q, setFilters]);

  // Global "/" shortcut to focus search when not typing in an editable control
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key !== "/" ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.defaultPrevented
      ) {
        return;
      }
      if (sheetOpen || districtsOpen || streetsOpen || priceOpen) return;

      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable ||
          target.closest('[role="dialog"]') !== null
        ) {
          return;
        }
        const role = target.getAttribute("role");
        if (
          role === "textbox" ||
          role === "combobox" ||
          role === "searchbox"
        ) {
          return;
        }
      }

      const input = searchInputRef.current;
      if (!input) return;
      e.preventDefault();
      input.focus();
      input.select();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sheetOpen, districtsOpen, streetsOpen, priceOpen]);

  const sourceStreets = useMemo<StreetStat[]>(
    () =>
      liveStreets && liveStreets.length > 0
        ? liveStreets
        : ALL_STREETS.map((s) => ({
            name: s.name,
            shortName: s.shortName,
            tier: s.tier,
            count: 0,
            medianPriceUah: null,
            avgScore: null,
          })),
    [liveStreets]
  );

  const listedStreets = useMemo(
    () =>
      sortStreetsByActivity(sourceStreets.filter((s) => s.tier === "listed")),
    [sourceStreets]
  );
  const adjacentStreets = useMemo(
    () =>
      sortStreetsByActivity(sourceStreets.filter((s) => s.tier === "adjacent")),
    [sourceStreets]
  );

  const listedActiveCount = useMemo(
    () => listedStreets.filter((s) => s.count > 0).length,
    [listedStreets]
  );
  const adjacentActiveCount = useMemo(
    () => adjacentStreets.filter((s) => s.count > 0).length,
    [adjacentStreets]
  );
  const listedShortNames = useMemo(
    () => listedStreets.map((s) => s.shortName),
    [listedStreets]
  );

  const selectedDistricts = useMemo(
    () => filters.districts ?? [],
    [filters.districts]
  );
  const selectedStreets = useMemo(
    () =>
      Array.from(
        new Set((filters.streets ?? []).map((s) => shortStreetName(s)))
      ).filter(Boolean),
    [filters.streets]
  );
  const allListedSelected = useMemo(() => {
    if (listedShortNames.length === 0) return false;
    if (selectedStreets.length !== listedShortNames.length) return false;
    const selectedSet = new Set(selectedStreets);
    return listedShortNames.every((name) => selectedSet.has(name));
  }, [listedShortNames, selectedStreets]);

  const selectedRooms = useMemo(() => filters.rooms ?? [], [filters.rooms]);
  const currency = filters.currency ?? "UAH";
  const sliderMax = currency === "USD" ? 1000 : 40000;
  const sliderStep = currency === "USD" ? 25 : 500;

  // Price input & slider synced drafts (no setState inside useEffect)
  const syncedPriceKey = `${currency}:${filters.minPrice ?? ""}:${filters.maxPrice ?? ""}`;
  const [priceDraft, setPriceDraft] = useState<{
    synced: string;
    min: string;
    max: string;
  }>({
    synced: syncedPriceKey,
    min: filters.minPrice != null ? String(filters.minPrice) : "",
    max: filters.maxPrice != null ? String(filters.maxPrice) : "",
  });
  const [sliderDraft, setSliderDraft] = useState<{
    synced: string;
    range: [number, number];
  } | null>(null);

  const minInputValue =
    priceDraft.synced === syncedPriceKey
      ? priceDraft.min
      : filters.minPrice != null
        ? String(filters.minPrice)
        : "";
  const maxInputValue =
    priceDraft.synced === syncedPriceKey
      ? priceDraft.max
      : filters.maxPrice != null
        ? String(filters.maxPrice)
        : "";

  const parsedMinDraft = parsePositivePriceInput(minInputValue);
  const parsedMaxDraft = parsePositivePriceInput(maxInputValue);
  const isDraftInverted =
    parsedMinDraft !== undefined &&
    parsedMaxDraft !== undefined &&
    parsedMinDraft > parsedMaxDraft;

  const commitPriceDraft = useCallback(
    (minStr: string, maxStr: string) => {
      const pMin = parsePositivePriceInput(minStr);
      const pMax = parsePositivePriceInput(maxStr);
      let nextMin = pMin;
      let nextMax = pMax;
      if (nextMin !== undefined && nextMax !== undefined && nextMin > nextMax) {
        [nextMin, nextMax] = [nextMax, nextMin];
      }

      setSliderDraft(null);
      setPriceDraft({
        synced: `${currency}:${nextMin ?? ""}:${nextMax ?? ""}`,
        min: nextMin != null ? String(nextMin) : "",
        max: nextMax != null ? String(nextMax) : "",
      });

      if (nextMin !== filters.minPrice || nextMax !== filters.maxPrice) {
        setFilters({ minPrice: nextMin, maxPrice: nextMax });
      }
    },
    [currency, filters.minPrice, filters.maxPrice, setFilters]
  );

  // Debounce valid non-inverted numeric price input changes while popover is open
  useEffect(() => {
    if (!priceOpen) return;
    if (priceDraft.synced !== syncedPriceKey) return;
    if (isDraftInverted) return;
    if (
      parsedMinDraft === filters.minPrice &&
      parsedMaxDraft === filters.maxPrice
    ) {
      return;
    }
    const t = setTimeout(() => {
      setFilters({ minPrice: parsedMinDraft, maxPrice: parsedMaxDraft });
    }, 300);
    return () => clearTimeout(t);
  }, [
    priceOpen,
    priceDraft.synced,
    syncedPriceKey,
    isDraftInverted,
    parsedMinDraft,
    parsedMaxDraft,
    filters.minPrice,
    filters.maxPrice,
    setFilters,
  ]);

  const clampedSliderMin = Math.min(Math.max(filters.minPrice ?? 0, 0), sliderMax);
  const clampedSliderMax = Math.min(
    Math.max(filters.maxPrice ?? sliderMax, clampedSliderMin),
    sliderMax
  );
  const activeSliderRange: [number, number] =
    sliderDraft && sliderDraft.synced === syncedPriceKey
      ? sliderDraft.range
      : [clampedSliderMin, clampedSliderMax];

  const priceLabel = useMemo(() => {
    const unit = currency === "USD" ? "$" : "₴";
    return formatPriceRange(
      filters.minPrice,
      filters.maxPrice,
      currency,
      `Ціна (${unit})`
    );
  }, [filters.minPrice, filters.maxPrice, currency]);

  const popoverPricePreview = useMemo(() => {
    if (sliderDraft && sliderDraft.synced === syncedPriceKey) {
      const [lo, hi] = sliderDraft.range;
      return formatPriceRange(
        lo > 0 ? lo : undefined,
        hi < sliderMax ? hi : undefined,
        currency,
        "Будь-яка ціна"
      );
    }
    if (priceDraft.synced === syncedPriceKey && !isDraftInverted) {
      return formatPriceRange(
        parsedMinDraft,
        parsedMaxDraft,
        currency,
        "Будь-яка ціна"
      );
    }
    return formatPriceRange(
      filters.minPrice,
      filters.maxPrice,
      currency,
      "Будь-яка ціна"
    );
  }, [
    sliderDraft,
    syncedPriceKey,
    sliderMax,
    currency,
    priceDraft.synced,
    isDraftInverted,
    parsedMinDraft,
    parsedMaxDraft,
    filters.minPrice,
    filters.maxPrice,
  ]);

  const hasPriceFilter = filters.minPrice != null || filters.maxPrice != null;

  const extraChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];

    for (const dist of selectedDistricts) {
      chips.push({
        key: `dist-${dist}`,
        label: `${dist} р-н`,
        onRemove: () =>
          setFilters({
            districts: selectedDistricts.filter((d) => d !== dist),
          }),
      });
    }

    if (allListedSelected) {
      chips.push({
        key: "streets-all-listed",
        label: `Основні вулиці (${listedShortNames.length})`,
        onRemove: () => setFilters({ streets: [] }),
      });
    } else if (selectedStreets.length > 3) {
      const visible = selectedStreets.slice(0, 2);
      for (const st of visible) {
        chips.push({
          key: `street-${st}`,
          label: `вул. ${st}`,
          onRemove: () =>
            setFilters({
              streets: selectedStreets.filter((s) => s !== st),
            }),
        });
      }
      chips.push({
        key: "streets-more",
        label: `ще ${selectedStreets.length - 2} вул.`,
        onRemove: () => setFilters({ streets: visible }),
      });
    } else {
      for (const st of selectedStreets) {
        chips.push({
          key: `street-${st}`,
          label: `вул. ${st}`,
          onRemove: () =>
            setFilters({
              streets: selectedStreets.filter((s) => s !== st),
            }),
        });
      }
    }

    if (hasPriceFilter) {
      chips.push({
        key: "price",
        label: priceLabel,
        onRemove: () => setFilters({ minPrice: undefined, maxPrice: undefined }),
      });
    }

    for (const r of selectedRooms) {
      const opt = ROOM_OPTIONS.find((o) => o.value === r);
      chips.push({
        key: `room-${r}`,
        label: opt?.label ?? `${r}к`,
        onRemove: () =>
          setFilters({ rooms: selectedRooms.filter((v) => v !== r) }),
      });
    }

    if (filters.minScore != null && filters.minScore !== 4) {
      chips.push({
        key: "minScore",
        label: `AI ${filters.minScore}+`,
        onRemove: () => setFilters({ minScore: undefined }),
      });
    }

    if (filters.seller === "agency") {
      chips.push({
        key: "seller-agency",
        label: "Ріелтор",
        onRemove: () => setFilters({ seller: "any" }),
      });
    } else if (filters.seller === "unknown") {
      chips.push({
        key: "seller-unknown",
        label: "Продавець не вказано",
        onRemove: () => setFilters({ seller: "any" }),
      });
    }

    for (const src of filters.sources ?? []) {
      const opt = SOURCE_OPTIONS.find((o) => o.value === src);
      chips.push({
        key: `src-${src}`,
        label: opt?.label ?? src,
        onRemove: () =>
          setFilters({
            sources: (filters.sources ?? []).filter((v) => v !== src),
          }),
      });
    }

    for (const rem of filters.remonts ?? []) {
      const opt = REMONT_OPTIONS.find((o) => o.value === rem);
      chips.push({
        key: `rem-${rem}`,
        label: opt?.label ?? rem,
        onRemove: () =>
          setFilters({
            remonts: (filters.remonts ?? []).filter((v) => v !== rem),
          }),
      });
    }

    if (filters.heating && filters.heating !== "any") {
      const opt = HEATING_OPTIONS.find((o) => o.value === filters.heating);
      chips.push({
        key: "heating",
        label: `Опалення: ${opt?.label ?? filters.heating}`,
        onRemove: () => setFilters({ heating: "any" }),
      });
    }

    if (filters.hideHidden === false) {
      chips.push({
        key: "show-hidden",
        label: "З прихованими",
        onRemove: () => setFilters({ hideHidden: true }),
      });
    }

    if (filters.status && filters.status !== "all") {
      const opt = STATUS_OPTIONS.find((o) => o.value === filters.status);
      chips.push({
        key: "status",
        label: `Статус: ${opt?.label ?? filters.status}`,
        onRemove: () => setFilters({ status: "all" }),
      });
    }

    if (filters.bounds) {
      chips.push({
        key: "bounds",
        label: "Область карти",
        onRemove: () => setFilters({ bounds: null }),
      });
    }

    return chips;
  }, [
    selectedDistricts,
    allListedSelected,
    listedShortNames.length,
    selectedStreets,
    hasPriceFilter,
    priceLabel,
    selectedRooms,
    filters,
    setFilters,
  ]);

  const pricePresets = currency === "USD" ? USD_PRESETS : UAH_PRESETS;

  const handlePriceOpenChange = (open: boolean) => {
    if (!open && priceDraft.synced === syncedPriceKey) {
      commitPriceDraft(priceDraft.min, priceDraft.max);
    }
    setPriceOpen(open);
  };

  const handleResetAll = useCallback(() => {
    setSearchDraft({ synced: "", value: "" });
    setSliderDraft(null);
    setPriceDraft({ synced: "UAH::", min: "", max: "" });
    resetFilters();
  }, [resetFilters]);

  return (
    <div className="space-y-2">
      {/* Primary Bar: 5 core controls + Sort & All Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {/* 1. Debounced Search with "/" shortcut */}
        <div className="group relative min-w-[180px] flex-1 sm:max-w-[240px]">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            value={searchValue}
            onChange={(e) =>
              setSearchDraft({ synced: filters.q ?? "", value: e.target.value })
            }
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.currentTarget.blur();
              } else if (e.key === "Enter") {
                const trimmed = searchValue.trim();
                if (trimmed !== (filters.q ?? "").trim()) {
                  setFilters({ q: trimmed || undefined });
                }
              }
            }}
            placeholder="Вулиця, ЖК..."
            aria-label="Пошук за вулицею, ЖК або ключовим словом"
            aria-keyshortcuts="/"
            className="h-8 rounded-lg border-border/70 bg-muted/45 pr-9 pl-8 text-xs focus-visible:bg-card sm:text-sm"
          />
          {searchValue ? (
            <button
              type="button"
              onClick={() => {
                setSearchDraft({ synced: "", value: "" });
                setFilters({ q: undefined });
              }}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Очистити пошук"
            >
              <XIcon className="size-3.5" />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-2 inline-flex -translate-y-1/2 items-center justify-center rounded border border-border/80 bg-background/80 px-1.5 py-0.5 font-mono text-[10px] leading-none font-medium text-muted-foreground/80 transition-opacity group-focus-within:opacity-0"
            >
              /
            </kbd>
          )}
        </div>

        {/* 2. Districts Popover */}
        <Popover open={districtsOpen} onOpenChange={setDistrictsOpen}>
          <PopoverTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className={cn(
                  "h-8 gap-1.5",
                  selectedDistricts.length > 0 && ACTIVE_PILL
                )}
              />
            }
          >
            <span>
              {selectedDistricts.length === 1
                ? selectedDistricts[0]
                : "Район"}
            </span>
            {selectedDistricts.length > 1 && (
              <Badge variant="default" className="h-4 px-1.5 text-[10px]">
                {selectedDistricts.length}
              </Badge>
            )}
            <ChevronDownIcon className="size-3.5 opacity-60" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-56 space-y-1 p-2">
            {LVIV_DISTRICTS.map((dist) => {
              const checked = selectedDistricts.includes(dist);
              return (
                <label
                  key={dist}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60"
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() =>
                      setFilters({
                        districts: toggleInArray(selectedDistricts, dist),
                      })
                    }
                  />
                  <span>{dist}</span>
                </label>
              );
            })}
            {selectedDistricts.length > 0 && (
              <div className="border-t pt-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  className="w-full"
                  onClick={() => setFilters({ districts: [] })}
                >
                  Усі райони
                </Button>
              </div>
            )}
          </PopoverContent>
        </Popover>

        {/* 3. Streets Combobox */}
        <Popover open={streetsOpen} onOpenChange={setStreetsOpen}>
          <PopoverTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className={cn(
                  "h-8 gap-1.5",
                  selectedStreets.length > 0 && ACTIVE_PILL
                )}
              />
            }
          >
            <MapPinIcon className="size-3.5" />
            <span>
              {allListedSelected
                ? "Основні вулиці"
                : selectedStreets.length === 1
                  ? selectedStreets[0]
                  : "Вулиці"}
            </span>
            {selectedStreets.length > 1 && (
              <Badge variant="default" className="h-4 px-1.5 text-[10px]">
                {selectedStreets.length}
              </Badge>
            )}
            <ChevronDownIcon className="size-3.5 opacity-60" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 gap-0 p-0">
            <div className="flex items-center justify-between gap-1.5 border-b bg-muted/25 px-2.5 py-2">
              <Button
                type="button"
                variant={allListedSelected ? "default" : "outline"}
                size="xs"
                className="h-6 text-[11px]"
                onClick={() =>
                  setFilters({
                    streets: allListedSelected ? [] : listedShortNames,
                  })
                }
              >
                Лише основні вулиці
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={selectedStreets.length === 0}
                className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => setFilters({ streets: [] })}
              >
                Очистити
                {selectedStreets.length > 0
                  ? ` (${selectedStreets.length})`
                  : ""}
              </Button>
            </div>

            {selectedStreets.length > 0 && !allListedSelected && (
              <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto border-b bg-muted/30 p-2">
                {selectedStreets.map((st) => (
                  <Badge
                    key={st}
                    variant="secondary"
                    className="gap-1 pr-1 text-[11px]"
                  >
                    <span>{st}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setFilters({
                          streets: selectedStreets.filter((s) => s !== st),
                        })
                      }
                      className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                      aria-label={`Видалити вулицю ${st}`}
                    >
                      <XIcon className="size-2.5" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}

            <Command>
              <CommandInput placeholder="Пошук вулиці..." />
              <CommandList>
                <CommandEmpty>Вулиць не знайдено.</CommandEmpty>
                <CommandGroup
                  heading={
                    listedActiveCount > 0
                      ? `Основний список (${listedActiveCount} з ${listedStreets.length})`
                      : "Основний список"
                  }
                >
                  {listedStreets.map((street) => {
                    const checked = selectedStreets.includes(street.shortName);
                    return (
                      <CommandItem
                        key={street.name}
                        value={`${street.shortName} ${street.name}`}
                        data-checked={checked}
                        onSelect={() =>
                          setFilters({
                            streets: toggleInArray(
                              selectedStreets,
                              street.shortName
                            ),
                          })
                        }
                        className="gap-2"
                      >
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate",
                            street.count === 0 &&
                              !checked &&
                              "text-muted-foreground"
                          )}
                        >
                          {street.shortName}
                        </span>
                        <span
                          className={cn(
                            "min-w-[2ch] shrink-0 text-right text-[11px] tabular-nums",
                            street.count > 0
                              ? "rounded bg-muted px-1.5 py-0.5 font-medium text-foreground"
                              : "px-1.5 text-muted-foreground/45"
                          )}
                        >
                          {street.count}
                        </span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
                <CommandGroup
                  heading={
                    adjacentActiveCount > 0
                      ? `Прилеглі (${adjacentActiveCount} з ${adjacentStreets.length})`
                      : "Прилеглі"
                  }
                >
                  {adjacentStreets.map((street) => {
                    const checked = selectedStreets.includes(street.shortName);
                    return (
                      <CommandItem
                        key={street.name}
                        value={`${street.shortName} ${street.name}`}
                        data-checked={checked}
                        onSelect={() =>
                          setFilters({
                            streets: toggleInArray(
                              selectedStreets,
                              street.shortName
                            ),
                          })
                        }
                        className="gap-2"
                      >
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate",
                            street.count === 0 &&
                              !checked &&
                              "text-muted-foreground"
                          )}
                        >
                          {street.shortName}
                        </span>
                        <span
                          className={cn(
                            "min-w-[2ch] shrink-0 text-right text-[11px] tabular-nums",
                            street.count > 0
                              ? "rounded bg-muted px-1.5 py-0.5 font-medium text-foreground"
                              : "px-1.5 text-muted-foreground/45"
                          )}
                        >
                          {street.count}
                        </span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        {/* 4. Price Popover with Dual-Thumb Slider */}
        <Popover open={priceOpen} onOpenChange={handlePriceOpenChange}>
          <PopoverTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className={cn("h-8 gap-1.5", hasPriceFilter && ACTIVE_PILL)}
              />
            }
          >
            <span className="whitespace-nowrap tabular-nums">{priceLabel}</span>
            <ChevronDownIcon className="size-3.5 opacity-60" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 space-y-3 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <span className="block text-xs font-medium text-muted-foreground">
                  Діапазон ціни
                </span>
                <span className="block text-sm font-semibold tabular-nums text-foreground">
                  {popoverPricePreview}
                </span>
              </div>
              <div className="inline-flex shrink-0 rounded-md border p-0.5">
                {(["UAH", "USD"] as const).map((curr) => (
                  <Button
                    key={curr}
                    type="button"
                    size="xs"
                    variant={currency === curr ? "default" : "ghost"}
                    onClick={() => {
                      setSliderDraft(null);
                      setPriceDraft({ synced: `${curr}::`, min: "", max: "" });
                      setFilters({
                        currency: curr,
                        minPrice: undefined,
                        maxPrice: undefined,
                      });
                    }}
                    className="h-6 px-2.5 text-xs"
                  >
                    {curr === "UAH" ? "₴ UAH" : "$ USD"}
                  </Button>
                ))}
              </div>
            </div>

            <Slider
              min={0}
              max={sliderMax}
              step={sliderStep}
              value={activeSliderRange}
              onValueChange={(val) => {
                const arr = Array.isArray(val) ? val : [val];
                const rawA = arr[0] ?? 0;
                const rawB = arr[1] ?? sliderMax;
                const lo = Math.min(rawA, rawB);
                const hi = Math.max(rawA, rawB);
                setSliderDraft({ synced: syncedPriceKey, range: [lo, hi] });
                setPriceDraft({
                  synced: syncedPriceKey,
                  min: lo > 0 ? String(lo) : "",
                  max: hi < sliderMax ? String(hi) : "",
                });
              }}
              onValueCommitted={(val) => {
                const arr = Array.isArray(val) ? val : [val];
                const rawA = arr[0] ?? 0;
                const rawB = arr[1] ?? sliderMax;
                const lo = Math.min(rawA, rawB);
                const hi = Math.max(rawA, rawB);
                const nextMin = lo > 0 ? lo : undefined;
                const nextMax = hi < sliderMax ? hi : undefined;
                setSliderDraft(null);
                setPriceDraft({
                  synced: `${currency}:${nextMin ?? ""}:${nextMax ?? ""}`,
                  min: nextMin != null ? String(nextMin) : "",
                  max: nextMax != null ? String(nextMax) : "",
                });
                setFilters({ minPrice: nextMin, maxPrice: nextMax });
              }}
            />

            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label
                    htmlFor="filter-price-min"
                    className="text-[11px] text-muted-foreground"
                  >
                    Від ({currency === "USD" ? "$" : "₴"})
                  </label>
                  <Input
                    id="filter-price-min"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    placeholder="0"
                    value={minInputValue}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/-/g, "");
                      setSliderDraft(null);
                      setPriceDraft({
                        synced: syncedPriceKey,
                        min: raw,
                        max: maxInputValue,
                      });
                    }}
                    onBlur={() =>
                      commitPriceDraft(minInputValue, maxInputValue)
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        commitPriceDraft(minInputValue, maxInputValue);
                      }
                    }}
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="filter-price-max"
                    className="text-[11px] text-muted-foreground"
                  >
                    До ({currency === "USD" ? "$" : "₴"})
                  </label>
                  <Input
                    id="filter-price-max"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    placeholder={formatNumber(sliderMax)}
                    value={maxInputValue}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/-/g, "");
                      setSliderDraft(null);
                      setPriceDraft({
                        synced: syncedPriceKey,
                        min: minInputValue,
                        max: raw,
                      });
                    }}
                    onBlur={() =>
                      commitPriceDraft(minInputValue, maxInputValue)
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        commitPriceDraft(minInputValue, maxInputValue);
                      }
                    }}
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
              </div>
              {isDraftInverted && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Мінімальна ціна більша за максимальну — значення вирівняються
                  після підтвердження.
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {pricePresets.map((preset) => {
                const active =
                  filters.minPrice == null && filters.maxPrice === preset.max;
                return (
                  <Button
                    key={preset.max}
                    type="button"
                    size="xs"
                    variant={active ? "default" : "outline"}
                    onClick={() => {
                      const nextMax = active ? undefined : preset.max;
                      setSliderDraft(null);
                      setPriceDraft({
                        synced: `${currency}::${nextMax ?? ""}`,
                        min: "",
                        max: nextMax != null ? String(nextMax) : "",
                      });
                      setFilters({
                        minPrice: undefined,
                        maxPrice: nextMax,
                      });
                    }}
                  >
                    {preset.label}
                  </Button>
                );
              })}
            </div>

            {hasPriceFilter && (
              <Button
                variant="ghost"
                size="xs"
                className="w-full"
                onClick={() => {
                  setSliderDraft(null);
                  setPriceDraft({
                    synced: `${currency}::`,
                    min: "",
                    max: "",
                  });
                  setFilters({ minPrice: undefined, maxPrice: undefined });
                }}
              >
                Скинути ціну
              </Button>
            )}
          </PopoverContent>
        </Popover>

        {/* 5. Rooms Segmented Control */}
        <div className="inline-flex items-center rounded-lg border border-border/70 bg-muted/45 p-0.5">
          {ROOM_OPTIONS.map((opt) => {
            const active = selectedRooms.includes(opt.value);
            return (
              <Button
                key={opt.value}
                type="button"
                size="xs"
                variant={active ? "default" : "ghost"}
                onClick={() =>
                  setFilters({ rooms: toggleInArray(selectedRooms, opt.value) })
                }
                className={cn(
                  "h-7 rounded-md px-2.5 text-xs",
                  !active && "text-muted-foreground hover:text-foreground"
                )}
              >
                {opt.label}
              </Button>
            );
          })}
        </div>

        {/* 6. Right-aligned Sort + All Filters Drawer */}
        <div className="ml-auto flex items-center gap-2">
          <Select
            items={SORT_OPTIONS}
            value={filters.sort ?? "newest"}
            onValueChange={(val) =>
              setFilters({
                sort: (val as FlatFilters["sort"]) ?? "newest",
              })
            }
          >
            <SelectTrigger
              size="sm"
              className="h-8 w-[142px] text-xs sm:w-[156px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <SavedSearches
            filters={filters}
            activeFilterCount={activeFilterCount}
            onApplyPreset={(preset) => {
              setFilters({
                q: undefined,
                districts: [],
                streets: [],
                minPrice: undefined,
                maxPrice: undefined,
                currency: "UAH",
                rooms: [],
                sources: [],
                remonts: [],
                minScore: undefined,
                heating: "any",
                seller: "any",
                onlyDoubleBed: false,
                onlyBathtub: false,
                onlyInZone: false,
                hideScam: false,
                hideHidden: true,
                status: "all",
                sort: "newest",
                bounds: null,
                ...preset,
              });
            }}
          />

          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "h-8 gap-1.5",
                    activeFilterCount > 0 && ACTIVE_PILL
                  )}
                />
              }
            >
              <SlidersHorizontalIcon className="size-3.5" />
              <span>Усі фільтри</span>
              {activeFilterCount > 0 && (
                <Badge variant="default" className="h-4 px-1.5 text-[10px]">
                  {activeFilterCount}
                </Badge>
              )}
            </SheetTrigger>

            <SheetContent className="flex flex-col gap-0 overflow-hidden p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
              <SheetHeader className="border-b px-5 py-4 pr-12">
                <div className="flex flex-wrap items-center gap-2">
                  <SheetTitle>Усі фільтри</SheetTitle>
                  {activeFilterCount > 0 && (
                    <Badge
                      variant="secondary"
                      className="h-5 px-2 text-[11px] font-medium"
                    >
                      {formatActiveFiltersCount(activeFilterCount)}
                    </Badge>
                  )}
                </div>
                <SheetDescription className="tabular-nums">
                  {typeof totalCount === "number"
                    ? `Знайдено ${formatFlatsCount(totalCount)}`
                    : "Налаштуйте параметри пошуку"}
                </SheetDescription>
              </SheetHeader>

              <div className="flex-1 space-y-3 overflow-y-auto bg-muted/15 p-4">
                {/* Seller */}
                <section className="space-y-2.5 rounded-xl border border-border/70 bg-card p-3.5">
                  <span className="block text-xs font-medium text-muted-foreground">
                    Продавець
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SELLER_OPTIONS.map((opt) => (
                      <Button
                        key={opt.value}
                        type="button"
                        size="sm"
                        variant={
                          (filters.seller ?? "any") === opt.value
                            ? "default"
                            : "outline"
                        }
                        onClick={() => setFilters({ seller: opt.value })}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </section>

                {/* Sources */}
                <section className="space-y-2.5 rounded-xl border border-border/70 bg-card p-3.5">
                  <span className="block text-xs font-medium text-muted-foreground">
                    Джерело
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {SOURCE_OPTIONS.map((src) => {
                      const checked = (filters.sources ?? []).includes(
                        src.value
                      );
                      return (
                        <label
                          key={src.value}
                          className={cn(
                            "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors hover:bg-muted/50",
                            checked && "border-foreground/30 bg-foreground/5"
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() =>
                              setFilters({
                                sources: toggleInArray(
                                  filters.sources,
                                  src.value
                                ),
                              })
                            }
                          />
                          <SourceLogo source={src.value} className="h-4 w-4" />
                          <span className="font-medium">{src.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </section>

                {/* Min AI Score */}
                <section className="space-y-2.5 rounded-xl border border-border/70 bg-card p-3.5">
                  <span className="block text-xs font-medium text-muted-foreground">
                    Мінімальний AI рейтинг
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { label: "Будь-який", val: undefined },
                      { label: "3+", val: 3 },
                      { label: "4+", val: 4 },
                      { label: "5", val: 5 },
                    ].map((opt) => (
                      <Button
                        key={opt.label}
                        type="button"
                        size="sm"
                        variant={
                          filters.minScore === opt.val ? "default" : "outline"
                        }
                        onClick={() => setFilters({ minScore: opt.val })}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </section>

                {/* Remont */}
                <section className="space-y-2.5 rounded-xl border border-border/70 bg-card p-3.5">
                  <span className="block text-xs font-medium text-muted-foreground">
                    Стан / Ремонт
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {REMONT_OPTIONS.map((rem) => {
                      const checked = (filters.remonts ?? []).includes(
                        rem.value
                      );
                      return (
                        <label
                          key={rem.value}
                          className={cn(
                            "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-muted/50",
                            checked && "border-foreground/30 bg-foreground/5"
                          )}
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() =>
                              setFilters({
                                remonts: toggleInArray(
                                  filters.remonts,
                                  rem.value
                                ),
                              })
                            }
                          />
                          <span>{rem.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </section>

                {/* Heating */}
                <section className="space-y-2.5 rounded-xl border border-border/70 bg-card p-3.5">
                  <span className="block text-xs font-medium text-muted-foreground">
                    Опалення
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {HEATING_OPTIONS.map((opt) => (
                      <Button
                        key={opt.value}
                        type="button"
                        size="sm"
                        variant={
                          (filters.heating ?? "any") === opt.value
                            ? "default"
                            : "outline"
                        }
                        onClick={() => setFilters({ heating: opt.value })}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </section>

                {/* Amenities & Visibility */}
                <section className="space-y-1 rounded-xl border border-border/70 bg-card p-3.5">
                  <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Зручності та показ
                  </span>

                  <div className="divide-y divide-border/50">
                    <label className="flex cursor-pointer items-center justify-between gap-3 py-2 text-sm">
                      <span>Двоспальне ліжко</span>
                      <Switch
                        checked={Boolean(filters.onlyDoubleBed)}
                        onCheckedChange={(checked) =>
                          setFilters({ onlyDoubleBed: checked })
                        }
                      />
                    </label>

                    <label className="flex cursor-pointer items-center justify-between gap-3 py-2 text-sm">
                      <span>Лише з ванною (без душу)</span>
                      <Switch
                        checked={Boolean(filters.onlyBathtub)}
                        onCheckedChange={(checked) =>
                          setFilters({ onlyBathtub: checked })
                        }
                      />
                    </label>

                    <label className="flex cursor-pointer items-center justify-between gap-3 py-2 text-sm">
                      <span>Лише в межах зони пошуку</span>
                      <Switch
                        checked={Boolean(filters.onlyInZone)}
                        onCheckedChange={(checked) =>
                          setFilters({ onlyInZone: checked })
                        }
                      />
                    </label>

                    <label className="flex cursor-pointer items-center justify-between gap-3 py-2 text-sm">
                      <span>Без шахраїв (приховувати підозрілі)</span>
                      <Switch
                        checked={Boolean(filters.hideScam)}
                        onCheckedChange={(checked) =>
                          setFilters({ hideScam: checked })
                        }
                      />
                    </label>

                    <label className="flex cursor-pointer items-center justify-between gap-3 pt-2 pb-0.5 text-sm">
                      <span>Приховувати приховані</span>
                      <Switch
                        checked={filters.hideHidden ?? true}
                        onCheckedChange={(checked) =>
                          setFilters({ hideHidden: checked })
                        }
                      />
                    </label>
                  </div>
                </section>

                {/* Status */}
                <section className="space-y-2.5 rounded-xl border border-border/70 bg-card p-3.5">
                  <span className="block text-xs font-medium text-muted-foreground">
                    Статус оголошення
                  </span>
                  <Select
                    items={STATUS_OPTIONS}
                    value={filters.status ?? "all"}
                    onValueChange={(val) =>
                      setFilters({
                        status: (val as FlatStatus | "all") ?? "all",
                      })
                    }
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUS_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </section>
              </div>

              <SheetFooter className="border-t bg-popover p-4">
                <div className="flex w-full items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={activeFilterCount === 0}
                    className="flex-1 gap-1.5"
                    onClick={handleResetAll}
                  >
                    <RotateCcwIcon className="size-3.5" />
                    <span>
                      Скинути
                      {activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                    </span>
                  </Button>
                  <Button
                    type="button"
                    className="flex-1 tabular-nums"
                    onClick={() => setSheetOpen(false)}
                  >
                    {typeof totalCount === "number"
                      ? `Показати ${formatFlatsCountAccusative(totalCount)}`
                      : "Показати"}
                  </Button>
                </div>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {/* Secondary Strip: Horizontal scroll on narrow viewports, clean wrap on desktop */}
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
        <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto py-0.5 lg:flex-wrap lg:overflow-visible">
          <button
            type="button"
            aria-pressed={Boolean(filters.onlyInZone)}
            onClick={() => setFilters({ onlyInZone: !filters.onlyInZone })}
            className={cn(
              QUICK_PILL_BASE,
              filters.onlyInZone ? QUICK_PILL_ACTIVE : QUICK_PILL_INACTIVE
            )}
          >
            У зоні
          </button>
          <button
            type="button"
            aria-pressed={filters.seller === "owner"}
            onClick={() =>
              setFilters({
                seller: filters.seller === "owner" ? "any" : "owner",
              })
            }
            className={cn(
              QUICK_PILL_BASE,
              filters.seller === "owner"
                ? QUICK_PILL_ACTIVE
                : QUICK_PILL_INACTIVE
            )}
          >
            Власник
          </button>
          <button
            type="button"
            aria-pressed={filters.minScore === 4}
            onClick={() =>
              setFilters({
                minScore: filters.minScore === 4 ? undefined : 4,
              })
            }
            className={cn(
              QUICK_PILL_BASE,
              filters.minScore === 4 ? QUICK_PILL_ACTIVE : QUICK_PILL_INACTIVE
            )}
          >
            AI 4+
          </button>
          <button
            type="button"
            aria-pressed={Boolean(filters.hideScam)}
            onClick={() => setFilters({ hideScam: !filters.hideScam })}
            className={cn(
              QUICK_PILL_BASE,
              filters.hideScam ? QUICK_PILL_ACTIVE : QUICK_PILL_INACTIVE
            )}
          >
            Без шахраїв
          </button>
          <button
            type="button"
            aria-pressed={Boolean(filters.onlyBathtub)}
            onClick={() => setFilters({ onlyBathtub: !filters.onlyBathtub })}
            className={cn(
              QUICK_PILL_BASE,
              filters.onlyBathtub ? QUICK_PILL_ACTIVE : QUICK_PILL_INACTIVE
            )}
          >
            Ванна
          </button>
          <button
            type="button"
            aria-pressed={Boolean(filters.onlyDoubleBed)}
            onClick={() =>
              setFilters({ onlyDoubleBed: !filters.onlyDoubleBed })
            }
            className={cn(
              QUICK_PILL_BASE,
              filters.onlyDoubleBed ? QUICK_PILL_ACTIVE : QUICK_PILL_INACTIVE
            )}
          >
            2-сп. ліжко
          </button>

          {extraChips.length > 0 && (
            <Separator orientation="vertical" className="mx-0.5 h-4 shrink-0" />
          )}

          {extraChips.map((chip) => (
            <Badge
              key={chip.key}
              variant="secondary"
              className="h-7 shrink-0 gap-1 rounded-full pr-1.5 text-[11px] font-normal whitespace-nowrap"
            >
              <span>{chip.label}</span>
              <button
                type="button"
                onClick={chip.onRemove}
                className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                aria-label={`Видалити фільтр ${chip.label}`}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={handleResetAll}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <RotateCcwIcon className="size-3" />
              Скинути ({activeFilterCount})
            </button>
          )}
        </div>

        {(typeof totalCount === "number" || analysisHref || onViewModeChange) && (
          <div className="flex shrink-0 items-center justify-between gap-2.5 text-xs text-muted-foreground sm:justify-end">
            <span className="tabular-nums">
              {isLoading
                ? "Оновлення..."
                : formatFlatsCount(totalCount ?? 0)}
            </span>
            {analysisHref && (
              <Link
                href={analysisHref}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-foreground/80 transition-colors hover:bg-muted hover:text-foreground"
              >
                <BarChart3Icon className="size-3.5" />
                <span>Аналіз</span>
              </Link>
            )}
            {onViewModeChange && viewMode && (
              <div
                role="group"
                aria-label="Режим відображення"
                className="hidden items-center rounded-lg border border-border/70 bg-muted/45 p-0.5 lg:inline-flex"
              >
                {(
                  [
                    { value: "list", label: "Тільки список", Icon: LayoutGridIcon },
                    { value: "split", label: "Список і карта", Icon: Columns2Icon },
                    { value: "map", label: "Широка карта", Icon: MapIcon },
                  ] as const
                ).map(({ value, label, Icon }) => {
                  const active = viewMode === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      title={label}
                      aria-label={label}
                      aria-pressed={active}
                      onClick={() => onViewModeChange(value)}
                      className={cn(
                        "inline-flex h-6 w-7 cursor-pointer items-center justify-center rounded-md transition-colors",
                        active
                          ? "bg-card text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Icon className="size-3.5" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
