"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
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
  Play,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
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
import type { AiQueueResponse, FlatListing, FlatStatus } from "@/types/flat";

interface QueueResponse {
  items?: FlatListing[];
  listings?: FlatListing[];
  unreadCount?: number;
}

type QueueTab = "ai" | "incoming";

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

function QueueContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const initialTab: QueueTab =
    searchParams.get("tab") === "incoming" ? "incoming" : "ai";
  const [activeTab, setActiveTab] = useState<QueueTab>(initialTab);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  const {
    data: aiData,
    isLoading: aiLoading,
    isError: aiError,
    isFetching: aiFetching,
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
    () => incomingData?.items ?? incomingData?.listings ?? [],
    [incomingData]
  );
  const unreadCount =
    incomingData?.unreadCount ??
    incomingItems.filter((item) => item.status === "new").length;

  const activeJobs = aiData?.active ?? [];
  const historyJobs = aiData?.history ?? [];
  const uncheckedFlats = aiData?.unchecked ?? [];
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
      if (!res.ok) throw new Error("Не вдалося поставити в чергу");
      return res.json();
    },
    onSuccess: invalidateAll,
  });

  const enqueueBatchMutation = useMutation({
    mutationFn: async (listingIds: string[]) => {
      const res = await fetch("/api/ai-queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingIds }),
      });
      if (!res.ok) throw new Error("Не вдалося додати пакет у чергу");
      return res.json();
    },
    onSuccess: invalidateAll,
  });

  const cancelJobMutation = useMutation({
    mutationFn: async (listingId: string) => {
      const res = await fetch(
        `/api/flats/${encodeURIComponent(listingId)}/recheck`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error("Не вдалося скасувати");
      return res.json();
    },
    onSuccess: invalidateAll,
  });

  const markAllSeenMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/queue/mark-seen", { method: "POST" });
      if (!res.ok) throw new Error("Не вдалося оновити");
      return res.json();
    },
    onSuccess: invalidateAll,
  });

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
    onSuccess: invalidateAll,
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
        setSelectedIndex((prev) => Math.min(prev + 1, incomingItems.length - 1));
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
  }, [activeTab, incomingItems, clampedIndex, handleTriage, enqueueSingleMutation, router]);

  const handleRefresh = () => {
    refetchAi();
    refetchIncoming();
  };

  const handleBatchEnqueue = (count: number) => {
    const ids = uncheckedFlats.slice(0, count).map((f) => f.id);
    if (ids.length > 0) {
      enqueueBatchMutation.mutate(ids);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Черга AI та нові оголошення
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Статус перевірок Gemini AI (recheck_queue) та швидкий тріаж вхідних квартир
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={aiFetching || incomingFetching}
          className="gap-1.5"
        >
          <RefreshCw
            className={cn(
              "h-3.5 w-3.5",
              (aiFetching || incomingFetching) && "animate-spin"
            )}
          />
          Оновити
        </Button>
      </div>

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
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              style={{ width: `${checkedPct}%` }}
              className="h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-rose-500 transition-all duration-500"
            />
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-card p-3.5">
          <div className="text-xs text-muted-foreground">Очікують перевірки</div>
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
        onValueChange={(val) => setActiveTab(val as QueueTab)}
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
              <CheckCheck className="h-3.5 w-3.5" />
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
                  <span className="text-xs text-muted-foreground">
                    {activeJobs.length > 0
                      ? "Оновлюється кожні 5 с · послідовна обробка"
                      : "Черга обробляється воркером agy-runner"}
                  </span>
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
                        Додайте квартири зі списку нижче або натисніть «Запустити
                        Gemini» на будь-якій сторінці квартири.
                      </p>
                    </div>
                    {uncheckedFlats.length > 0 && (
                      <Button
                        size="sm"
                        disabled={enqueueBatchMutation.isPending}
                        onClick={() => handleBatchEnqueue(5)}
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
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Link>

                            {!isProcessing && (
                              <Button
                                size="xs"
                                variant="ghost"
                                disabled={cancelJobMutation.isPending}
                                onClick={() => cancelJobMutation.mutate(flat.id)}
                                title="Прибрати з черги"
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <X className="h-3.5 w-3.5" />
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
                <section className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold">
                        Неперевірені оголошення
                      </h2>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        (показано {uncheckedFlats.length} із{" "}
                        {stats.uncheckedListings})
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={enqueueBatchMutation.isPending}
                        onClick={() => handleBatchEnqueue(5)}
                        className="gap-1.5"
                      >
                        <GeminiIcon className="h-3 w-3" />
                        Додати 5 у чергу
                      </Button>
                    </div>
                  </div>

                  <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
                    {uncheckedFlats.slice(0, 12).map((flat) => {
                      const address = flat.street
                        ? `${flat.street}${flat.house ? `, ${flat.house}` : ""}`
                        : flat.title;

                      return (
                        <div
                          key={flat.id}
                          className="flex flex-col gap-3 px-4 py-2.5 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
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
                              <div className="flex flex-wrap items-baseline gap-x-2">
                                <Link
                                  href={`/flats/${encodeURIComponent(flat.id)}`}
                                  className="truncate text-sm font-medium hover:underline"
                                >
                                  {address}
                                </Link>
                                <span className="text-sm font-semibold tabular-nums">
                                  {formatMoney(flat.priceUah, "UAH")}
                                </span>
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
                                <span>{formatPublishedDate(flat.publishedAt)}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center justify-end gap-1.5">
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={enqueueSingleMutation.isPending}
                              onClick={() => enqueueSingleMutation.mutate(flat.id)}
                              className="gap-1.5"
                            >
                              <GeminiIcon className="h-3 w-3" />
                              В чергу
                            </Button>
                            <Link
                              href={`/flats/${encodeURIComponent(flat.id)}`}
                              className={buttonVariants({
                                variant: "ghost",
                                size: "xs",
                              })}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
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
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                            ) : (
                              <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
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
            <span>
              Клавіші: <kbd className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px]">J</kbd>/
              <kbd className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px]">K</kbd> навігація ·{" "}
              <kbd className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px]">S</kbd> зберегти ·{" "}
              <kbd className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px]">H</kbd> приховати ·{" "}
              <kbd className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px]">A</kbd> в чергу AI ·{" "}
              <kbd className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[11px]">Enter</kbd> відкрити
            </span>
          </div>

          {incomingLoading && (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-24 animate-pulse rounded-xl border bg-muted/40"
                />
              ))}
            </div>
          )}

          {incomingError && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">
              Не вдалося завантажити нові оголошення.
            </div>
          )}

          {!incomingLoading && !incomingError && incomingItems.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/80 bg-card/50 p-12 text-center">
              <Inbox className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm font-medium">Усі оголошення переглянуто</p>
              <p className="text-xs text-muted-foreground">
                Нові варіанти з&apos;являються тут автоматично після синхронізації.
              </p>
            </div>
          )}

          {!incomingLoading && !incomingError && incomingItems.length > 0 && (
            <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
              {incomingItems.map((flat, index) => {
                const isSelected = index === clampedIndex;
                const address = flat.street
                  ? `${flat.street}${flat.house ? `, ${flat.house}` : ""}`
                  : flat.district;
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
                      isSelected
                        ? "bg-accent/55"
                        : "hover:bg-muted/30"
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
                        variant={flat.status === "saved" ? "default" : "outline"}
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
