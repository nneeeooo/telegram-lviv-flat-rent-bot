"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  Heart,
  Home,
  MapPin,
  Phone,
  PhoneCall,
  RotateCcw,
  Save,
  Search,
  StickyNote,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { GeminiBadge } from "@/components/flats/gemini-badge";
import { SourceLogo } from "@/components/flats/source-badge";
import {
  HEATING_LABELS,
  REMONT_LABELS,
  SELLER_LABELS,
  formatBathtubStatus,
  formatBedStatus,
  formatMoney,
  getCardThumbUrl,
  getScoreMeta,
  getSourceLabel,
  isGeminiChecked,
} from "@/components/flats/flat-utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { FlatListing, FlatStatus } from "@/types/flat";

type SavedTab = "saved" | "contacted" | "hidden";
type SavedSort = "newest" | "price_asc" | "score" | "area_desc";

interface FlatsResponse {
  listings?: FlatListing[];
  items?: FlatListing[];
}

const TAB_TITLES: Record<SavedTab, string> = {
  saved: "Збережені",
  contacted: "Зв'язались",
  hidden: "Приховані",
};

const SORT_OPTIONS: { value: SavedSort; label: string }[] = [
  { value: "newest", label: "Спочатку нові" },
  { value: "price_asc", label: "Дешевші спочатку" },
  { value: "score", label: "За рейтингом AI" },
  { value: "area_desc", label: "Найбільша площа" },
];

const WINNER_CELL_CLASS =
  "bg-emerald-500/10 font-semibold text-emerald-700 dark:text-emerald-300";

function getFlatAddressLabel(
  flat: Pick<FlatListing, "street" | "house" | "district" | "title">
): string {
  if (flat.street) {
    return `${flat.street}${flat.house ? `, ${flat.house}` : ""}`;
  }
  return flat.title || flat.district;
}

function getPricePerSqm(
  flat: Pick<FlatListing, "priceUah" | "area">
): number | null {
  if (flat.area == null || flat.area <= 0 || flat.priceUah <= 0) return null;
  return Math.round(flat.priceUah / flat.area);
}

function getTimestamp(iso: string): number {
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? 0 : ts;
}

