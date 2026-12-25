"use client";

import * as React from "react";
import { Bookmark, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/components/toast-provider";
import type { FlatFilters } from "@/types/flat";

const STORAGE_KEY = "flats-saved-searches-v1";

interface SavedSearchItem {
  id: string;
  name: string;
  filters: Partial<FlatFilters>;
}

const BUILTIN_PRESETS: SavedSearchItem[] = [
  {
    id: "builtin-owner-20k",
    name: "Власники до 20 000 ₴",
    filters: {
      seller: "owner",
      currency: "UAH",
      maxPrice: 20000,
      hideScam: true,
    },
  },
  {
    id: "builtin-in-zone",
    name: "У зоні пошуку",
    filters: { onlyInZone: true },
  },
  {
    id: "builtin-top-4",
    name: "Топ бал 4+ без шахраїв",
    filters: { minScore: 4, hideScam: true },
  },
  {
    id: "builtin-1k-500",
    name: "1-кімнатні до $500",
    filters: { rooms: [1], currency: "USD", maxPrice: 500 },
  },
];

function readSavedSearches(): SavedSearchItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedSearchItem =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        typeof item.filters === "object" &&
        item.filters !== null
    );
  } catch {
    return [];
  }
}

function writeSavedSearches(items: SavedSearchItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function cleanFiltersForSave(filters: FlatFilters): Partial<FlatFilters> {
  const out: Partial<FlatFilters> = {};
  if (filters.q?.trim()) out.q = filters.q.trim();
  if (filters.districts?.length) out.districts = [...filters.districts];
  if (filters.streets?.length) out.streets = [...filters.streets];
  if (filters.minPrice != null) out.minPrice = filters.minPrice;
  if (filters.maxPrice != null) out.maxPrice = filters.maxPrice;
  if (filters.currency && filters.currency !== "UAH") {
    out.currency = filters.currency;
  }
  if (filters.rooms?.length) out.rooms = [...filters.rooms];
  if (filters.sources?.length) out.sources = [...filters.sources];
  if (filters.remonts?.length) out.remonts = [...filters.remonts];
  if (filters.minScore != null) out.minScore = filters.minScore;
  if (filters.heating && filters.heating !== "any") out.heating = filters.heating;
  if (filters.seller && filters.seller !== "any") out.seller = filters.seller;
  if (filters.onlyDoubleBed) out.onlyDoubleBed = true;
  if (filters.onlyBathtub) out.onlyBathtub = true;
  if (filters.onlyInZone) out.onlyInZone = true;
  if (filters.hideScam) out.hideScam = true;
  if (filters.hideHidden === false) out.hideHidden = false;
  if (filters.status && filters.status !== "all") out.status = filters.status;
  if (filters.sort && filters.sort !== "newest") out.sort = filters.sort;
  return out;
}

interface SavedSearchesProps {
  filters: FlatFilters;
  activeFilterCount: number;
  onApplyPreset: (preset: Partial<FlatFilters>) => void;
}

export function SavedSearches({
  filters,
  activeFilterCount,
  onApplyPreset,
}: SavedSearchesProps) {
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [customItems, setCustomItems] = React.useState<SavedSearchItem[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [draftName, setDraftName] = React.useState("");

  const handleOpenChange = (next: boolean) => {
    if (next && !loaded) {
      setCustomItems(readSavedSearches());
      setLoaded(true);
    }
    setOpen(next);
  };

  const handleSaveCurrent = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    const item: SavedSearchItem = {
      id: `custom-${Date.now()}`,
      name: trimmed.slice(0, 48),
      filters: cleanFiltersForSave(filters),
    };
    const next = [item, ...customItems].slice(0, 12);
    setCustomItems(next);
    writeSavedSearches(next);
    setDraftName("");
    toast({
      tone: "success",
      title: `Підбірку «${item.name}» збережено`,
    });
  };

  const handleDelete = (id: string) => {
    const next = customItems.filter((item) => item.id !== id);
    setCustomItems(next);
    writeSavedSearches(next);
  };

  const applyItem = (item: SavedSearchItem) => {
    onApplyPreset(item.filters);
    setOpen(false);
    toast({
      title: `Застосовано: ${item.name}`,
      durationMs: 2500,
    });
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5"
            title="Швидкі та збережені підбірки фільтрів"
          />
        }
      >
        <Bookmark className="size-3.5" />
        <span className="hidden xl:inline">Підбірки</span>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-76 space-y-2.5 p-2.5">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 px-1.5 text-[11px] font-medium text-muted-foreground">
            <Sparkles className="h-3 w-3" />
            <span>Швидкі підбірки</span>
          </div>
          <div className="space-y-0.5">
            {BUILTIN_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyItem(preset)}
                className="flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <span className="truncate">{preset.name}</span>
              </button>
            ))}
          </div>
        </div>

        {customItems.length > 0 && (
          <>
            <Separator />
            <div className="space-y-1">
              <div className="px-1.5 text-[11px] font-medium text-muted-foreground">
                Мої збережені ({customItems.length})
              </div>
              <div className="max-h-40 space-y-0.5 overflow-y-auto">
                {customItems.map((item) => (
                  <div
                    key={item.id}
                    className="group flex items-center gap-1 rounded-md px-1 hover:bg-muted"
                  >
                    <button
                      type="button"
                      onClick={() => applyItem(item)}
                      className="min-w-0 flex-1 cursor-pointer truncate px-1 py-1.5 text-left text-xs font-medium text-foreground"
                    >
                      {item.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Видалити підбірку ${item.name}`}
                      onClick={() => handleDelete(item.id)}
                      className="cursor-pointer rounded p-1 text-muted-foreground opacity-60 transition-opacity hover:text-destructive group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        <Separator />

        <form onSubmit={handleSaveCurrent} className="space-y-1.5">
          <div className="px-1 text-[11px] text-muted-foreground">
            {activeFilterCount > 0
              ? `Зберегти поточний пошук (${activeFilterCount} фільтр.)`
              : "Оберіть фільтри, щоб зберегти власну підбірку"}
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              disabled={activeFilterCount === 0}
              placeholder="Назва, напр. Сихів 2к..."
              maxLength={48}
              className="h-7 flex-1 text-xs"
            />
            <Button
              type="submit"
              size="xs"
              disabled={activeFilterCount === 0 || !draftName.trim()}
              className="h-7 gap-1 px-2"
            >
              <Plus className="h-3 w-3" />
              Зберегти
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
