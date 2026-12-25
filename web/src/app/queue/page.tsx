"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCheck,
  ExternalLink,
  EyeOff,
  Heart,
  Home,
  Inbox,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { GeminiBadge } from "@/components/flats/gemini-badge";
import { SourceBadge } from "@/components/flats/source-badge";
import { getCardThumbUrl, isGeminiChecked } from "@/components/flats/flat-utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { FlatListing, FlatStatus } from "@/types/flat";

interface QueueResponse {
  items?: FlatListing[];
  listings?: FlatListing[];
  unreadCount?: number;
}

function formatUah(value: number): string {
  return `${Math.round(value).toLocaleString("uk-UA")} ₴`;
}

function scoreBadgeClass(score: number): string {
  if (score >= 4) return "bg-emerald-600 text-white hover:bg-emerald-600";
  if (score === 3) return "bg-amber-500 text-white hover:bg-amber-500";
  return "bg-rose-600 text-white hover:bg-rose-600";
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

export default function QueuePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [selectedIndex, setSelectedIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);

  const { data, isLoading, isError } = useQuery<QueueResponse>({
    queryKey: ["queue"],
    queryFn: async () => {
      const res = await fetch("/api/queue");
      if (!res.ok) throw new Error(`Failed to fetch queue (${res.status})`);
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const items = useMemo(
    () => data?.items ?? data?.listings ?? [],
    [data]
  );
  const unreadCount =
    data?.unreadCount ?? items.filter((item) => item.status === "new").length;

  const clampedIndex =
    items.length === 0 ? 0 : Math.min(selectedIndex, items.length - 1);

  const markAllSeenMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/queue/mark-seen", { method: "POST" });
      if (!res.ok) throw new Error("Failed to mark queue as seen");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
      queryClient.invalidateQueries({ queryKey: ["flats"] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: FlatStatus }) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("Failed to update flat status");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
      queryClient.invalidateQueries({ queryKey: ["flats"] });
    },
  });

  const handleTriage = useCallback(
    (id: string, status: FlatStatus) => {
      statusMutation.mutate({ id, status });
    },
    [statusMutation]
  );

  useEffect(() => {
    const el = itemRefs.current[clampedIndex];
    if (el) {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [clampedIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (items.length === 0) return;

      const key = e.key.toLowerCase();
      const current = items[clampedIndex];
      if (!current) return;

      if (key === "j") {
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(prev + 1, items.length - 1));
      } else if (key === "k") {
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 1, 0));
      } else if (key === "s") {
        e.preventDefault();
        handleTriage(current.id, "saved");
      } else if (key === "h") {
        e.preventDefault();
        handleTriage(current.id, "hidden");
      } else if (e.key === "Enter") {
        e.preventDefault();
        router.push(`/flats/${encodeURIComponent(current.id)}`);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [items, clampedIndex, handleTriage, router]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Incoming Queue</h1>
          <Badge variant={unreadCount > 0 ? "destructive" : "secondary"}>
            {unreadCount} unread
          </Badge>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-muted-foreground sm:inline">
            Keys: <kbd className="rounded border px-1 py-0.5">J</kbd>/
            <kbd className="rounded border px-1 py-0.5">K</kbd> move ·{" "}
            <kbd className="rounded border px-1 py-0.5">S</kbd> save ·{" "}
            <kbd className="rounded border px-1 py-0.5">H</kbd> hide ·{" "}
            <kbd className="rounded border px-1 py-0.5">Enter</kbd> open
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={unreadCount === 0 || markAllSeenMutation.isPending}
            onClick={() => markAllSeenMutation.mutate()}
          >
            <CheckCheck className="h-4 w-4" />
            Позначити все переглянутим
          </Button>
        </div>
      </div>

      {isLoading && (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-32 animate-pulse rounded-xl border bg-muted/40"
            />
          ))}
        </div>
      )}

      {isError && (
        <Card className="p-6 text-sm text-destructive">
          Не вдалося завантажити чергу.
        </Card>
      )}

      {!isLoading && !isError && items.length === 0 && (
        <Card className="flex flex-col items-center justify-center gap-2 p-12 text-center">
          <Inbox className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm font-medium">Черга порожня</p>
          <p className="text-xs text-muted-foreground">
            Нові оголошення з&apos;являються тут кожні 30 с.
          </p>
        </Card>
      )}

      <div className="space-y-3">
        {items.map((flat, index) => {
          const isSelected = index === clampedIndex;
          const isUnread = flat.status === "new";
          const streetLabel = flat.street
            ? `${flat.street}${flat.house ? `, ${flat.house}` : ""}`
            : flat.district;
          const firstNote = flat.geminiNotes?.[0];

          return (
            <div
              key={flat.id}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              onClick={() => setSelectedIndex(index)}
            >
              <Card
                className={cn(
                  "flex flex-col gap-4 p-4 transition-colors sm:flex-row sm:items-center",
                  isSelected && "ring-2 ring-primary",
                  isUnread && "border-l-4 border-l-primary"
                )}
              >
                <div className="relative h-24 w-full shrink-0 overflow-hidden rounded-lg bg-muted sm:w-32">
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
                      <Home className="h-6 w-6" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <SourceBadge source={flat.source} sourceLabel={flat.sourceLabel} />
                    <Badge className={scoreBadgeClass(flat.score)}>
                      {flat.score}/5
                    </Badge>
                    {isGeminiChecked(flat) && <GeminiBadge compact />}
                    {isUnread && <Badge variant="secondary">New</Badge>}
                    {flat.internetPhoto && (
                      <Badge variant="destructive" className="gap-1">
                        <AlertTriangle className="h-3 w-3" />
                        Internet photo
                      </Badge>
                    )}
                    {flat.newAccount && (
                      <Badge variant="destructive" className="gap-1">
                        <AlertTriangle className="h-3 w-3" />
                        New account
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-lg font-semibold">
                      {formatUah(flat.priceUah)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      ${Math.round(flat.priceUsd).toLocaleString("en-US")}
                    </span>
                    <span className="truncate text-sm font-medium text-foreground">
                      {streetLabel}
                    </span>
                  </div>

                  {firstNote && (
                    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                      <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                      <span className="line-clamp-2">{firstNote}</span>
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant={flat.status === "saved" ? "default" : "outline"}
                      disabled={statusMutation.isPending}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTriage(flat.id, "saved");
                      }}
                    >
                      <Heart className="h-3.5 w-3.5" />
                      Save (S)
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={statusMutation.isPending}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTriage(flat.id, "hidden");
                      }}
                    >
                      <EyeOff className="h-3.5 w-3.5" />
                      Hide (H)
                    </Button>
                  </div>

                  <Link
                    href={`/flats/${encodeURIComponent(flat.id)}`}
                    onClick={(e) => e.stopPropagation()}
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    Open
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </Card>
            </div>
          );
        })}
      </div>
    </div>
  );
}
