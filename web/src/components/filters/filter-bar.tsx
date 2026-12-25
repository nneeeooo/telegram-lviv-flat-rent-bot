"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BarChart3Icon,
  ChevronDownIcon,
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
import {
  LVIV_DISTRICTS,
  type FlatFilters,
  type FlatSource,
  type FlatStatus,
  type Heating,
  type Remont,
  type StreetStat,
} from "@/types/flat";

export interface FilterBarProps {
  filters: FlatFilters;
  setFilters: (patch: Partial<FlatFilters>) => void;
  resetFilters: () => void;
  activeFilterCount: number;
  totalCount?: number;
  isLoading?: boolean;
  analysisHref?: string;
  streets?: StreetStat[];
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
  { label: "до 15к", max: 15000 },
  { label: "до 20к", max: 20000 },
  { label: "до 25к", max: 25000 },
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

const ACTIVE_PILL =
  "border-foreground/30 bg-foreground/8 text-foreground hover:bg-foreground/12";

const QUICK_PILL_BASE =
  "inline-flex h-7 cursor-pointer items-center rounded-full px-2.5 text-[11px] font-medium transition-colors";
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
}: FilterBarProps) {
  const [districtsOpen, setDistrictsOpen] = useState(false);
  const [streetsOpen, setStreetsOpen] = useState(false);
  const [priceOpen, setPriceOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState<{
    synced: string;
    value: string;
  }>({ synced: filters.q ?? "", value: filters.q ?? "" });

  const searchValue =
    searchDraft.synced === (filters.q ?? "")
      ? searchDraft.value
      : (filters.q ?? "");

  useEffect(() => {
    const trimmed = searchValue.trim();
    const current = (filters.q ?? "").trim();
    if (trimmed === current) return;
    const t = setTimeout(() => {
      setFilters({ q: trimmed || undefined });
    }, 250);
    return () => clearTimeout(t);
  }, [searchValue, filters.q, setFilters]);

  const sourceStreets = useMemo(
    () =>
      liveStreets && liveStreets.length > 0
        ? liveStreets
        : ALL_STREETS.map((s) => ({
            name: s.name,
            shortName: s.shortName,
            tier: s.tier,
            count: 0,
          })),
    [liveStreets]
  );

  const listedStreets = useMemo(
    () => sourceStreets.filter((s) => s.tier === "listed"),
    [sourceStreets]
  );
  const adjacentStreets = useMemo(
    () => sourceStreets.filter((s) => s.tier === "adjacent"),
    [sourceStreets]
  );

  const selectedDistricts = useMemo(
    () => filters.districts ?? [],
    [filters.districts]
  );
  const selectedStreets = useMemo(
    () => (filters.streets ?? []).map((s) => shortStreetName(s)),
    [filters.streets]
  );
  const selectedRooms = useMemo(() => filters.rooms ?? [], [filters.rooms]);
  const currency = filters.currency ?? "UAH";
  const sliderMax = currency === "USD" ? 1000 : 40000;
  const sliderStep = currency === "USD" ? 25 : 500;

  const priceLabel = useMemo(() => {
    const { minPrice, maxPrice } = filters;
    const unit = currency === "USD" ? "$" : "₴";
    if (minPrice != null && maxPrice != null) {
      return `${minPrice}–${maxPrice} ${unit}`;
    }
    if (minPrice != null) {
      return `від ${minPrice} ${unit}`;
    }
    if (maxPrice != null) {
      return `до ${maxPrice} ${unit}`;
    }
    return `Ціна (${unit})`;
  }, [filters, currency]);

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
    selectedStreets,
    hasPriceFilter,
    priceLabel,
    selectedRooms,
    filters,
    setFilters,
  ]);

  const pricePresets = currency === "USD" ? USD_PRESETS : UAH_PRESETS;

  return (
    <div className="space-y-2">
      {/* Primary Bar: 5 core controls + Sort & All Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {/* 1. Debounced Search */}
        <div className="relative min-w-[180px] flex-1 sm:max-w-[240px]">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchValue}
            onChange={(e) =>
              setSearchDraft({ synced: filters.q ?? "", value: e.target.value })
            }
            placeholder="Вулиця, ЖК, ключове слово..."
            className="h-8 rounded-lg border-border/70 bg-muted/45 pr-7 pl-8 text-xs focus-visible:bg-card sm:text-sm"
          />
          {searchValue && (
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
              {selectedStreets.length === 1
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
          <PopoverContent align="start" className="w-80 p-0">
            {selectedStreets.length > 0 && (
              <div className="flex flex-wrap gap-1 border-b bg-muted/30 p-2">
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
                <CommandGroup heading="Основний список">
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
                        className="flex items-center justify-between"
                      >
                        <span className="truncate">{street.shortName}</span>
                        {street.count > 0 && (
                          <span className="ml-2 text-[11px] text-muted-foreground">
                            {street.count}
                          </span>
                        )}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
                <CommandGroup heading="Прилеглі">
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
                        className="flex items-center justify-between"
                      >
                        <span className="truncate">{street.shortName}</span>
                        {street.count > 0 && (
                          <span className="ml-2 text-[11px] text-muted-foreground">
                            {street.count}
                          </span>
                        )}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
            {selectedStreets.length > 0 && (
              <div className="border-t p-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  className="w-full justify-center"
                  onClick={() => setFilters({ streets: [] })}
                >
                  Очистити вулиці ({selectedStreets.length})
                </Button>
              </div>
            )}
          </PopoverContent>
        </Popover>

        {/* 3. Price Popover with Dual-Thumb Slider */}
        <Popover open={priceOpen} onOpenChange={setPriceOpen}>
          <PopoverTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className={cn("h-8 gap-1.5", hasPriceFilter && ACTIVE_PILL)}
              />
            }
          >
            <span>{priceLabel}</span>
            <ChevronDownIcon className="size-3.5 opacity-60" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 space-y-3 p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Діапазон ціни
              </span>
              <div className="inline-flex rounded-md border p-0.5">
                {(["UAH", "USD"] as const).map((curr) => (
                  <Button
                    key={curr}
                    type="button"
                    size="xs"
                    variant={currency === curr ? "default" : "ghost"}
                    onClick={() =>
                      setFilters({
                        currency: curr,
                        minPrice: undefined,
                        maxPrice: undefined,
                      })
                    }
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
              value={[
                filters.minPrice ?? 0,
                Math.min(filters.maxPrice ?? sliderMax, sliderMax),
              ]}
              onValueChange={(val) => {
                const arr = Array.isArray(val) ? val : [val];
                const min = arr[0] ?? 0;
                const max = arr[1] ?? sliderMax;
                setFilters({
                  minPrice: min > 0 ? min : undefined,
                  maxPrice: max < sliderMax ? max : undefined,
                });
              }}
            />

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">Від</label>
                <Input
                  type="number"
                  min={0}
                  placeholder="0"
                  value={filters.minPrice ?? ""}
                  onChange={(e) =>
                    setFilters({
                      minPrice: e.target.value
                        ? Number(e.target.value)
                        : undefined,
                    })
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-muted-foreground">До</label>
                <Input
                  type="number"
                  min={0}
                  placeholder={String(sliderMax)}
                  value={filters.maxPrice ?? ""}
                  onChange={(e) =>
                    setFilters({
                      maxPrice: e.target.value
                        ? Number(e.target.value)
                        : undefined,
                    })
                  }
                  className="h-8 text-xs"
                />
              </div>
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
                    onClick={() =>
                      setFilters({
                        minPrice: undefined,
                        maxPrice: active ? undefined : preset.max,
                      })
                    }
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
                onClick={() =>
                  setFilters({ minPrice: undefined, maxPrice: undefined })
                }
              >
                Скинути ціну
              </Button>
            )}
          </PopoverContent>
        </Popover>

        {/* 4. Rooms Segmented Control */}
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

        {/* 5. Right-aligned Sort + All Filters Drawer */}
        <div className="ml-auto flex items-center gap-2">
          <Select
            value={filters.sort ?? "newest"}
            onValueChange={(val) =>
              setFilters({
                sort: (val as FlatFilters["sort"]) ?? "newest",
              })
            }
          >
            <SelectTrigger size="sm" className="h-8 w-[150px] text-xs">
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

          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  className={cn("h-8 gap-1.5", activeFilterCount > 0 && ACTIVE_PILL)}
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

            <SheetContent className="flex flex-col gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
              <SheetHeader className="border-b px-5 py-3.5">
                <SheetTitle>Усі фільтри</SheetTitle>
                <SheetDescription>
                  {typeof totalCount === "number"
                    ? `Знайдено: ${totalCount}`
                    : "Налаштуйте параметри пошуку"}
                </SheetDescription>
              </SheetHeader>

              <div className="flex-1 space-y-5 overflow-y-auto p-5">
                {/* Sources */}
                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Джерело
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {SOURCE_OPTIONS.map((src) => {
                      const checked = (filters.sources ?? []).includes(src.value);
                      return (
                        <label
                          key={src.value}
                          className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm hover:bg-muted/50"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() =>
                              setFilters({
                                sources: toggleInArray(filters.sources, src.value),
                              })
                            }
                          />
                          <SourceLogo source={src.value} className="h-4 w-4" />
                          <span className="font-medium">{src.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <Separator />

                {/* Min AI Score */}
                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Мінімальний AI рейтинг
                  </span>
                  <div className="flex flex-wrap gap-1.5">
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
                        variant={filters.minScore === opt.val ? "default" : "outline"}
                        onClick={() => setFilters({ minScore: opt.val })}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <Separator />

                {/* Remont */}
                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Стан / Ремонт
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {REMONT_OPTIONS.map((rem) => {
                      const checked = (filters.remonts ?? []).includes(rem.value);
                      return (
                        <label
                          key={rem.value}
                          className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted/50"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() =>
                              setFilters({
                                remonts: toggleInArray(filters.remonts, rem.value),
                              })
                            }
                          />
                          <span>{rem.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <Separator />

                {/* Heating */}
                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Опалення
                  </span>
                  <div className="flex flex-wrap gap-1.5">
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
                </div>

                <Separator />

                {/* Amenities & Visibility */}
                <div className="space-y-3">
                  <span className="text-xs font-medium text-muted-foreground">
                    Зручності та показ
                  </span>

                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>Двоспальне ліжко</span>
                    <Switch
                      checked={Boolean(filters.onlyDoubleBed)}
                      onCheckedChange={(checked) =>
                        setFilters({ onlyDoubleBed: checked })
                      }
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>Лише з ванною (без душу)</span>
                    <Switch
                      checked={Boolean(filters.onlyBathtub)}
                      onCheckedChange={(checked) =>
                        setFilters({ onlyBathtub: checked })
                      }
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>Лише в межах зони пошуку</span>
                    <Switch
                      checked={Boolean(filters.onlyInZone)}
                      onCheckedChange={(checked) =>
                        setFilters({ onlyInZone: checked })
                      }
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>Приховувати приховані</span>
                    <Switch
                      checked={filters.hideHidden ?? true}
                      onCheckedChange={(checked) =>
                        setFilters({ hideHidden: checked })
                      }
                    />
                  </label>
                </div>

                <Separator />

                {/* Status */}
                <div className="space-y-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Статус
                  </span>
                  <Select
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
                </div>
              </div>

              <SheetFooter className="border-t p-4">
                <div className="flex w-full items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1 gap-1.5"
                    onClick={resetFilters}
                  >
                    <RotateCcwIcon className="size-3.5" />
                    <span>Скинути</span>
                  </Button>
                  <Button
                    type="button"
                    className="flex-1"
                    onClick={() => setSheetOpen(false)}
                  >
                    Показати {typeof totalCount === "number" ? `(${totalCount})` : ""}
                  </Button>
                </div>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {/* Secondary Strip: Soft Quick Pills + Active Chips + Count */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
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
            onClick={() =>
              setFilters({
                seller: filters.seller === "owner" ? "any" : "owner",
              })
            }
            className={cn(
              QUICK_PILL_BASE,
              filters.seller === "owner" ? QUICK_PILL_ACTIVE : QUICK_PILL_INACTIVE
            )}
          >
            Власник
          </button>
          <button
            type="button"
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
            onClick={() => setFilters({ onlyDoubleBed: !filters.onlyDoubleBed })}
            className={cn(
              QUICK_PILL_BASE,
              filters.onlyDoubleBed ? QUICK_PILL_ACTIVE : QUICK_PILL_INACTIVE
            )}
          >
            2-сп. ліжко
          </button>

          {extraChips.length > 0 && (
            <Separator orientation="vertical" className="mx-0.5 h-4" />
          )}

          {extraChips.map((chip) => (
            <Badge
              key={chip.key}
              variant="secondary"
              className="h-7 gap-1 rounded-full pr-1.5 text-[11px] font-normal"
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
              onClick={resetFilters}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <RotateCcwIcon className="size-3" />
              Скинути ({activeFilterCount})
            </button>
          )}
        </div>

        {(typeof totalCount === "number" || analysisHref) && (
          <div className="flex shrink-0 items-center gap-2.5 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {isLoading ? "Оновлення..." : `Знайдено: ${totalCount ?? 0}`}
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
          </div>
        )}
      </div>
    </div>
  );
}
