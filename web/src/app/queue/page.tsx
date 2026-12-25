"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  EyeOff,
  Heart,
  Home,
  Inbox,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Play,
  RefreshCw,
  Search,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GeminiBadge, GeminiIcon } from "@/components/flats/gemini-badge";
import { SourceLogo } from "@/components/flats/source-badge";
import {
  formatMoney,
  formatPublishedDate,
  getCardThumbUrl,
  getScoreMeta,
  getSourceLabel,
  isGeminiChecked,
} from "@/components/flats/flat-utils";
import { cn } from "@/lib/utils";
import {
  LVIV_DISTRICTS,
  type AiQueueJob,
  type AiQueueResponse,
  type FlatListing,
  type FlatStatus,
} from "@/types/flat";

interface QueueResponse {
  items?: FlatListing[];
  listings?: FlatListing[];
  unreadCount?: number;
}

type QueueTab = "ai" | "incoming";
type UncheckedSort = "newest" | "cheapest" | "zone_first";
type FeedbackTone = "success" | "error";

interface FeedbackBanner {
  id: number;
  tone: FeedbackTone;
  message: string;
}

const MAX_BATCH_SELECT = 20;
const EMPTY_JOBS: AiQueueJob[] = [];
const EMPTY_FLATS: FlatListing[] = [];

const UNCHECKED_SORT_OPTIONS: Array<{ value: UncheckedSort; label: string }> = [
  { value: "newest", label: "Новіші" },
  { value: "cheapest", label: "Дешевші" },
  { value: "zone_first", label: "У зоні спочатку" },
];

