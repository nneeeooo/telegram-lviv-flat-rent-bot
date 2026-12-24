"use client";

import { useMemo, useState } from "react";
import {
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
import { Switch } from "@/components/ui/switch";
import { ALL_STREETS, shortStreetName } from "@/lib/streets";
import { cn } from "@/lib/utils";
import { SourceLogo } from "@/components/flats/source-badge";
import type {
  FlatFilters,
  FlatSource,
  FlatStatus,
  Heating,
  Remont,
  StreetStat,
} from "@/types/flat";

export interface FilterBarProps {
  filters: FlatFilters;
  setFilters: (patch: Partial<FlatFilters>) => void;
  resetFilters: () => void;
  activeFilterCount: number;
  totalCount?: number;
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

const ACTIVE_PILL =
  "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15";

export function FilterBar({
  filters,
  setFilters,
  resetFilters,
  activeFilterCount,
  totalCount,
  streets: liveStreets,
}: FilterBarProps) {
  const [streetsOpen, setStreetsOpen] = useState(false);
  const [priceOpen, setPriceOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const sourceStreets = useMemo(
    () =>
      liveStreets && liveStreets.length > 0
        ? liveStreets
        : ALL_STREETS.map((s) => ({
            name: s.name,
            shortName: s.shortName,
            tier: s.tier,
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

  const selectedStreets = useMemo(
    () => (filters.streets ?? []).map((s) => shortStreetName(s)),
    [filters.streets]
  );
  const selectedRooms = useMemo(() => filters.rooms ?? [], [filters.rooms]);
  const currency = filters.currency ?? "UAH";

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

  const activeChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];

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

    if (filters.minScore != null) {
      chips.push({
        key: "minScore",
        label: `Рейтинг ${filters.minScore}+`,
        onRemove: () => setFilters({ minScore: undefined }),
      });
    }

    if (filters.seller === "owner") {
      chips.push({
        key: "owner",
        label: "Лише власник",
        onRemove: () => setFilters({ seller: "any" }),
      });
    }

    if (filters.hideScam) {
      chips.push({
        key: "noScam",
        label: "Без шахраїв",
        onRemove: () => setFilters({ hideScam: false }),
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

    if (filters.onlyDoubleBed) {
      chips.push({
        key: "bed",
        label: "Двоспальне ліжко",
        onRemove: () => setFilters({ onlyDoubleBed: false }),
      });
    }

    if (filters.onlyBathtub) {
      chips.push({
        key: "bath",
        label: "Лише ванна",
        onRemove: () => setFilters({ onlyBathtub: false }),
      });
    }

    if (filters.onlyInZone) {
      chips.push({
        key: "inZone",
        label: "Лише у зоні",
        onRemove: () => setFilters({ onlyInZone: false }),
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
        label: "Обрана область карти",
        onRemove: () => setFilters({ bounds: null }),
      });
    }

    return chips;
  }, [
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
      <div className="flex flex-wrap items-center gap-2">
        {/* Search */}
        <div className="relative min-w-[170px] flex-1 sm:max-w-[230px]">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={filters.q ?? ""}
            onChange={(e) => setFilters({ q: e.target.value })}
            placeholder="Пошук вулиці, ЖК, опису..."
            className="h-8 pr-7 pl-8 text-xs sm:text-sm"
          />
          {filters.q && (
            <button
              type="button"
              onClick={() => setFilters({ q: "" })}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Очистити пошук"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
        </div>

        {/* Streets Combobox (stores shortName so it syncs with map clicks) */}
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
          <PopoverContent align="start" className="w-72 p-0">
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
                      >
                        <span className="truncate">{street.shortName}</span>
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
                      >
                        <span className="truncate">{street.shortName}</span>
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

        {/* Price Popover */}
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
          <PopoverContent align="start" className="w-72 space-y-3 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Валюта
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
                  placeholder={currency === "USD" ? "650" : "25000"}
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

        {/* Rooms Quick Toggle */}
        <div className="inline-flex items-center rounded-md border bg-background p-0.5">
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
                className="h-7 px-2.5 text-xs"
              >
                {opt.label}
              </Button>
            );
          })}
        </div>

        {/* Min Score */}
        <Select
          value={filters.minScore != null ? String(filters.minScore) : "any"}
          onValueChange={(val) =>
            setFilters({
              minScore: !val || val === "any" ? undefined : Number(val),
            })
          }
        >
          <SelectTrigger
            size="sm"
            className={cn("h-8 w-[122px] text-xs", filters.minScore != null && ACTIVE_PILL)}
          >
            <SelectValue placeholder="Рейтинг AI" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Будь-який AI</SelectItem>
            <SelectItem value="3">Рейтинг 3+</SelectItem>
            <SelectItem value="4">Рейтинг 4+</SelectItem>
            <SelectItem value="5">Рейтинг 5</SelectItem>
          </SelectContent>
        </Select>

        {/* Quick Toggles */}
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            setFilters({
              seller: filters.seller === "owner" ? "any" : "owner",
            })
          }
          className={cn("h-8 text-xs", filters.seller === "owner" && ACTIVE_PILL)}
        >
          Власник
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setFilters({ hideScam: !filters.hideScam })}
          className={cn("h-8 text-xs", filters.hideScam && ACTIVE_PILL)}
        >
          Без шахраїв
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setFilters({ onlyInZone: !filters.onlyInZone })}
          className={cn("h-8 text-xs", filters.onlyInZone && ACTIVE_PILL)}
        >
          У зоні
        </Button>

        {/* Top-level Sort */}
        <Select
          value={filters.sort ?? "newest"}
          onValueChange={(val) =>
            setFilters({
              sort: (val as FlatFilters["sort"]) ?? "newest",
            })
          }
        >
          <SelectTrigger size="sm" className="h-8 w-[155px] text-xs">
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

        {/* All Filters Sheet */}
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
            <span>Ще фільтри</span>
            {activeFilterCount > 0 && (
              <Badge variant="default" className="h-4 px-1.5 text-[10px]">
                {activeFilterCount}
              </Badge>
            )}
          </SheetTrigger>

          <SheetContent className="flex flex-col gap-0 overflow-y-auto p-0 sm:max-w-md">
            <SheetHeader className="border-b px-4 py-3">
              <SheetTitle>Усі фільтри</SheetTitle>
              <SheetDescription>
                {typeof totalCount === "number"
                  ? `Знайдено: ${totalCount}`
                  : "Налаштуйте параметри пошуку"}
              </SheetDescription>
            </SheetHeader>

            <div className="flex-1 space-y-5 overflow-y-auto p-4">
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
                        className="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-sm hover:bg-muted/50"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() =>
                            setFilters({
                              sources: toggleInArray(filters.sources, src.value),
                            })
                          }
                        />
                        <SourceLogo source={src.value} className="h-3.5" />
                        <span>{src.label}</span>
                      </label>
                    );
                  })}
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
                        className="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-sm hover:bg-muted/50"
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

        {/* Clear All */}
        {activeFilterCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={resetFilters}
            className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <RotateCcwIcon className="size-3.5" />
            <span>Скинути</span>
          </Button>
        )}
      </div>

      {/* Active filter chips */}
      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {activeChips.map((chip) => (
            <Badge
              key={chip.key}
              variant="secondary"
              className="gap-1 pr-1 text-xs font-normal"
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
        </div>
      )}
    </div>
  );
}
