"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  EyeOff,
  Heart,
  ImageOff,
  Link2,
  MapPin,
  Maximize2,
  Phone,
  Save,
  Wallet,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { FlatListing, FlatStatus } from "@/types/flat";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { AiOverview } from "./ai-overview";
import { FlatPhoto } from "./flat-photo";
import { GeminiBadge } from "./gemini-badge";
import { SourceBadge } from "./source-badge";
import {
  HEATING_LABELS,
  SELLER_LABELS,
  STATUS_LABELS,
  estimateMoveInCost,
  formatFlatPrices,
  formatMoney,
  formatPublishedDate,
  getCardThumbUrl,
  getGoogleMapsUrl,
  getScoreMeta,
  isGeminiChecked,
} from "./flat-utils";
import { shortStreetName } from "@/lib/streets";

export interface FlatDetailSheetProps {
  flat: FlatListing | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currency?: "UAH" | "USD";
  onUpdateFlat: (
    id: string,
    patch: { status?: FlatStatus; userNote?: string }
  ) => Promise<void> | void;
  onRecheck: (id: string) => Promise<void> | void;
  onCancelRecheck?: (id: string) => Promise<void> | void;
  onPrevFlat?: () => void;
  onNextFlat?: () => void;
  currentIndex?: number;
  totalCount?: number;
  isUpdating?: boolean;
  isRechecking?: boolean;
}

const ALL_STATUSES: FlatStatus[] = ["new", "viewed", "saved", "contacted", "hidden"];

const QUICK_NOTE_CHIPS = [
  "Комунальні: ",
  "Світло / опалення: ",
  "Перегляд: ",
  "Без тварин/дітей: ",
];

const SHEET_HALF_SCREEN_CLASS =
  "flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:md:w-[50vw] data-[side=right]:sm:max-w-none data-[side=right]:md:min-w-[560px]";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