function filterAndSortFlats(
  flats: FlatListing[],
  query: string,
  sort: SavedSort
): FlatListing[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? flats.filter((flat) => {
        const haystack = [
          flat.street,
          flat.house,
          flat.district,
          flat.title,
          flat.userNote,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      })
    : flats;

  return [...filtered].sort((a, b) => {
    switch (sort) {
      case "price_asc":
        if (a.priceUah !== b.priceUah) return a.priceUah - b.priceUah;
        return b.score - a.score;
      case "score":
        if (b.score !== a.score) return b.score - a.score;
        return getTimestamp(b.publishedAt) - getTimestamp(a.publishedAt);
      case "area_desc": {
        const areaA = a.area ?? -1;
        const areaB = b.area ?? -1;
        if (areaA !== areaB) return areaB - areaA;
        return getTimestamp(b.publishedAt) - getTimestamp(a.publishedAt);
      }
      case "newest":
      default:
        return getTimestamp(b.publishedAt) - getTimestamp(a.publishedAt);
    }
  });
}

function buildMarkdownList(flats: FlatListing[], heading: string): string {
  const lines: string[] = [`## ${heading} (${flats.length})`, ""];

  flats.forEach((flat, idx) => {
    const address = getFlatAddressLabel(flat);
    const ppsm = getPricePerSqm(flat);
    const priceParts = [
      `**${formatMoney(flat.priceUah, "UAH")}**`,
      `(${formatMoney(flat.priceUsd, "USD")}${ppsm != null ? ` · ${formatMoney(ppsm, "UAH")}/м²` : ""})`,
    ].join(" ");

    const specs = [
      flat.district
        ? `${flat.district} (${flat.inZone ? "у зоні" : "поза зоною"})`
        : flat.inZone
          ? "У зоні"
          : "Поза зоною",
      flat.area != null ? `${flat.area} м²` : null,
      flat.floor != null
        ? `${flat.floor}${flat.floorsTotal ? `/${flat.floorsTotal}` : ""} пов.`
        : null,
      flat.remont !== "unknown" ? REMONT_LABELS[flat.remont] : null,
      flat.heating !== "unknown" ? HEATING_LABELS[flat.heating] : null,
      flat.seller !== "unknown" ? SELLER_LABELS[flat.seller] : null,
      `AI ${flat.score}/5`,
    ]
      .filter(Boolean)
      .join(" · ");

    lines.push(`${idx + 1}. **${address}** — ${priceParts}`);
    lines.push(`   - Параметри: ${specs}`);
    if (flat.phone) {
      lines.push(`   - Телефон: ${flat.phone}`);
    }
    if (flat.userNote.trim()) {
      lines.push(`   - Нотатка: ${flat.userNote.trim().replace(/\s+/g, " ")}`);
    }
    if (flat.url) {
      lines.push(`   - Посилання: ${flat.url}`);
    }
    lines.push("");
  });

  return lines.join("\n").trim();
}

export default function SavedPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<SavedTab>("saved");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SavedSort>("newest");

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");

  const [copiedPhoneId, setCopiedPhoneId] = useState<string | null>(null);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);

  const comparisonRef = useRef<HTMLDivElement>(null);
  const phoneCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mdCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (phoneCopyTimerRef.current) clearTimeout(phoneCopyTimerRef.current);
      if (mdCopyTimerRef.current) clearTimeout(mdCopyTimerRef.current);
    };
  }, []);

  const { data, isLoading, isError } = useQuery<FlatsResponse | FlatListing[]>({
    queryKey: ["flats", "saved-page"],
    queryFn: async () => {
      const res = await fetch("/api/flats?hideHidden=false");
      if (!res.ok) {
        throw new Error(`Не вдалося завантажити квартири (${res.status})`);
      }
      return res.json();
    },
  });

  const allFlats = useMemo(() => {
    if (!data) return [];
    if (Array.isArray(data)) return data;
    return data.listings ?? data.items ?? [];
  }, [data]);

  const flatsById = useMemo(
    () => new Map(allFlats.map((flat) => [flat.id, flat])),
    [allFlats]
  );

  const byTab = useMemo(
    () => ({
      saved: allFlats.filter((f) => f.status === "saved"),
      contacted: allFlats.filter((f) => f.status === "contacted"),
      hidden: allFlats.filter((f) => f.status === "hidden"),
    }),
    [allFlats]
  );

  const filteredByTab = useMemo(
    () => ({
      saved: filterAndSortFlats(byTab.saved, searchQuery, sortBy),
      contacted: filterAndSortFlats(byTab.contacted, searchQuery, sortBy),
      hidden: filterAndSortFlats(byTab.hidden, searchQuery, sortBy),
    }),
    [byTab, searchQuery, sortBy]
  );

  const selectedFlats = useMemo(
    () =>
      selectedIds
        .map((id) => flatsById.get(id))
        .filter((flat): flat is FlatListing => flat !== undefined)
        .slice(0, 4),
    [selectedIds, flatsById]
  );

  const selectedIdSet = useMemo(
    () => new Set(selectedFlats.map((flat) => flat.id)),
    [selectedFlats]
  );

  const comparisonWinners = useMemo(() => {
    if (selectedFlats.length < 2) {
      return {
        bestPrice: null as number | null,
        bestPricePerSqm: null as number | null,
        bestArea: null as number | null,
        bestScore: null as number | null,
      };
    }

    const prices = selectedFlats
      .map((f) => f.priceUah)
      .filter((price) => price > 0);
    const minPrice = prices.length >= 2 ? Math.min(...prices) : null;
    const maxPrice = prices.length >= 2 ? Math.max(...prices) : null;
    const bestPrice =
      minPrice != null && maxPrice != null && minPrice < maxPrice
        ? minPrice
        : null;

    const ppsms = selectedFlats
      .map((f) => getPricePerSqm(f))
      .filter((v): v is number => v != null);
    const minPpsm = ppsms.length >= 2 ? Math.min(...ppsms) : null;
    const maxPpsm = ppsms.length >= 2 ? Math.max(...ppsms) : null;
    const bestPricePerSqm =
      minPpsm != null && maxPpsm != null && minPpsm < maxPpsm ? minPpsm : null;

    const areas = selectedFlats
      .map((f) => f.area)
      .filter((v): v is number => v != null && v > 0);
    const maxArea = areas.length >= 2 ? Math.max(...areas) : null;
    const minArea = areas.length >= 2 ? Math.min(...areas) : null;
    const bestArea =
      maxArea != null && minArea != null && maxArea > minArea ? maxArea : null;

    const scores = selectedFlats
      .map((f) => f.score)
      .filter((score) => score > 0);
    const maxScore = scores.length >= 2 ? Math.max(...scores) : null;
    const minScore = scores.length >= 2 ? Math.min(...scores) : null;
    const bestScore =
      maxScore != null && minScore != null && maxScore > minScore
        ? maxScore
        : null;

    return {
      bestPrice,
      bestPricePerSqm,
      bestArea,
      bestScore,
    };
  }, [selectedFlats]);

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: FlatStatus }) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("Не вдалося оновити статус");
      return res.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["flat", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    },
  });

  const noteMutation = useMutation({
    mutationFn: async ({ id, userNote }: { id: string; userNote: string }) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userNote }),
      });
      if (!res.ok) throw new Error("Не вдалося зберегти нотатку");
      return res.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["flat", variables.id] });
      setEditingNoteId((current) =>
        current === variables.id ? null : current
      );
    },
  });

  const toggleSelect = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const live = prev.filter((item) => flatsById.has(item));
      if (checked) {
        if (live.includes(id) || live.length >= 4) return live;
        return [...live, id];
      }
      return live.filter((item) => item !== id);
    });
  };

  const toggleNoteEditor = (flat: FlatListing) => {
    noteMutation.reset();
    if (editingNoteId === flat.id) {
      setEditingNoteId(null);
      return;
    }
    setEditingNoteId(flat.id);
    setNoteDraft(flat.userNote);
  };

  const handleSaveNote = (flat: FlatListing) => {
    if (noteMutation.isPending) return;
    if (noteDraft === flat.userNote) {
      setEditingNoteId(null);
      return;
    }
    noteMutation.mutate({ id: flat.id, userNote: noteDraft });
  };

  const handleCopyPhone = async (id: string, phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedPhoneId(id);
      if (phoneCopyTimerRef.current) clearTimeout(phoneCopyTimerRef.current);
      phoneCopyTimerRef.current = setTimeout(() => {
        setCopiedPhoneId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard permission errors
    }
  };

  const exportFlats =
    selectedFlats.length > 0 ? selectedFlats : filteredByTab[activeTab];

  const handleCopyMarkdown = async () => {
    if (exportFlats.length === 0) return;
    const heading =
      selectedFlats.length > 0
        ? "Обрані квартири для порівняння"
        : `${TAB_TITLES[activeTab]} квартири`;
    const markdown = buildMarkdownList(exportFlats, heading);
    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedMarkdown(true);
      if (mdCopyTimerRef.current) clearTimeout(mdCopyTimerRef.current);
      mdCopyTimerRef.current = setTimeout(() => {
        setCopiedMarkdown(false);
      }, 2000);
    } catch {
      // ignore clipboard permission errors
    }
  };

  const scrollToComparison = () => {
    comparisonRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const hasActiveSearch = searchQuery.trim().length > 0;

  const formatTabCount = (tab: SavedTab) => {
    const total = byTab[tab].length;
    if (!hasActiveSearch) return String(total);
    return `${filteredByTab[tab].length}/${total}`;
  };

  const renderList = (flats: FlatListing[], totalInTab: number) => {
    if (totalInTab === 0) {
      return (
        <Empty className="border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Heart />
            </EmptyMedia>
            <EmptyTitle>У цьому списку ще немає квартир</EmptyTitle>
            <EmptyDescription>
              Зберігайте цікаві варіанти з пошуку або карти, щоб порівняти їх тут.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      );
    }

    if (flats.length === 0) {
      return (
        <Empty className="border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Search />
            </EmptyMedia>
            <EmptyTitle>
              За запитом «{searchQuery.trim()}» нічого не знайдено
            </EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSearchQuery("")}
            >
              Скинути пошук
            </Button>
          </EmptyContent>
        </Empty>
      );
    }

    return (
      <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
        {flats.map((flat) => {
          const isChecked = selectedIdSet.has(flat.id);
          const disableCheck = !isChecked && selectedFlats.length >= 4;
          const streetLabel = getFlatAddressLabel(flat);
          const scoreMeta = getScoreMeta(flat.score);
          const pricePerSqm = getPricePerSqm(flat);
          const isEditingNote = editingNoteId === flat.id;
          const isNoteSaving =
            noteMutation.isPending && noteMutation.variables?.id === flat.id;
          const isNoteError =
            noteMutation.isError && noteMutation.variables?.id === flat.id;
          const isRowStatusPending =
            statusMutation.isPending && statusMutation.variables?.id === flat.id;
          const isPhoneCopied = copiedPhoneId === flat.id;

          const specsLine = [
            flat.area != null ? `${flat.area} м²` : null,
            flat.floor != null
              ? `${flat.floor}${flat.floorsTotal ? `/${flat.floorsTotal}` : ""} пов.`
              : null,
            flat.remont !== "unknown" ? REMONT_LABELS[flat.remont] : null,
            flat.district && streetLabel !== flat.district ? flat.district : null,
          ]
            .filter(Boolean)
            .join(" · ");

          return (
            <div
              key={flat.id}
              className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/30"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className="pt-1">
                    <Checkbox
                      checked={isChecked}
                      disabled={disableCheck}
                      aria-label={`Обрати ${flat.title} для порівняння`}
                      onCheckedChange={(checked) =>
                        toggleSelect(flat.id, Boolean(checked))
                      }
                    />
                  </div>

                  <div className="h-18 w-24 shrink-0 overflow-hidden rounded-lg bg-muted">
                    {flat.photos[0] ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={getCardThumbUrl(flat.photos[0])}
                        alt={flat.title}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                        <Home className="h-5 w-5" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold tabular-nums">
                        {formatMoney(flat.priceUah, "UAH")}
                      </span>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {formatMoney(flat.priceUsd, "USD")}
                      </span>
                      {pricePerSqm != null && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          · {formatMoney(pricePerSqm, "UAH")}/м²
                        </span>
                      )}
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                          scoreMeta.badgeClass
                        )}
                      >
                        {scoreMeta.label}
                      </span>
                      {isGeminiChecked(flat) && <GeminiBadge compact />}
                    </div>

                    <Link
                      href={`/flats/${encodeURIComponent(flat.id)}`}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {streetLabel}
                    </Link>

                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <SourceLogo
                          source={flat.source}
                          sourceLabel={flat.sourceLabel}
                          className="h-3.5 w-3.5"
                        />
                        <span>{getSourceLabel(flat)}</span>
                      </span>
                      {specsLine && (
                        <>
                          <span>·</span>
                          <span>{specsLine}</span>
                        </>
                      )}
                    </div>

                    {flat.userNote && !isEditingNote && (
                      <button
                        type="button"
                        onClick={() => toggleNoteEditor(flat)}
                        className="line-clamp-2 block text-left text-xs italic text-muted-foreground transition-colors hover:text-foreground"
                        title="Натисніть, щоб редагувати нотатку"
                      >
                        Нотатка: {flat.userNote}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  {flat.phone && (
                    <div className="inline-flex items-center gap-1">
                      <a
                        href={`tel:${flat.phone.replace(/[^\d+]/g, "") || flat.phone}`}
                        className={cn(
                          buttonVariants({ variant: "outline", size: "xs" }),
                          "tabular-nums"
                        )}
                        title={`Зателефонувати ${flat.phone}`}
                      >
                        <Phone className="h-3 w-3" />
                        {flat.phone}
                      </a>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="outline"
                        onClick={() => handleCopyPhone(flat.id, flat.phone!)}
                        title={
                          isPhoneCopied ? "Скопійовано" : "Копіювати телефон"
                        }
                        aria-label={`Копіювати телефон ${flat.phone}`}
                      >
                        {isPhoneCopied ? (
                          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </Button>
                    </div>
                  )}

                  <Button
                    type="button"
                    size="xs"
                    variant={isEditingNote ? "secondary" : "outline"}
                    onClick={() => toggleNoteEditor(flat)}
                    className={cn(
                      !isEditingNote &&
                        flat.userNote &&
                        "border-amber-500/40 bg-amber-500/5 hover:bg-amber-500/10"
                    )}
                  >
                    <StickyNote className="h-3 w-3" />
                    Нотатка
                  </Button>

                  {flat.status === "hidden" && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={isRowStatusPending}
                      onClick={() =>
                        statusMutation.mutate({
                          id: flat.id,
                          status: "viewed",
                        })
                      }
                    >
                      <RotateCcw className="h-3 w-3" />
                      Повернути
                    </Button>
                  )}

                  {flat.status !== "contacted" && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={isRowStatusPending}
                      onClick={() =>
                        statusMutation.mutate({
                          id: flat.id,
                          status: "contacted",
                        })
                      }
                    >
                      <PhoneCall className="h-3 w-3" />
                      Зв&apos;язались
                    </Button>
                  )}

                  {flat.status !== "saved" && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={isRowStatusPending}
                      onClick={() =>
                        statusMutation.mutate({ id: flat.id, status: "saved" })
                      }
                    >
                      <Heart className="h-3 w-3" />
                      Зберегти
                    </Button>
                  )}

                  {flat.status !== "hidden" && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={isRowStatusPending}
                      onClick={() =>
                        statusMutation.mutate({ id: flat.id, status: "hidden" })
                      }
                      title="Приховати"
                      aria-label="Приховати квартиру"
                    >
                      <EyeOff className="h-3.5 w-3.5" />
                    </Button>
                  )}

                  <Link
                    href={`/flats/${encodeURIComponent(flat.id)}`}
                    className={buttonVariants({
                      variant: "ghost",
                      size: "icon-xs",
                    })}
                    title="Відкрити сторінку квартири"
                    aria-label="Відкрити сторінку квартири"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>

              {isEditingNote && (
                <div className="space-y-2 rounded-lg border border-border/70 bg-muted/30 p-3 sm:ml-7">
                  <Textarea
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                        e.preventDefault();
                        handleSaveNote(flat);
                      } else if (e.key === "Escape") {
                        setEditingNoteId(null);
                      }
                    }}
                    placeholder="Додайте особисту нотатку (умови, враження, час перегляду)..."
                    rows={2}
                    autoFocus
                    disabled={isNoteSaving}
                    className="min-h-14 bg-background text-sm"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={cn(
                        "text-[11px]",
                        isNoteError
                          ? "text-destructive"
                          : "text-muted-foreground"
                      )}
                    >
                      {isNoteError
                        ? "Не вдалося зберегти нотатку. Спробуйте ще раз."
                        : "Ctrl+Enter — зберегти · Esc — скасувати"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={isNoteSaving}
                        onClick={() => setEditingNoteId(null)}
                      >
                        Скасувати
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        disabled={isNoteSaving || noteDraft === flat.userNote}
                        onClick={() => handleSaveNote(flat)}
                      >
                        <Save className="h-3 w-3" />
                        {isNoteSaving ? "Збереження..." : "Зберегти"}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Збережені та порівняння
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Позначте до 4 квартир, щоб порівняти їх параметри поруч.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={exportFlats.length === 0}
            onClick={handleCopyMarkdown}
            title={
              selectedFlats.length > 0
                ? `Скопіювати обрані (${selectedFlats.length}) у форматі Markdown`
                : `Скопіювати список (${exportFlats.length}) у форматі Markdown`
            }
          >
            {copiedMarkdown ? (
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copiedMarkdown ? "Скопійовано" : "Копіювати список (Markdown)"}
          </Button>

          {selectedFlats.length > 0 && (
            <>
              <Badge variant="secondary">Обрано {selectedFlats.length}/4</Badge>
              {selectedFlats.length >= 2 && (
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  onClick={scrollToComparison}
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                  До порівняння
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSelectedIds([])}
              >
                <X className="h-3.5 w-3.5" />
                Очистити
              </Button>
            </>
          )}
        </div>
      </div>

      {isLoading && <Skeleton className="h-48 w-full rounded-xl" />}

      {isError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">
          Не вдалося завантажити квартири.
        </div>
      )}

      {statusMutation.isError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <span>Не вдалося оновити статус квартири. Спробуйте ще раз.</span>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            onClick={() => statusMutation.reset()}
            aria-label="Закрити повідомлення про помилку"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {!isLoading && !isError && (
        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as SavedTab)}
        >
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <TabsList className="h-9">
              <TabsTrigger value="saved">
                Збережені ({formatTabCount("saved")})
              </TabsTrigger>
              <TabsTrigger value="contacted">
                Зв&apos;язались ({formatTabCount("contacted")})
              </TabsTrigger>
              <TabsTrigger value="hidden">
                Приховані ({formatTabCount("hidden")})
              </TabsTrigger>
            </TabsList>

            <div className="flex flex-1 flex-wrap items-center gap-2 md:max-w-lg md:justify-end">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Пошук вулиці або нотатки..."
                  className="h-8 pr-7 pl-8 text-xs sm:text-sm"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Очистити пошук"
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <Select
                items={SORT_OPTIONS}
                value={sortBy}
                onValueChange={(val) => {
                  if (val) setSortBy(val as SavedSort);
                }}
              >
                <SelectTrigger size="sm" className="h-8 w-[175px] text-xs">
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
            </div>
          </div>

          <TabsContent value="saved" className="mt-4">
            {renderList(filteredByTab.saved, byTab.saved.length)}
          </TabsContent>
          <TabsContent value="contacted" className="mt-4">
            {renderList(filteredByTab.contacted, byTab.contacted.length)}
          </TabsContent>
          <TabsContent value="hidden" className="mt-4">
            {renderList(filteredByTab.hidden, byTab.hidden.length)}
          </TabsContent>
        </Tabs>
      )}

      {selectedFlats.length > 0 && (
        <div
          ref={comparisonRef}
          className="scroll-mt-20 overflow-hidden rounded-xl border border-border/70 bg-card p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              Порівняння обраних ({selectedFlats.length}/4)
            </h2>
            {selectedFlats.length >= 2 && (
              <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                Найкращі показники виділено зеленим
              </span>
            )}
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-36 align-top pt-3">Параметр</TableHead>
                {selectedFlats.map((flat) => {
                  const address = getFlatAddressLabel(flat);
                  return (
                    <TableHead key={flat.id} className="min-w-48 align-top py-3">
                      <div className="flex items-start gap-2.5">
                        <div className="h-12 w-16 shrink-0 overflow-hidden rounded-md bg-muted">
                          {flat.photos[0] ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={getCardThumbUrl(flat.photos[0])}
                              alt={flat.title}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                              <Home className="h-4 w-4" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <Link
                            href={`/flats/${encodeURIComponent(flat.id)}`}
                            className="line-clamp-2 inline-flex items-start gap-1 whitespace-normal text-xs font-semibold leading-snug hover:underline"
                          >
                            <span>{address}</span>
                            <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 opacity-70" />
                          </Link>
                          <div className="flex items-center gap-1 text-[11px] font-normal text-muted-foreground">
                            <SourceLogo
                              source={flat.source}
                              sourceLabel={flat.sourceLabel}
                              className="h-3 w-3"
                            />
                            <span className="truncate">
                              {getSourceLabel(flat)}
                            </span>
                          </div>
                        </div>

                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                          onClick={() => toggleSelect(flat.id, false)}
                          title="Прибрати з порівняння"
                          aria-label={`Прибрати ${address} з порівняння`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">Ціна</TableCell>
                {selectedFlats.map((f) => {
                  const isBestPrice =
                    comparisonWinners.bestPrice != null &&
                    f.priceUah === comparisonWinners.bestPrice;
                  return (
                    <TableCell
                      key={f.id}
                      className={cn("tabular-nums", isBestPrice && WINNER_CELL_CLASS)}
                    >
                      {formatMoney(f.priceUah, "UAH")} ·{" "}
                      {formatMoney(f.priceUsd, "USD")}
                    </TableCell>
                  );
                })}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Ціна за м²</TableCell>
                {selectedFlats.map((f) => {
                  const ppsm = getPricePerSqm(f);
                  const isBestPpsm =
                    comparisonWinners.bestPricePerSqm != null &&
                    ppsm === comparisonWinners.bestPricePerSqm;
                  return (
                    <TableCell
                      key={f.id}
                      className={cn("tabular-nums", isBestPpsm && WINNER_CELL_CLASS)}
                    >
                      {ppsm != null ? `${formatMoney(ppsm, "UAH")}/м²` : "—"}
                    </TableCell>
                  );
                })}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Адреса</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id} className="whitespace-normal">
                    {getFlatAddressLabel(f)}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">В межах зони</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {f.inZone ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                        <Check className="h-3 w-3" />
                        У зоні
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="h-3 w-3 opacity-60" />
                        Поза зоною
                      </span>
                    )}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Площа</TableCell>
                {selectedFlats.map((f) => {
                  const isBestArea =
                    comparisonWinners.bestArea != null &&
                    f.area === comparisonWinners.bestArea;
                  return (
                    <TableCell
                      key={f.id}
                      className={cn("tabular-nums", isBestArea && WINNER_CELL_CLASS)}
                    >
                      {f.area != null ? `${f.area} м²` : "—"}
                    </TableCell>
                  );
                })}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Поверх</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id} className="tabular-nums">
                    {f.floor != null
                      ? `${f.floor}${f.floorsTotal ? ` / ${f.floorsTotal}` : ""}`
                      : "—"}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Оцінка AI</TableCell>
                {selectedFlats.map((f) => {
                  const scoreMeta = getScoreMeta(f.score);
                  const isBestScore =
                    comparisonWinners.bestScore != null &&
                    f.score === comparisonWinners.bestScore;
                  return (
                    <TableCell
                      key={f.id}
                      className={cn(isBestScore && WINNER_CELL_CLASS)}
                    >
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                          scoreMeta.badgeClass
                        )}
                      >
                        {scoreMeta.label}
                      </span>
                    </TableCell>
                  );
                })}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Ремонт</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{REMONT_LABELS[f.remont]}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Ліжко</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {formatBedStatus(f.doubleBed).label}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Санвузол</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {formatBathtubStatus(f.bathtub).label}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Опалення</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{HEATING_LABELS[f.heating]}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Продавець</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{SELLER_LABELS[f.seller]}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Нотатки Gemini</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id} className="whitespace-normal text-xs">
                    {f.geminiNotes.length > 0 ? (
                      <ul className="list-disc space-y-1 pl-4">
                        {f.geminiNotes.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Моя нотатка</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell
                    key={f.id}
                    className="whitespace-pre-wrap text-xs"
                  >
                    {f.userNote || "—"}
                  </TableCell>
                ))}
              </TableRow>
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