const UNCHECKED_SORT_LABELS: Record<UncheckedSort, string> = {
  newest: "Новіші",
  cheapest: "Дешевші",
  zone_first: "У зоні спочатку",
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

function formatFlatSpecs(flat: FlatListing): string {
  return [
    flat.studio ? "Студія" : flat.rooms != null ? `${flat.rooms} кімн.` : null,
    flat.area != null ? `${flat.area} м²` : null,
    flat.floor != null
      ? flat.floorsTotal != null
        ? `${flat.floor}/${flat.floorsTotal} пов.`
        : `${flat.floor} пов.`
      : null,
    flat.district || null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function formatUpdatedTime(timestampMs: number): string {
  if (!timestampMs) return "";
  return new Date(timestampMs).toLocaleTimeString("uk-UA", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatQueueEta(positionIndex: number): string {
  const minutes = Math.max(1, positionIndex + 1);
  return `~${minutes} хв`;
}

function pluralizeListings(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return "оголошень";
  if (mod10 === 1) return "оголошення";
  if (mod10 >= 2 && mod10 <= 4) return "оголошення";
  return "оголошень";
}

function pluralizeJobs(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return "завдань";
  if (mod10 === 1) return "завдання";
  if (mod10 >= 2 && mod10 <= 4) return "завдання";
  return "завдань";
}

function QueueContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const paramTab = searchParams.get("tab");
  const derivedUrlTab: QueueTab = paramTab === "incoming" ? "incoming" : "ai";
  const [localTab, setLocalTab] = useState<{
    syncedParam: string | null;
    tab: QueueTab;
  } | null>(null);
  const activeTab: QueueTab =
    localTab && localTab.syncedParam === paramTab
      ? localTab.tab
      : derivedUrlTab;

  const [selectedIndex, setSelectedIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  // Unchecked flats filtering, sorting, and multi-select
  const [uncheckedQuery, setUncheckedQuery] = useState("");
  const [uncheckedDistrict, setUncheckedDistrict] = useState<string>("all");
  const [uncheckedSort, setUncheckedSort] = useState<UncheckedSort>("newest");
  const [selectedUncheckedIds, setSelectedUncheckedIds] = useState<string[]>(
    []
  );

  // Cancel-all safety state
  const [confirmCancelAll, setConfirmCancelAll] = useState(false);
  const [cancelProgress, setCancelProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  // Inline feedback banner
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissFeedback = useCallback(() => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedback(null);
  }, []);

  const showFeedback = useCallback((tone: FeedbackTone, message: string) => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedback({ id: Date.now(), tone, message });
    if (tone === "success") {
      feedbackTimerRef.current = setTimeout(() => {
        setFeedback(null);
        feedbackTimerRef.current = null;
      }, 3500);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const handleTabChange = useCallback(
    (nextTab: QueueTab) => {
      setLocalTab({ syncedParam: paramTab, tab: nextTab });
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        params.set("tab", nextTab);
        const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
        window.history.replaceState(window.history.state, "", nextUrl);
      }
    },
    [paramTab]
  );

  const {
    data: aiData,
    isLoading: aiLoading,
    isError: aiError,
    isFetching: aiFetching,
    dataUpdatedAt: aiUpdatedAt,
    refetch: refetchAi,
  } = useQuery<AiQueueResponse>({
    queryKey: ["ai-queue"],
    queryFn: async () => {
      const res = await fetch("/api/ai-queue");
      if (!res.ok) throw new Error(`Failed to fetch AI queue (${res.status})`);
      return res.json();
    },
    refetchInterval: (query) => {
      const activeLen = query.state.data?.active.length ?? 0;
      return activeLen > 0 ? 5_000 : 20_000;
    },
  });

  const {
    data: incomingData,
    isLoading: incomingLoading,
    isError: incomingError,
    isFetching: incomingFetching,
    dataUpdatedAt: incomingUpdatedAt,
    refetch: refetchIncoming,
  } = useQuery<QueueResponse>({
    queryKey: ["queue"],
    queryFn: async () => {
      const res = await fetch("/api/queue");
      if (!res.ok) throw new Error(`Failed to fetch queue (${res.status})`);
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const incomingItems = useMemo(
    () => incomingData?.items ?? incomingData?.listings ?? EMPTY_FLATS,
    [incomingData]
  );
  const unreadCount =
    incomingData?.unreadCount ??
    incomingItems.filter((item) => item.status === "new").length;

  const activeJobs = aiData?.active ?? EMPTY_JOBS;
  const historyJobs = aiData?.history ?? EMPTY_JOBS;
  const uncheckedFlats = aiData?.unchecked ?? EMPTY_FLATS;
  const worker = aiData?.worker;
  const stats = aiData?.stats ?? {
    pending: 0,
    processing: 0,
    done: 0,
    failed: 0,
    checkedListings: 0,
    uncheckedListings: 0,
    totalListings: 0,
  };

  const activeTotal = stats.pending + stats.processing;
  const checkedPct =
    stats.totalListings > 0
      ? Math.round((stats.checkedListings / stats.totalListings) * 100)
      : 0;
  const lastUpdatedAt = Math.max(aiUpdatedAt, incomingUpdatedAt);

  const pendingJobs = useMemo(
    () => activeJobs.filter((job) => job.status === "pending"),
    [activeJobs]
  );
  const showConfirmCancelAll = confirmCancelAll && stats.pending > 1;

  // Unchecked district options with counts
  const districtOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const flat of uncheckedFlats) {
      const district = flat.district?.trim();
      if (!district) continue;
      counts.set(district, (counts.get(district) ?? 0) + 1);
    }

    const ordered: string[] = [...LVIV_DISTRICTS];
    for (const district of counts.keys()) {
      if (!ordered.some((d) => d.toLowerCase() === district.toLowerCase())) {
        ordered.push(district);
      }
    }

    return ordered.map((district) => {
      let count = 0;
      for (const [key, value] of counts.entries()) {
        if (key.toLowerCase() === district.toLowerCase()) {
          count += value;
        }
      }
      return { name: district, count };
    });
  }, [uncheckedFlats]);

  // Filtered and sorted unchecked flats
  const filteredUnchecked = useMemo(() => {
    const q = uncheckedQuery.trim().toLowerCase();
    const filtered = uncheckedFlats.filter((flat) => {
      if (
        uncheckedDistrict !== "all" &&
        flat.district.toLowerCase() !== uncheckedDistrict.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        const hay = [
          flat.street ?? "",
          flat.house ?? "",
          flat.title,
          flat.district,
          getSourceLabel(flat),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (uncheckedSort === "cheapest") {
        if (a.priceUah !== b.priceUah) return a.priceUah - b.priceUah;
        return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
      }
      if (uncheckedSort === "zone_first") {
        const zoneDiff = (b.inZone ? 1 : 0) - (a.inZone ? 1 : 0);
        if (zoneDiff !== 0) return zoneDiff;
        return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
      }
      return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    });
  }, [uncheckedFlats, uncheckedQuery, uncheckedDistrict, uncheckedSort]);

  const hasActiveUncheckedFilters =
    uncheckedQuery.trim().length > 0 || uncheckedDistrict !== "all";

  // Keep selected IDs synced to currently available unchecked flats without setState in useEffect
  const uncheckedIdSet = useMemo(
    () => new Set(uncheckedFlats.map((flat) => flat.id)),
    [uncheckedFlats]
  );
  const effectiveSelectedIds = useMemo(
    () =>
      selectedUncheckedIds
        .filter((id) => uncheckedIdSet.has(id))
        .slice(0, MAX_BATCH_SELECT),
    [selectedUncheckedIds, uncheckedIdSet]
  );
  const effectiveSelectedSet = useMemo(
    () => new Set(effectiveSelectedIds),
    [effectiveSelectedIds]
  );

  const visibleSelectableIds = useMemo(
    () => filteredUnchecked.slice(0, MAX_BATCH_SELECT).map((flat) => flat.id),
    [filteredUnchecked]
  );
  const allShownSelected =
    visibleSelectableIds.length > 0 &&
    visibleSelectableIds.every((id) => effectiveSelectedSet.has(id));
  const someShownSelected =
    visibleSelectableIds.some((id) => effectiveSelectedSet.has(id)) &&
    !allShownSelected;
  const isSelectionLimitReached =
    effectiveSelectedIds.length >= MAX_BATCH_SELECT;

  const clampedIndex =
    incomingItems.length === 0
      ? 0
      : Math.min(selectedIndex, incomingItems.length - 1);

  const invalidateAll = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["ai-queue"] });
    queryClient.invalidateQueries({ queryKey: ["queue"] });
    queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    queryClient.invalidateQueries({ queryKey: ["flats"] });
  }, [queryClient]);

  const enqueueSingleMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}/recheck`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Не вдалося додати оголошення у чергу Gemini");
      return res.json();
    },
    onSuccess: (_data, id) => {
      setSelectedUncheckedIds((prev) => prev.filter((item) => item !== id));
      invalidateAll();
      showFeedback("success", "Додано 1 оголошення у чергу Gemini");
    },
    onError: (err) => {
      showFeedback(
        "error",
        err instanceof Error
          ? err.message
          : "Не вдалося додати оголошення у чергу Gemini"
      );
    },
  });

  const enqueueBatchMutation = useMutation({
    mutationFn: async (
      listingIds: string[]
    ): Promise<{ ok: boolean; queued?: number }> => {
      const res = await fetch("/api/ai-queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingIds: listingIds.slice(0, MAX_BATCH_SELECT),
        }),
      });
      if (!res.ok) throw new Error("Не вдалося додати пакет у чергу Gemini");
      return res.json();
    },
    onSuccess: (data, listingIds) => {
      const removed = new Set(listingIds);
      setSelectedUncheckedIds((prev) => prev.filter((id) => !removed.has(id)));
      invalidateAll();
      const queuedCount =
        typeof data?.queued === "number" ? data.queued : listingIds.length;
      showFeedback(
        "success",
        queuedCount > 0
          ? `Додано ${queuedCount} ${pluralizeListings(queuedCount)} у чергу Gemini`
          : "Усі обрані оголошення вже у черзі Gemini"
      );
    },
    onError: (err) => {
      showFeedback(
        "error",
        err instanceof Error
          ? err.message
          : "Не вдалося додати пакет у чергу Gemini"
      );
    },
  });

  const cancelJobMutation = useMutation({
    mutationFn: async (listingId: string) => {
      const res = await fetch(
        `/api/flats/${encodeURIComponent(listingId)}/recheck`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Не вдалося скасувати завдання");
      return res.json();
    },
    onSuccess: () => {
      invalidateAll();
      showFeedback("success", "Завдання прибрано з черги Gemini");
    },
    onError: (err) => {
      showFeedback(
        "error",
        err instanceof Error ? err.message : "Не вдалося скасувати завдання"
      );
    },
  });

  const cancelAllPendingMutation = useMutation({
    mutationFn: async (listingIds: string[]) => {
      let cancelled = 0;
      let failed = 0;
      setCancelProgress({ done: 0, total: listingIds.length });
      for (let i = 0; i < listingIds.length; i += 1) {
        const listingId = listingIds[i];
        try {
          const res = await fetch(
            `/api/flats/${encodeURIComponent(listingId)}/recheck`,
            { method: "DELETE" }
          );
          if (res.ok) {
            cancelled += 1;
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
        setCancelProgress({ done: i + 1, total: listingIds.length });
      }
      if (cancelled === 0 && failed > 0) {
        throw new Error("Не вдалося скасувати очікуючі завдання");
      }
      return { cancelled, failed, total: listingIds.length };
    },
    onSuccess: ({ cancelled, failed, total }) => {
      invalidateAll();
      if (failed > 0) {
        showFeedback(
          "error",
          `Скасовано ${cancelled} із ${total}, частину завдань не вдалося скасувати`
        );
      } else {
        showFeedback(
          "success",
          `Скасовано ${cancelled} ${pluralizeJobs(cancelled)} у черзі Gemini`
        );
      }
    },
    onError: (err) => {
      invalidateAll();
      showFeedback(
        "error",
        err instanceof Error
          ? err.message
          : "Не вдалося скасувати очікуючі завдання"
      );
    },
    onSettled: () => {
      setCancelProgress(null);
      setConfirmCancelAll(false);
    },
  });

  const markAllSeenMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/queue/mark-seen", { method: "POST" });
      if (!res.ok) throw new Error("Не вдалося позначити оголошення");
      return res.json();
    },
    onSuccess: () => {
      invalidateAll();
      showFeedback("success", "Усі нові оголошення позначено переглянутими");
    },
    onError: (err) => {
      showFeedback(
        "error",
        err instanceof Error ? err.message : "Не вдалося позначити оголошення"
      );
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: FlatStatus }) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("Не вдалося оновити статус оголошення");
      return res.json();
    },
    onSuccess: (_data, variables) => {
      invalidateAll();
      if (variables.status === "saved") {
        showFeedback("success", "Оголошення збережено");
      } else if (variables.status === "hidden") {
        showFeedback("success", "Оголошення приховано");
      } else {
        showFeedback("success", "Статус оголошення оновлено");
      }
    },
    onError: (err) => {
      showFeedback(
        "error",
        err instanceof Error
          ? err.message
          : "Не вдалося оновити статус оголошення"
      );
    },
  });

  const handleTriage = useCallback(
    (id: string, status: FlatStatus) => {
      statusMutation.mutate({ id, status });
    },
    [statusMutation]
  );

  useEffect(() => {
    if (activeTab !== "incoming") return;
    const el = itemRefs.current[clampedIndex];
    if (el) {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activeTab, clampedIndex]);

  useEffect(() => {
    if (activeTab !== "incoming") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (incomingItems.length === 0) return;

      const key = e.key.toLowerCase();
      const current = incomingItems[clampedIndex];
      if (!current) return;

      if (key === "j") {
        e.preventDefault();
        setSelectedIndex((prev) =>
          Math.min(prev + 1, incomingItems.length - 1)
        );
      } else if (key === "k") {
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 1, 0));
      } else if (key === "s") {
        e.preventDefault();
        handleTriage(current.id, "saved");
      } else if (key === "h") {
        e.preventDefault();
        handleTriage(current.id, "hidden");
      } else if (key === "a") {
        e.preventDefault();
        if (!current.recheckRequested) {
          enqueueSingleMutation.mutate(current.id);
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        router.push(`/flats/${encodeURIComponent(current.id)}`);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTab,
    incomingItems,
    clampedIndex,
    handleTriage,
    enqueueSingleMutation,
    router,
  ]);

  const handleRefresh = () => {
    refetchAi();
    refetchIncoming();
  };

  const handleBatchEnqueue = (count: number, sourceList = filteredUnchecked) => {
    const ids = sourceList
      .slice(0, Math.min(count, MAX_BATCH_SELECT))
      .map((f) => f.id);
    if (ids.length > 0) {
      enqueueBatchMutation.mutate(ids);
    }
  };

  const handleToggleSelectFlat = (flatId: string) => {
    if (effectiveSelectedSet.has(flatId)) {
      setSelectedUncheckedIds((prev) => prev.filter((id) => id !== flatId));
      return;
    }
    if (effectiveSelectedIds.length >= MAX_BATCH_SELECT) {
      showFeedback(
        "error",
        `За один пакет можна обрати максимум ${MAX_BATCH_SELECT} оголошень`
      );
      return;
    }
    setSelectedUncheckedIds([...effectiveSelectedIds, flatId]);
  };

  const handleToggleSelectAllShown = () => {
    if (allShownSelected) {
      const shownSet = new Set(visibleSelectableIds);
      setSelectedUncheckedIds(
        effectiveSelectedIds.filter((id) => !shownSet.has(id))
      );
      return;
    }
    const merged = Array.from(
      new Set([...effectiveSelectedIds, ...visibleSelectableIds])
    ).slice(0, MAX_BATCH_SELECT);
    setSelectedUncheckedIds(merged);
  };

  const handleEnqueueSelected = () => {
    if (effectiveSelectedIds.length === 0) return;
    enqueueBatchMutation.mutate(effectiveSelectedIds.slice(0, MAX_BATCH_SELECT));
  };

  const handleResetUncheckedFilters = () => {
    setUncheckedQuery("");
    setUncheckedDistrict("all");
  };

  const resetChatMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/ai-queue/reset-chat?init=1", {
        method: "POST",
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        conversationId?: string | null;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Не вдалося перестворити чат agy");
      }
      return data;
    },
    onSuccess: (data) => {
      invalidateAll();
      showFeedback(
        "success",
        data.conversationId
          ? `Створено новий чат agy (${data.conversationId.slice(0, 8)})`
          : "Сесію agy скинуто — новий чат створиться на наступному запиті"
      );
    },
    onError: (err) => {
      showFeedback(
        "error",
        err instanceof Error
          ? err.message
          : "Не вдалося перестворити чат agy."
      );
    },
  });

  const kickWorkerMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/ai-queue/process", { method: "POST" });
      if (!res.ok) throw new Error("Не вдалося запустити воркер");
      return res.json();
    },
    onSuccess: () => {
      invalidateAll();
      showFeedback("success", "Воркер AI запущено");
    },
    onError: () => {
      showFeedback("error", "Не вдалося запустити обробку черги.");
    },
  });

  const pendingSingleId = enqueueSingleMutation.isPending
    ? enqueueSingleMutation.variables
    : null;
  const cancellingSingleId = cancelJobMutation.isPending
    ? cancelJobMutation.variables
    : null;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Черга AI та нові оголошення
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Статус перевірок Gemini AI та швидкий тріаж вхідних квартир
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lastUpdatedAt > 0 && (
            <span className="text-xs text-muted-foreground tabular-nums">
              Оновлено о {formatUpdatedTime(lastUpdatedAt)}
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => resetChatMutation.mutate()}
            disabled={resetChatMutation.isPending || !worker?.configured}
            title="Перестворити новий чат agy-runner"
          >
            {resetChatMutation.isPending ? (
              <Spinner className="size-3.5" />
            ) : (
              <MessageSquarePlus className="size-3.5" />
            )}
            Новий чат agy
          </Button>
          {activeTotal > 0 && !worker?.running && worker?.configured && (
            <Button
              variant="default"
              size="sm"
              onClick={() => kickWorkerMutation.mutate()}
              disabled={kickWorkerMutation.isPending}
            >
              {kickWorkerMutation.isPending ? (
                <Spinner className="size-3.5" />
              ) : (
                <Play className="size-3.5" />
              )}
              Запустити
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={aiFetching || incomingFetching}
          >
            <RefreshCw
              className={cn(
                "size-3.5",
                (aiFetching || incomingFetching) && "animate-spin"
              )}
            />
            Оновити
          </Button>
        </div>
      </div>

      {/* Live Worker & agy-runner Status Strip (pure shadcn Card + Badge + Alert) */}
      {worker && (
        <div className="space-y-2.5">
          <Card size="sm" className="py-2.5">
            <CardContent className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    !worker.configured
                      ? "destructive"
                      : worker.running
                        ? "default"
                        : "secondary"
                  }
                  className="gap-1.5"
                >
                  {worker.running && <Spinner className="size-3" />}
                  {!worker.configured
                    ? "agy-runner не підключено"
                    : worker.running
                      ? "Обробляє чергу"
                      : "Воркер готовий"}
                </Badge>

                <Badge variant="outline" className="font-mono text-[11px]">
                  {worker.conversationId
                    ? `agy chat: ${worker.conversationId.slice(0, 8)}`
                    : "agy chat: очікує 1-го запиту"}
                </Badge>

                <span className="text-muted-foreground tabular-nums">
                  Ліміт: {worker.rateRemaining}/{worker.rateLimit} за 10 хв
                </span>
              </div>

              {worker.callsInChat > 0 && (
                <span className="text-muted-foreground tabular-nums">
                  Запитів у чаті: {worker.callsInChat}
                </span>
              )}
            </CardContent>
          </Card>

          {worker.lastError && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>Остання помилка воркера AI</AlertTitle>
              <AlertDescription>{worker.lastError}</AlertDescription>
            </Alert>
          )}
        </div>
      )}

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          key={feedback.id}
          role={feedback.tone === "error" ? "alert" : "status"}
          aria-live="polite"
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-2xs sm:text-sm",
            feedback.tone === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-200"
              : "border-destructive/35 bg-destructive/10 text-destructive dark:border-destructive/40 dark:bg-destructive/15"
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            {feedback.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span className="truncate">{feedback.message}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={dismissFeedback}
            aria-label="Закрити сповіщення"
            className="shrink-0 text-current hover:bg-current/10 hover:text-current"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {/* 4-Metric KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>В черзі AI</span>
            {activeTotal > 0 && (
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-500 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-indigo-500" />
              </span>
            )}
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {activeTotal}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            {activeTotal > 0
              ? `${stats.processing} в роботі · ${stats.pending} очікують`
              : "Активних завдань немає"}
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Перевірено Gemini</span>
            <span className="font-medium tabular-nums text-foreground">
              {checkedPct}%
            </span>
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {stats.checkedListings}
            <span className="text-sm font-normal text-muted-foreground">
              {" "}
              / {stats.totalListings}
            </span>
          </div>
          <Progress
            value={checkedPct}
            aria-label="Відсоток перевірених Gemini"
            className="mt-2"
          />
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="text-xs text-muted-foreground">
            Очікують перевірки
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {stats.uncheckedListings}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            Без вердикту Gemini
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Нові оголошення</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {unreadCount}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            Непереглянуті у стрічці
          </div>
        </div>
      </div>

      {/* Two-Tab Workspace */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => handleTabChange(val as QueueTab)}
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="h-9">
            <TabsTrigger value="ai" className="gap-1.5 px-3 text-xs sm:text-sm">
              <GeminiIcon className="h-3.5 w-3.5" />
              <span>Черга Gemini AI</span>
              {activeTotal > 0 && (
                <span className="ml-0.5 rounded-full bg-indigo-500/15 px-1.5 py-0.2 text-[11px] font-semibold tabular-nums text-indigo-600 dark:text-indigo-300">
                  {activeTotal}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="incoming"
              className="gap-1.5 px-3 text-xs sm:text-sm"
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>Нові оголошення</span>
              {unreadCount > 0 && (
                <span className="ml-0.5 rounded-full bg-rose-500/15 px-1.5 py-0.2 text-[11px] font-semibold tabular-nums text-rose-600 dark:text-rose-300">
                  {unreadCount}
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          {activeTab === "incoming" && (
            <Button
              variant="outline"
              size="sm"
              disabled={unreadCount === 0 || markAllSeenMutation.isPending}
              onClick={() => markAllSeenMutation.mutate()}
              className="gap-1.5"
            >
              {markAllSeenMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCheck className="h-3.5 w-3.5" />
              )}
              Позначити все переглянутим
            </Button>
          )}
        </div>

        {/* TAB 1: GEMINI AI QUEUE */}
        <TabsContent value="ai" className="space-y-6">
          {aiLoading && (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-20 animate-pulse rounded-xl border bg-muted/40"
                />
              ))}
            </div>
          )}

          {aiError && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">
              Не вдалося завантажити чергу Gemini AI.
            </div>
          )}

          {!aiLoading && !aiError && (
            <>
              {/* Active Jobs */}
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold">Активна черга</h2>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      ({activeJobs.length})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {activeJobs.length > 0
                        ? "Оновлюється кожні 5 с · послідовна обробка"
                        : "Черга обробляється воркером agy-runner"}
                    </span>

                    {stats.pending > 1 && pendingJobs.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        {cancelAllPendingMutation.isPending ? (
                          <Button
                            size="xs"
                            variant="destructive"
                            disabled
                            className="gap-1.5 tabular-nums"
                          >
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Скасування {cancelProgress?.done ?? 0}/
                            {cancelProgress?.total ?? pendingJobs.length}
                          </Button>
                        ) : showConfirmCancelAll ? (
                          <>
                            <Button
                              size="xs"
                              variant="destructive"
                              onClick={() =>
                                cancelAllPendingMutation.mutate(
                                  pendingJobs.map((job) => job.listingId)
                                )
                              }
                              className="gap-1"
                            >
                              <Trash2 className="h-3 w-3" />
                              Підтвердити ({pendingJobs.length})
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => setConfirmCancelAll(false)}
                            >
                              Ні
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="xs"
                            variant="destructive"
                            onClick={() => setConfirmCancelAll(true)}
                            className="gap-1"
                          >
                            <Trash2 className="h-3 w-3" />
                            Скасувати всі очікуючі
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {activeJobs.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border/80 bg-card/50 px-6 py-10 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-500/10">
                      <GeminiIcon className="h-5 w-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-medium">
                        У черзі Gemini зараз немає завдань
                      </p>
                      <p className="max-w-md text-xs text-muted-foreground">
                        Додайте квартири зі списку нижче або натисніть
                        «Запустити Gemini» на будь-якій сторінці квартири.
                      </p>
                    </div>
                    {uncheckedFlats.length > 0 && (
                      <Button
                        size="sm"
                        disabled={enqueueBatchMutation.isPending}
                        onClick={() => handleBatchEnqueue(5, uncheckedFlats)}
                        className="mt-1 gap-1.5"
                      >
                        {enqueueBatchMutation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        Додати 5 останніх у чергу AI
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
                    {activeJobs.map((job, idx) => {
                      const flat = job.listing;
                      const address = flat.street
                        ? `${flat.street}${flat.house ? `, ${flat.house}` : ""}`
                        : flat.title;
                      const isProcessing = job.status === "processing";
                      const isCancellingThis = cancellingSingleId === flat.id;

                      return (
                        <div
                          key={job.id}
                          className="flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <span className="w-6 shrink-0 text-center font-mono text-xs font-medium text-muted-foreground tabular-nums">
                              #{idx + 1}
                            </span>

                            <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-muted">
                              {flat.photos[0] ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={getCardThumbUrl(flat.photos[0])}
                                  alt={address}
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
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <Link
                                  href={`/flats/${encodeURIComponent(flat.id)}`}
                                  className="truncate text-sm font-medium hover:underline"
                                >
                                  {address}
                                </Link>
                                <span className="text-sm font-semibold tabular-nums">
                                  {formatMoney(flat.priceUah, "UAH")}
                                </span>
                                <span className="text-xs tabular-nums text-muted-foreground">
                                  {formatMoney(flat.priceUsd, "USD")}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                <span className="inline-flex items-center gap-1">
                                  <SourceLogo
                                    source={flat.source}
                                    sourceLabel={flat.sourceLabel}
                                    className="h-3.5 w-3.5"
                                  />
                                  <span>{getSourceLabel(flat)}</span>
                                </span>
                                {formatFlatSpecs(flat) && (
                                  <>
                                    <span>·</span>
                                    <span className="truncate">
                                      {formatFlatSpecs(flat)}
                                    </span>
                                  </>
                                )}
                                <span>·</span>
                                <span>
                                  Додано {formatPublishedDate(job.requestedAt)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center justify-end gap-2">
                            <span
                              title="Орієнтовний час завершення за порядком черги"
                              className="inline-flex items-center rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums"
                            >
                              {formatQueueEta(idx)}
                            </span>

                            <span
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
                                isProcessing
                                  ? "bg-indigo-500/12 text-indigo-700 dark:text-indigo-300"
                                  : "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                              )}
                            >
                              {isProcessing ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Clock className="h-3 w-3" />
                              )}
                              {isProcessing ? "Аналізує Gemini" : "В черзі"}
                            </span>

                            <Link
                              href={`/flats/${encodeURIComponent(flat.id)}`}
                              className={buttonVariants({
                                variant: "ghost",
                                size: "xs",
                              })}
                              title="Відкрити оголошення"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Link>

                            {!isProcessing && (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={
                                  cancelJobMutation.isPending ||
                                  cancelAllPendingMutation.isPending
                                }
                                onClick={() =>
                                  cancelJobMutation.mutate(flat.id)
                                }
                                title="Прибрати з черги"
                                className="text-muted-foreground hover:text-destructive"
                              >
                                {isCancellingThis ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <X className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Ready to Queue (Unchecked Flats) */}
              {uncheckedFlats.length > 0 && (
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold">
                        Неперевірені оголошення
                      </h2>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {hasActiveUncheckedFilters
                          ? `(знайдено ${filteredUnchecked.length} із ${uncheckedFlats.length})`
                          : `(показано ${filteredUnchecked.length} із ${stats.uncheckedListings})`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="xs"
                        variant={
                          effectiveSelectedIds.length > 0
                            ? "default"
                            : "outline"
                        }
                        disabled={
                          effectiveSelectedIds.length === 0 ||
                          enqueueBatchMutation.isPending
                        }
                        onClick={handleEnqueueSelected}
                        className="gap-1.5 tabular-nums"
                      >
                        {enqueueBatchMutation.isPending ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <GeminiIcon className="h-3 w-3" />
                        )}
                        Додати обрані ({effectiveSelectedIds.length}) у чергу
                      </Button>

                      <Button
                        size="xs"
                        variant="outline"
                        disabled={
                          filteredUnchecked.length === 0 ||
                          enqueueBatchMutation.isPending
                        }
                        onClick={() => handleBatchEnqueue(5)}
                        className="gap-1.5"
                      >
                        <GeminiIcon className="h-3 w-3" />
                        Додати 5 у чергу
                      </Button>
                    </div>
                  </div>

                  {/* Filter & Sort Controls */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={uncheckedQuery}
                        onChange={(e) => setUncheckedQuery(e.target.value)}
                        placeholder="Пошук вулиці, назви або джерела..."
                        aria-label="Пошук неперевірених оголошень"
                        className="h-8 bg-card pr-8 pl-8 text-xs sm:text-sm"
                      />
                      {uncheckedQuery && (
                        <button
                          type="button"
                          onClick={() => setUncheckedQuery("")}
                          aria-label="Очистити пошук"
                          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={uncheckedDistrict}
                        onValueChange={(val) =>
                          setUncheckedDistrict(val ?? "all")
                        }
                      >
                        <SelectTrigger
                          className="w-full bg-card text-xs sm:w-[175px]"
                          aria-label="Фільтр за районом"
                        >
                          <SelectValue>
                            {(val: string | null) =>
                              !val || val === "all" ? "Усі райони" : val
                            }
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Усі райони</SelectItem>
                          {districtOptions.map((opt) => (
                            <SelectItem key={opt.name} value={opt.name}>
                              <span>{opt.name}</span>
                              {opt.count > 0 && (
                                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                                  {opt.count}
                                </span>
                              )}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Select
                        value={uncheckedSort}
                        onValueChange={(val) =>
                          setUncheckedSort((val as UncheckedSort) ?? "newest")
                        }
                      >
                        <SelectTrigger
                          className="w-full bg-card text-xs sm:w-[165px]"
                          aria-label="Сортування неперевірених оголошень"
                        >
                          <SelectValue>
                            {(val: string | null) =>
                              UNCHECKED_SORT_LABELS[
                                (val as UncheckedSort) ?? "newest"
                              ]
                            }
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {UNCHECKED_SORT_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      {hasActiveUncheckedFilters && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={handleResetUncheckedFilters}
                          className="h-8 gap-1 px-2 text-xs text-muted-foreground"
                        >
                          <X className="h-3.5 w-3.5" />
                          Скинути
                        </Button>
                      )}
                    </div>
                  </div>

                  {filteredUnchecked.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/80 bg-card/50 px-6 py-8 text-center">
                      <p className="text-sm font-medium">
                        За фільтрами нічого не знайдено
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Спробуйте змінити запит або обрати інший район.
                      </p>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={handleResetUncheckedFilters}
                        className="mt-1"
                      >
                        Скинути фільтри
                      </Button>
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-xl border border-border/70 bg-card">
                      {/* Multi-select Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-4 py-2">
                        <div className="inline-flex items-center gap-2 text-xs font-medium text-foreground select-none">
                          <Checkbox
                            id="queue-select-all-shown"
                            checked={allShownSelected}
                            indeterminate={someShownSelected}
                            disabled={visibleSelectableIds.length === 0}
                            onCheckedChange={handleToggleSelectAllShown}
                            className="data-indeterminate:border-primary data-indeterminate:bg-primary data-indeterminate:text-primary-foreground"
                          />
                          <label
                            htmlFor="queue-select-all-shown"
                            className="cursor-pointer"
                          >
                            <span>Вибрати всі показані</span>{" "}
                            <span className="font-normal text-muted-foreground tabular-nums">
                              ({visibleSelectableIds.length}, макс.{" "}
                              {MAX_BATCH_SELECT})
                            </span>
                          </label>
                        </div>

                        {effectiveSelectedIds.length > 0 && (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground tabular-nums">
                              Обрано {effectiveSelectedIds.length} /{" "}
                              {MAX_BATCH_SELECT}
                            </span>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => setSelectedUncheckedIds([])}
                              className="h-6 px-1.5 text-xs text-muted-foreground"
                            >
                              Зняти вибір
                            </Button>
                          </div>
                        )}
                      </div>

                      <div className="divide-y divide-border/60">
                        {filteredUnchecked.map((flat) => {
                          const address = flat.street
                            ? `${flat.street}${flat.house ? `, ${flat.house}` : ""}`
                            : flat.title;
                          const isChecked = effectiveSelectedSet.has(flat.id);
                          const isCheckboxDisabled =
                            !isChecked && isSelectionLimitReached;
                          const isEnqueuingThis = pendingSingleId === flat.id;

                          return (
                            <div
                              key={flat.id}
                              className={cn(
                                "flex flex-col gap-3 px-4 py-2.5 transition-colors sm:flex-row sm:items-center",
                                isChecked
                                  ? "bg-indigo-500/[0.05] dark:bg-indigo-500/[0.09]"
                                  : "hover:bg-muted/30"
                              )}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-3">
                                <Checkbox
                                  checked={isChecked}
                                  disabled={isCheckboxDisabled}
                                  onCheckedChange={() =>
                                    handleToggleSelectFlat(flat.id)
                                  }
                                  aria-label={`Обрати ${address}`}
                                  title={
                                    isCheckboxDisabled
                                      ? `Максимум ${MAX_BATCH_SELECT} оголошень у пакеті`
                                      : undefined
                                  }
                                />

                                <div className="h-11 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                                  {flat.photos[0] ? (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img
                                      src={getCardThumbUrl(flat.photos[0])}
                                      alt={address}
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
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <Link
                                      href={`/flats/${encodeURIComponent(flat.id)}`}
                                      className="truncate text-sm font-medium hover:underline"
                                    >
                                      {address}
                                    </Link>
                                    <span className="text-sm font-semibold tabular-nums">
                                      {formatMoney(flat.priceUah, "UAH")}
                                    </span>
                                    {flat.inZone && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                        <MapPin className="h-2.5 w-2.5" />
                                        У зоні
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                                    <span className="inline-flex items-center gap-1">
                                      <SourceLogo
                                        source={flat.source}
                                        sourceLabel={flat.sourceLabel}
                                        className="h-3 w-3"
                                      />
                                      <span>{getSourceLabel(flat)}</span>
                                    </span>
                                    {formatFlatSpecs(flat) && (
                                      <>
                                        <span>·</span>
                                        <span className="truncate">
                                          {formatFlatSpecs(flat)}
                                        </span>
                                      </>
                                    )}
                                    <span>·</span>
                                    <span>
                                      {formatPublishedDate(flat.publishedAt)}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center justify-end gap-1.5">
                                <Button
                                  size="xs"
                                  variant="outline"
                                  disabled={
                                    enqueueSingleMutation.isPending ||
                                    enqueueBatchMutation.isPending
                                  }
                                  onClick={() =>
                                    enqueueSingleMutation.mutate(flat.id)
                                  }
                                  className="gap-1.5"
                                >
                                  {isEnqueuingThis ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <GeminiIcon className="h-3 w-3" />
                                  )}
                                  В чергу
                                </Button>
                                <Link
                                  href={`/flats/${encodeURIComponent(flat.id)}`}
                                  className={buttonVariants({
                                    variant: "ghost",
                                    size: "xs",
                                  })}
                                  title="Відкрити оголошення"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </Link>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Recent AI History */}
              {historyJobs.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold">
                      Історія перевірок AI
                    </h2>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      ({historyJobs.length})
                    </span>
                  </div>

                  <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
                    {historyJobs.map((job) => {
                      const flat = job.listing;
                      const address = flat.street
                        ? `${flat.street}${flat.house ? `, ${flat.house}` : ""}`
                        : flat.title;
                      const scoreMeta = getScoreMeta(flat.score);
                      const isDone = job.status === "done";

                      return (
                        <div
                          key={job.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/30"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            {isDone ? (
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <XCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                            )}
                            <Link
                              href={`/flats/${encodeURIComponent(flat.id)}`}
                              className="truncate font-medium hover:underline"
                            >
                              {address}
                            </Link>
                            <span className="text-xs tabular-nums text-muted-foreground">
                              {formatMoney(flat.priceUah, "UAH")}
                            </span>
                            {isDone && (
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                                  scoreMeta.badgeClass
                                )}
                              >
                                {scoreMeta.label}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>
                              {formatPublishedDate(
                                job.processedAt ?? job.requestedAt
                              )}
                            </span>
                            {!isDone && (
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={enqueueSingleMutation.isPending}
                                onClick={() =>
                                  enqueueSingleMutation.mutate(flat.id)
                                }
                              >
                                Повторити
                              </Button>
                            )}
                            <Link
                              href={`/flats/${encodeURIComponent(flat.id)}`}
                              className={buttonVariants({
                                variant: "ghost",
                                size: "xs",
                              })}
                            >
                              Відкрити
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </TabsContent>

        {/* TAB 2: INCOMING LISTINGS TRIAGE */}
        <TabsContent value="incoming" className="space-y-4">
          <div className="hidden items-center justify-between text-xs text-muted-foreground sm:flex">
            <span className="inline-flex flex-wrap items-center gap-1">
              <span>Клавіші:</span>
              <Kbd>J</Kbd>/<Kbd>K</Kbd> <span>навігація ·</span>
              <Kbd>S</Kbd> <span>зберегти ·</span>
              <Kbd>H</Kbd> <span>приховати ·</span>
              <Kbd>A</Kbd> <span>в чергу AI ·</span>
              <Kbd>Enter</Kbd> <span>відкрити</span>
            </span>
          </div>

          {incomingLoading && (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-24 w-full rounded-xl" />
              ))}
            </div>
          )}

          {incomingError && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">
              Не вдалося завантажити нові оголошення.
            </div>
          )}

          {!incomingLoading && !incomingError && incomingItems.length === 0 && (
            <Empty className="border py-12">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Inbox />
                </EmptyMedia>
                <EmptyTitle>Усі оголошення переглянуто</EmptyTitle>
                <EmptyDescription>
                  Нові варіанти з&apos;являються тут автоматично після
                  синхронізації.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {!incomingLoading && !incomingError && incomingItems.length > 0 && (
            <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
              {incomingItems.map((flat, index) => {
                const isSelected = index === clampedIndex;
                const address = flat.street
                  ? `${flat.street}${flat.house ? `, ${flat.house}` : ""}`
                  : flat.title || flat.district;
                const firstNote = flat.geminiNotes?.[0];
                const scoreMeta = getScoreMeta(flat.score);
                const checked = isGeminiChecked(flat);

                return (
                  <div
                    key={flat.id}
                    ref={(el) => {
                      itemRefs.current[index] = el;
                    }}
                    onClick={() => setSelectedIndex(index)}
                    className={cn(
                      "flex cursor-pointer flex-col gap-3 px-4 py-3.5 transition-colors sm:flex-row sm:items-center",
                      isSelected ? "bg-accent/55" : "hover:bg-muted/30"
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3.5">
                      <div className="h-20 w-28 shrink-0 overflow-hidden rounded-lg bg-muted">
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
                          <span className="text-base font-semibold tracking-tight tabular-nums">
                            {formatMoney(flat.priceUah, "UAH")}
                          </span>
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {formatMoney(flat.priceUsd, "USD")}
                          </span>
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                              scoreMeta.badgeClass
                            )}
                          >
                            {scoreMeta.label}
                          </span>
                          {checked ? (
                            <GeminiBadge compact />
                          ) : flat.recheckRequested ? (
                            <GeminiBadge compact queued />
                          ) : null}
                          {(flat.internetPhoto || flat.newAccount) && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-2 py-0.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                              <AlertTriangle className="h-3 w-3" />
                              {flat.internetPhoto
                                ? "Фото з мережі"
                                : "Новий акаунт"}
                            </span>
                          )}
                        </div>

                        <div className="truncate text-sm font-medium text-foreground">
                          {address}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <SourceLogo
                              source={flat.source}
                              sourceLabel={flat.sourceLabel}
                              className="h-3.5 w-3.5"
                            />
                            <span>{getSourceLabel(flat)}</span>
                          </span>
                          {formatFlatSpecs(flat) && (
                            <>
                              <span>·</span>
                              <span>{formatFlatSpecs(flat)}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{formatPublishedDate(flat.publishedAt)}</span>
                        </div>

                        {firstNote && (
                          <p className="line-clamp-1 text-xs text-muted-foreground">
                            {firstNote}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-end gap-1.5">
                      {!checked && !flat.recheckRequested && (
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={enqueueSingleMutation.isPending}
                          onClick={(e) => {
                            e.stopPropagation();
                            enqueueSingleMutation.mutate(flat.id);
                          }}
                          title="Додати в чергу Gemini (A)"
                          className="gap-1"
                        >
                          <GeminiIcon className="h-3 w-3" />
                          AI
                        </Button>
                      )}
                      <Button
                        size="xs"
                        variant={
                          flat.status === "saved" ? "default" : "outline"
                        }
                        disabled={statusMutation.isPending}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTriage(flat.id, "saved");
                        }}
                        className="gap-1"
                      >
                        <Heart className="h-3 w-3" />
                        Зберегти
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={statusMutation.isPending}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTriage(flat.id, "hidden");
                        }}
                        title="Приховати (H)"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                      </Button>
                      <Link
                        href={`/flats/${encodeURIComponent(flat.id)}`}
                        onClick={(e) => e.stopPropagation()}
                        className={buttonVariants({
                          variant: "ghost",
                          size: "xs",
                        })}
                        title="Відкрити (Enter)"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function QueuePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl px-4 py-6 text-sm text-muted-foreground">
          Завантаження черги...
        </div>
      }
    >
      <QueueContent />
    </Suspense>
  );
}