export function FlatDetailSheet({
  flat,
  open,
  onOpenChange,
  currency = "UAH",
  onUpdateFlat,
  onRecheck,
  onCancelRecheck,
  onPrevFlat,
  onNextFlat,
  currentIndex,
  totalCount,
  isUpdating = false,
  isRechecking = false,
}: FlatDetailSheetProps) {
  const queryClient = useQueryClient();

  const [noteDraft, setNoteDraft] = React.useState<{ id: string; text: string } | null>(null);
  const [carouselApi, setCarouselApi] = React.useState<CarouselApi>();
  const [slideState, setSlideState] = React.useState<{ id: string; idx: number }>({
    id: "",
    idx: 0,
  });
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [copiedPhoneId, setCopiedPhoneId] = React.useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = React.useState<string | null>(null);
  const [savedNoteId, setSavedNoteId] = React.useState<string | null>(null);
  const [lightboxFlatId, setLightboxFlatId] = React.useState<string | null>(null);

  const phoneTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const linkTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedNoteTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (phoneTimerRef.current) clearTimeout(phoneTimerRef.current);
      if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
      if (savedNoteTimerRef.current) clearTimeout(savedNoteTimerRef.current);
    };
  }, []);

  const cancelRecheckMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}/recheck`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error(`Не вдалося скасувати (${res.status})`);
      }
      return res.json();
    },
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["flat", id] });
      queryClient.invalidateQueries({ queryKey: ["ai-queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    },
  });

  const lightboxOpen =
    open && flat !== null && lightboxFlatId === flat.id && flat.photos.length > 0;

  const isFlatQueued = Boolean(
    flat &&
      (flat.recheckRequested ||
        flat.recheckStatus === "pending" ||
        flat.recheckStatus === "processing")
  );

  React.useEffect(() => {
    if (!open || !flat || !isFlatQueued) return;
    const flatId = flat.id;
    const timer = setInterval(() => {
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["flat", flatId] });
      queryClient.invalidateQueries({ queryKey: ["ai-queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    }, 5_000);
    return () => clearInterval(timer);
  }, [open, flat, isFlatQueued, queryClient]);

  React.useEffect(() => {
    if (!carouselApi || !flat) return;
    const flatId = flat.id;
    const onSelect = () =>
      setSlideState({ id: flatId, idx: carouselApi.selectedScrollSnap() });
    queueMicrotask(onSelect);
    carouselApi.on("select", onSelect);
    return () => {
      carouselApi.off("select", onSelect);
    };
  }, [carouselApi, flat]);

  React.useEffect(() => {
    if (!open || !flat) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      const key = e.key.toLowerCase();
      const code = e.code;

      if (e.key === "ArrowRight") {
        if (flat.photos.length > 1) {
          e.preventDefault();
          carouselApi?.scrollNext();
        }
        return;
      }
      if (e.key === "ArrowLeft") {
        if (flat.photos.length > 1) {
          e.preventDefault();
          carouselApi?.scrollPrev();
        }
        return;
      }
      if (key === "f" || code === "KeyF") {
        if (flat.photos.length > 0) {
          e.preventDefault();
          setLightboxFlatId((prev) => (prev === flat.id ? null : flat.id));
        }
        return;
      }

      if (lightboxOpen) return;

      if (key === "j" || code === "KeyJ" || e.key === "ArrowDown") {
        if (onNextFlat) {
          e.preventDefault();
          onNextFlat();
        }
        return;
      }
      if (key === "k" || code === "KeyK" || e.key === "ArrowUp") {
        if (onPrevFlat) {
          e.preventDefault();
          onPrevFlat();
        }
        return;
      }
      if (key === "s" || code === "KeyS") {
        if (!isUpdating) {
          e.preventDefault();
          void onUpdateFlat(flat.id, {
            status: flat.status === "saved" ? "viewed" : "saved",
          });
        }
        return;
      }
      if (key === "h" || code === "KeyH") {
        if (!isUpdating) {
          e.preventDefault();
          void onUpdateFlat(flat.id, {
            status: flat.status === "hidden" ? "viewed" : "hidden",
          });
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    open,
    flat,
    carouselApi,
    lightboxOpen,
    onNextFlat,
    onPrevFlat,
    onUpdateFlat,
    isUpdating,
  ]);

  if (!flat) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className={SHEET_HALF_SCREEN_CLASS} />
      </Sheet>
    );
  }

  const note =
    noteDraft && noteDraft.id === flat.id ? noteDraft.text : flat.userNote;
  const slide = slideState.id === flat.id ? slideState.idx : 0;
  const descExpanded = expandedId === flat.id;
  const copiedPhone = copiedPhoneId === flat.id;
  const copiedLink = copiedLinkId === flat.id;
  const noteDirty = note !== flat.userNote;
  const noteSaved = savedNoteId === flat.id && !noteDirty;

  const { primary, secondary } = formatFlatPrices(flat, currency);
  const scoreMeta = getScoreMeta(flat.score);
  const addressLine = flat.street
    ? [flat.street, flat.house].filter(Boolean).join(", ")
    : flat.title;
  const pricePerSqm =
    flat.area && flat.area > 0 ? Math.round(flat.priceUah / flat.area) : null;
  const priceChanged =
    flat.previousPriceUah != null && flat.previousPriceUah !== flat.priceUah;
  const priceDropped =
    priceChanged && flat.priceUah < (flat.previousPriceUah ?? flat.priceUah);
  const isSaved = flat.status === "saved";
  const isHidden = flat.status === "hidden";
  const isQueued =
    flat.recheckRequested ||
    flat.recheckStatus === "pending" ||
    flat.recheckStatus === "processing";
  const rawText = flat.rawText?.trim() || "";
  const isLongText = rawText.length > 420;
  const visibleText =
    isLongText && !descExpanded ? `${rawText.slice(0, 420).trimEnd()}…` : rawText;

  const handleCopyPhone = async () => {
    if (!flat.phone) return;
    try {
      await navigator.clipboard.writeText(flat.phone);
      const id = flat.id;
      setCopiedPhoneId(id);
      if (phoneTimerRef.current) clearTimeout(phoneTimerRef.current);
      phoneTimerRef.current = setTimeout(
        () => setCopiedPhoneId((prev) => (prev === id ? null : prev)),
        1800
      );
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyLink = async () => {
    try {
      const fullUrl = `${window.location.origin}/flats/${encodeURIComponent(flat.id)}`;
      await navigator.clipboard.writeText(fullUrl);
      const id = flat.id;
      setCopiedLinkId(id);
      if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
      linkTimerRef.current = setTimeout(
        () => setCopiedLinkId((prev) => (prev === id ? null : prev)),
        1800
      );
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveNote = async () => {
    if (!noteDirty || isUpdating) return;
    const id = flat.id;
    try {
      await onUpdateFlat(id, { userNote: note });
      setSavedNoteId(id);
      if (savedNoteTimerRef.current) clearTimeout(savedNoteTimerRef.current);
      savedNoteTimerRef.current = setTimeout(
        () => setSavedNoteId((prev) => (prev === id ? null : prev)),
        2200
      );
    } catch {
      // parent mutation handles errors
    }
  };

  const handleCancelRecheck = (id: string) => {
    if (onCancelRecheck) {
      void onCancelRecheck(id);
      return;
    }
    cancelRecheckMutation.mutate(id);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className={SHEET_HALF_SCREEN_CLASS}>
        <SheetHeader className="gap-2 border-b border-border/70 px-5 py-3.5">
          {/* Row 1: Price + quick controls (padded right for close X) */}
          <div className="flex items-start justify-between gap-2 pr-9">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              <SheetTitle className="text-xl font-bold tracking-tight tabular-nums">
                {primary}
              </SheetTitle>
              <span className="text-xs font-normal tabular-nums text-muted-foreground">
                {secondary}
              </span>
              {pricePerSqm != null && (
                <span className="text-xs tabular-nums text-muted-foreground">
                  · {formatMoney(pricePerSqm, "UAH")}/м²
                </span>
              )}
              {priceChanged && flat.previousPriceUah != null && (
                <Badge
                  variant="outline"
                  className={cn(
                    "h-5 gap-0.5 px-1.5 text-[11px] font-semibold tabular-nums",
                    priceDropped
                      ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                      : "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                  )}
                >
                  {priceDropped ? (
                    <ArrowDown className="h-3 w-3" />
                  ) : (
                    <ArrowUp className="h-3 w-3" />
                  )}
                  {priceDropped ? "-" : "+"}
                  {formatMoney(Math.abs(flat.priceUah - flat.previousPriceUah), "UAH")}
                </Badge>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {(onPrevFlat || onNextFlat) && (
                <div className="mr-0.5 inline-flex items-center gap-0.5 rounded-md border border-border/70 bg-muted/30 px-1 py-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={!onPrevFlat}
                    onClick={onPrevFlat}
                    title="Попередня квартира (K / ↑)"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  {typeof currentIndex === "number" && typeof totalCount === "number" && (
                    <span className="px-1 text-[11px] tabular-nums text-muted-foreground">
                      {currentIndex + 1}/{totalCount}
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={!onNextFlat}
                    onClick={onNextFlat}
                    title="Наступна квартира (J / ↓)"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
              <Button
                type="button"
                variant={isSaved ? "default" : "outline"}
                size="icon-xs"
                title={isSaved ? "Прибрати зі збережених (S)" : "Зберегти (S)"}
                disabled={isUpdating}
                onClick={() =>
                  onUpdateFlat(flat.id, { status: isSaved ? "viewed" : "saved" })
                }
              >
                <Heart className={cn("h-3.5 w-3.5", isSaved && "fill-current")} />
              </Button>
              <Button
                type="button"
                variant={isHidden ? "secondary" : "outline"}
                size="icon-xs"
                title={isHidden ? "Показати (H)" : "Приховати (H)"}
                disabled={isUpdating}
                onClick={() =>
                  onUpdateFlat(flat.id, { status: isHidden ? "viewed" : "hidden" })
                }
              >
                <EyeOff className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {/* Row 2: Address + clean metadata badges */}
          <div className="space-y-1.5">
            <SheetDescription className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
              {flat.street ? (
                <Link
                  href={`/?streets=${encodeURIComponent(shortStreetName(flat.street))}`}
                  onClick={() => onOpenChange(false)}
                  title="Фільтрувати всі квартири на цій вулиці"
                  className="font-medium text-foreground underline-offset-2 hover:underline"
                >
                  {addressLine}
                </Link>
              ) : (
                <span className="font-medium text-foreground">{addressLine}</span>
              )}
              <span>· {flat.district}</span>
              <span className="tabular-nums">· {formatPublishedDate(flat.publishedAt)}</span>
            </SheetDescription>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge className={cn("text-xs tabular-nums", scoreMeta.badgeClass)}>
                {scoreMeta.label}
              </Badge>
              {isQueued ? (
                <GeminiBadge queued />
              ) : isGeminiChecked(flat) ? (
                <GeminiBadge />
              ) : null}
              <SourceBadge source={flat.source} sourceLabel={flat.sourceLabel} />
              <Badge
                variant="outline"
                className={cn(
                  "h-5 px-1.5 text-[11px]",
                  flat.inZone
                    ? "border-emerald-300/90 bg-emerald-50/70 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-300"
                    : "border-border/70 text-muted-foreground"
                )}
              >
                {flat.inZone ? "У зоні" : "Поза зоною"}
              </Badge>
            </div>
          </div>
        </SheetHeader>

        {/* Scrollable content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Full photo carousel + thumbnail strip */}
          <div className="space-y-2.5">
            <div className="relative h-[320px] w-full overflow-hidden rounded-xl border border-border/70 bg-muted sm:h-[380px]">
              {flat.photos.length > 0 ? (
                <Carousel
                  key={flat.id}
                  setApi={setCarouselApi}
                  opts={{ loop: flat.photos.length > 1 }}
                  className="h-full w-full"
                >
                  <CarouselContent className="ml-0 h-full">
                    {flat.photos.map((src, idx) => (
                      <CarouselItem key={`${src}-${idx}`} className="h-full pl-0">
                        <FlatPhoto
                          src={src}
                          alt={`${addressLine} фото ${idx + 1}`}
                          mode="contain"
                          loading={idx === 0 ? "eager" : "lazy"}
                          onClick={() => setLightboxFlatId(flat.id)}
                        />
                      </CarouselItem>
                    ))}
                  </CarouselContent>
                  {flat.photos.length > 1 && (
                    <>
                      <CarouselPrevious className="left-2 bg-background/85 backdrop-blur-xs" />
                      <CarouselNext className="right-2 bg-background/85 backdrop-blur-xs" />
                      <span className="pointer-events-none absolute right-2 bottom-2 rounded-full bg-black/65 px-2.5 py-0.5 text-xs font-medium tabular-nums text-white">
                        {slide + 1} / {flat.photos.length}
                      </span>
                    </>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon-xs"
                    onClick={() => setLightboxFlatId(flat.id)}
                    title="На весь екран (F)"
                    aria-label="Відкрити фото на весь екран"
                    className="absolute right-2 top-2 z-20 rounded-full bg-black/55 text-white backdrop-blur-xs hover:bg-black/75 hover:text-white"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </Button>
                </Carousel>
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                  <ImageOff className="h-8 w-8" />
                  <span className="text-xs">Немає фото</span>
                </div>
              )}
            </div>

            {flat.photos.length > 1 && (
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {flat.photos.map((src, idx) => (
                  <button
                    key={`thumb-${idx}`}
                    type="button"
                    onClick={() => carouselApi?.scrollTo(idx)}
                    className={cn(
                      "relative h-14 w-20 shrink-0 overflow-hidden rounded-md border border-border/70 transition-all",
                      idx === slide
                        ? "ring-2 ring-primary ring-offset-1"
                        : "opacity-65 hover:opacity-100"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={getCardThumbUrl(src)}
                      alt={`Мініатюра ${idx + 1}`}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Scam alerts */}
          {(flat.internetPhoto || flat.newAccount) && (
            <div className="space-y-2">
              {flat.internetPhoto && (
                <Alert variant="destructive">
                  <AlertTriangle />
                  <AlertTitle>Фото з інтернету</AlertTitle>
                  <AlertDescription>
                    Фото можуть бути взяті з інтернету або іншого оголошення.
                  </AlertDescription>
                </Alert>
              )}
              {flat.newAccount && (
                <Alert variant="destructive">
                  <AlertTriangle />
                  <AlertTitle>Новий акаунт (1 день)</AlertTitle>
                  <AlertDescription>
                    Новий акаунт продавця — перевірте документи перед завдатком.
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}

          {/* 4-tile LUN Spec Grid */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">Кімнати</div>
              <div className="text-sm font-semibold">
                {flat.studio
                  ? "Студія"
                  : flat.rooms != null
                    ? `${flat.rooms} кімн.`
                    : "Не вказано"}
              </div>
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">Площа</div>
              <div className="text-sm font-semibold tabular-nums">
                {flat.area != null ? `${flat.area} м²` : "Не вказано"}
              </div>
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">Поверх</div>
              <div className="text-sm font-semibold tabular-nums">
                {flat.floor != null
                  ? flat.floorsTotal != null
                    ? `${flat.floor} з ${flat.floorsTotal}`
                    : `${flat.floor}`
                  : "Не вказано"}
              </div>
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">
                Опалення · {SELLER_LABELS[flat.seller]}
              </div>
              <div className="text-sm font-semibold">
                {HEATING_LABELS[flat.heating]}
              </div>
            </div>
          </div>

          {/* Move-in cost estimator */}
          {flat.priceUah > 0 && (() => {
            const est = estimateMoveInCost(flat);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/25 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Wallet className="h-3.5 w-3.5 shrink-0 text-foreground/70" />
                  <span>{est.label}</span>
                </div>
                <span className="font-semibold tabular-nums text-foreground">
                  Старт:{" "}
                  {est.totalMinUah === est.totalMaxUah
                    ? `~${formatMoney(est.totalMinUah, "UAH")}`
                    : `${formatMoney(est.totalMinUah, "UAH")}–${formatMoney(est.totalMaxUah, "UAH")}`}
                </span>
              </div>
            );
          })()}

          {/* 2-column half-screen layout: AI + Description | Triage + Notes */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_0.85fr] xl:items-start">
            <div className="space-y-4">
              {/* AI Overview */}
              <AiOverview
                flat={flat}
                onRecheck={onRecheck}
                onCancelRecheck={handleCancelRecheck}
                isRechecking={isRechecking}
                isCancellingRecheck={cancelRecheckMutation.isPending}
              />

              {/* Listing description */}
              <div className="space-y-2 rounded-xl border border-border/70 bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Опис оголошення
                  </h3>
                  {isLongText && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        setExpandedId((prev) => (prev === flat.id ? null : flat.id))
                      }
                    >
                      {descExpanded ? "Згорнути" : "Читати повністю"}
                    </Button>
                  )}
                </div>
                <p className="text-sm font-medium">{flat.title}</p>
                {visibleText ? (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/85">
                    {visibleText}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Текст оголошення відсутній.
                  </p>
                )}
              </div>
            </div>

            {/* One-click Status Pills & Personal Notes */}
            <div className="space-y-3 rounded-xl border border-border/70 bg-card p-4">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Статус
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_STATUSES.map((st) => (
                    <Button
                      key={st}
                      type="button"
                      size="xs"
                      variant={flat.status === st ? "default" : "outline"}
                      disabled={isUpdating}
                      onClick={() => onUpdateFlat(flat.id, { status: st })}
                    >
                      {STATUS_LABELS[st]}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Особисті нотатки
                  </span>
                  {noteSaved && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <Check className="h-3 w-3" />
                      Збережено
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {QUICK_NOTE_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        const prefix = note.trim() ? `${note.trimEnd()}\n` : "";
                        setNoteDraft({ id: flat.id, text: `${prefix}${chip}` });
                        if (savedNoteId === flat.id) setSavedNoteId(null);
                      }}
                      className="cursor-pointer rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      + {chip.replace(/:\s*$/, "")}
                    </button>
                  ))}
                </div>
                <Textarea
                  value={note}
                  onChange={(e) => {
                    setNoteDraft({ id: flat.id, text: e.target.value });
                    if (savedNoteId === flat.id) setSavedNoteId(null);
                  }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleSaveNote();
                    }
                  }}
                  placeholder="Думки після дзвінка або перегляду..."
                  rows={5}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    Ctrl+Enter для збереження
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!noteDirty || isUpdating}
                    onClick={() => void handleSaveNote()}
                  >
                    <Save className="h-3.5 w-3.5" />
                    Зберегти нотатку
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky bottom contact bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-background p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {flat.phone && (
              <>
                <a
                  href={`tel:${flat.phone}`}
                  className={cn(buttonVariants({ variant: "default", size: "sm" }))}
                >
                  <Phone className="h-3.5 w-3.5" />
                  {flat.phone}
                </a>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  title={copiedPhone ? "Телефон скопійовано" : "Копіювати телефон"}
                  aria-label="Копіювати телефон"
                  onClick={handleCopyPhone}
                >
                  {copiedPhone ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </Button>
              </>
            )}
            <a
              href={flat.url}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Оригінал
            </a>
            <a
              href={getGoogleMapsUrl(flat)}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <MapPin className="h-3.5 w-3.5" />
              Maps
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyLink}
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Link2 className="h-3.5 w-3.5" />
              )}
              {copiedLink ? "Скопійовано" : "Копіювати посилання"}
            </Button>
            <Link
              href={`/flats/${encodeURIComponent(flat.id)}`}
              className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Повна сторінка
            </Link>
          </div>
        </div>
      </SheetContent>

      {/* Fullscreen Lightbox */}
      <Dialog
        open={lightboxOpen}
        onOpenChange={(nextOpen) =>
          setLightboxFlatId(nextOpen ? flat.id : null)
        }
      >
        <DialogContent
          showCloseButton={false}
          className="max-w-5xl border-none bg-black/95 p-2 text-white ring-0 sm:max-w-5xl"
        >
          <DialogTitle className="sr-only">
            {addressLine} — фото {slide + 1}
          </DialogTitle>
          {flat.photos[slide] && (
            <div className="relative flex h-[80vh] w-full items-center justify-center">
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                onClick={() => setLightboxFlatId(null)}
                aria-label="Закрити перегляд"
                title="Закрити (Esc / F)"
                className="absolute top-2 right-2 z-20 rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                <X className="h-4 w-4" />
              </Button>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={flat.photos[slide]}
                alt={`${addressLine} фото ${slide + 1}`}
                className="max-h-full max-w-full object-contain"
              />
              {flat.photos.length > 1 && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    onClick={() => carouselApi?.scrollPrev()}
                    aria-label="Попереднє фото"
                    className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    onClick={() => carouselApi?.scrollNext()}
                    aria-label="Наступне фото"
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </Button>
                  <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-xs tabular-nums">
                    {slide + 1} / {flat.photos.length}
                  </span>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Sheet>
  );
}
