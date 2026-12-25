"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  EyeOff,
  Heart,
  ImageOff,
  MapPin,
  Maximize2,
  Phone,
  Save,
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
  formatFlatPrices,
  formatMoney,
  formatPublishedDate,
  getCardThumbUrl,
  getGoogleMapsUrl,
  getScoreMeta,
  isGeminiChecked,
} from "./flat-utils";

interface FlatDetailSheetProps {
  flat: FlatListing | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currency?: "UAH" | "USD";
  onUpdateFlat: (
    id: string,
    patch: { status?: FlatStatus; userNote?: string }
  ) => Promise<void> | void;
  onRecheck: (id: string) => Promise<void> | void;
  onPrevFlat?: () => void;
  onNextFlat?: () => void;
  currentIndex?: number;
  totalCount?: number;
  isUpdating?: boolean;
  isRechecking?: boolean;
}

const ALL_STATUSES: FlatStatus[] = ["new", "viewed", "saved", "contacted", "hidden"];

const SHEET_HALF_SCREEN_CLASS =
  "flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:md:w-[50vw] data-[side=right]:sm:max-w-none data-[side=right]:md:min-w-[560px]";

export function FlatDetailSheet({
  flat,
  open,
  onOpenChange,
  currency = "UAH",
  onUpdateFlat,
  onRecheck,
  onPrevFlat,
  onNextFlat,
  currentIndex,
  totalCount,
  isUpdating = false,
  isRechecking = false,
}: FlatDetailSheetProps) {
  const [noteDraft, setNoteDraft] = React.useState<{ id: string; text: string } | null>(null);
  const [carouselApi, setCarouselApi] = React.useState<CarouselApi>();
  const [slideState, setSlideState] = React.useState<{ id: string; idx: number }>({
    id: "",
    idx: 0,
  });
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);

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
    if (!open || !carouselApi || !flat || flat.photos.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") return;
      if (e.key === "ArrowRight") {
        carouselApi.scrollNext();
      } else if (e.key === "ArrowLeft") {
        carouselApi.scrollPrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, carouselApi, flat]);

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
  const copiedPhone = copiedId === flat.id;

  const { primary, secondary } = formatFlatPrices(flat, currency);
  const scoreMeta = getScoreMeta(flat.score);
  const addressLine = flat.street
    ? [flat.street, flat.house].filter(Boolean).join(", ")
    : flat.title;
  const noteDirty = note !== flat.userNote;
  const pricePerSqm =
    flat.area && flat.area > 0 ? Math.round(flat.priceUah / flat.area) : null;
  const isSaved = flat.status === "saved";
  const isHidden = flat.status === "hidden";
  const rawText = flat.rawText?.trim() || "";
  const isLongText = rawText.length > 420;
  const visibleText =
    isLongText && !descExpanded ? `${rawText.slice(0, 420).trimEnd()}…` : rawText;

  const handleCopyPhone = async () => {
    if (!flat.phone) return;
    try {
      await navigator.clipboard.writeText(flat.phone);
      const id = flat.id;
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className={SHEET_HALF_SCREEN_CLASS}
      >
        <SheetHeader className="border-b px-5 py-3.5 pr-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <SheetTitle className="text-xl font-bold tracking-tight">
                {primary}
              </SheetTitle>
              <span className="text-xs font-normal text-muted-foreground">
                {secondary}
              </span>
              {pricePerSqm && (
                <span className="text-xs text-muted-foreground">
                  · {formatMoney(pricePerSqm, "UAH")}/м²
                </span>
              )}
              {flat.previousPriceUah != null && flat.previousPriceUah !== flat.priceUah && (
                <Badge
                  variant="outline"
                  className={cn(
                    "h-5 px-1.5 text-[11px] font-semibold",
                    flat.priceUah < flat.previousPriceUah
                      ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                      : "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                  )}
                >
                  {flat.priceUah < flat.previousPriceUah ? "↓ -" : "↑ +"}
                  {formatMoney(Math.abs(flat.priceUah - flat.previousPriceUah), "UAH")}
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {(onPrevFlat || onNextFlat) && (
                <div className="mr-1 inline-flex items-center gap-0.5 rounded-md border px-1 py-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={!onPrevFlat}
                    onClick={onPrevFlat}
                    title="Попередня квартира"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  {typeof currentIndex === "number" && typeof totalCount === "number" && (
                    <span className="px-1 text-[11px] text-muted-foreground">
                      {currentIndex + 1}/{totalCount}
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={!onNextFlat}
                    onClick={onNextFlat}
                    title="Наступна квартира"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
              <Badge className={cn("text-xs", scoreMeta.badgeClass)}>
                {scoreMeta.label}
              </Badge>
              {isGeminiChecked(flat) ? (
                <GeminiBadge />
              ) : flat.recheckRequested ? (
                <GeminiBadge queued />
              ) : null}
              <SourceBadge source={flat.source} sourceLabel={flat.sourceLabel} />
              <Button
                type="button"
                variant={isSaved ? "default" : "outline"}
                size="icon-xs"
                title={isSaved ? "Прибрати зі збережених" : "Зберегти"}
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
                title={isHidden ? "Показати" : "Приховати"}
                disabled={isUpdating}
                onClick={() =>
                  onUpdateFlat(flat.id, { status: isHidden ? "viewed" : "hidden" })
                }
              >
                <EyeOff className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <SheetDescription className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-medium text-foreground">{addressLine}</span>
            <span>· {flat.district}</span>
            <span>· {formatPublishedDate(flat.publishedAt)}</span>
            <Badge
              variant="outline"
              className={cn(
                "ml-1 h-4 px-1.5 text-[10px]",
                flat.inZone
                  ? "border-emerald-300 text-emerald-700 dark:text-emerald-400"
                  : "text-muted-foreground"
              )}
            >
              {flat.inZone ? "У зоні" : "Поза зоною"}
            </Badge>
          </SheetDescription>
        </SheetHeader>

        {/* Scrollable content */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Full photo carousel + thumbnail strip */}
          <div className="space-y-2.5">
            <div className="relative h-[320px] w-full overflow-hidden rounded-xl bg-muted sm:h-[380px]">
              {flat.photos.length > 0 ? (
                <Carousel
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
                          onClick={() => setLightboxOpen(true)}
                        />
                      </CarouselItem>
                    ))}
                  </CarouselContent>
                  {flat.photos.length > 1 && (
                    <>
                      <CarouselPrevious className="left-2 bg-background/85 backdrop-blur-xs" />
                      <CarouselNext className="right-2 bg-background/85 backdrop-blur-xs" />
                      <span className="pointer-events-none absolute right-2 bottom-2 rounded-full bg-black/65 px-2.5 py-0.5 text-xs font-medium text-white">
                        {slide + 1} / {flat.photos.length}
                      </span>
                    </>
                  )}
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
                      "relative h-14 w-20 shrink-0 overflow-hidden rounded-md border transition-all",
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
                  <AlertTitle>🚨 КАРТИНКА З ІНТЕРНЕТУ</AlertTitle>
                  <AlertDescription>
                    Фото можуть бути взяті з інтернету або іншого оголошення.
                  </AlertDescription>
                </Alert>
              )}
              {flat.newAccount && (
                <Alert variant="destructive">
                  <AlertTriangle />
                  <AlertTitle>⚠️ 1-day account</AlertTitle>
                  <AlertDescription>
                    Новий акаунт продавця — перевірте документи перед завдатком.
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}

          {/* 4-tile LUN Spec Grid */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border bg-muted/30 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">Кімнати</div>
              <div className="text-sm font-semibold">
                {flat.studio
                  ? "Студія"
                  : flat.rooms != null
                    ? `${flat.rooms} кімн.`
                    : "Не вказано"}
              </div>
            </div>
            <div className="rounded-lg border bg-muted/30 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">Площа</div>
              <div className="text-sm font-semibold">
                {flat.area != null ? `${flat.area} м²` : "Не вказано"}
              </div>
            </div>
            <div className="rounded-lg border bg-muted/30 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">Поверх</div>
              <div className="text-sm font-semibold">
                {flat.floor != null
                  ? flat.floorsTotal != null
                    ? `${flat.floor} з ${flat.floorsTotal}`
                    : `${flat.floor}`
                  : "Не вказано"}
              </div>
            </div>
            <div className="rounded-lg border bg-muted/30 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">
                Опалення · {SELLER_LABELS[flat.seller]}
              </div>
              <div className="text-sm font-semibold">
                {HEATING_LABELS[flat.heating]}
              </div>
            </div>
          </div>

          {/* 2-column half-screen layout: AI + Description | Triage + Notes */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_0.85fr] xl:items-start">
            <div className="space-y-4">
              {/* AI Overview */}
              <AiOverview flat={flat} onRecheck={onRecheck} isRechecking={isRechecking} />

              {/* Listing description */}
              <div className="space-y-2 rounded-xl border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Опис оголошення
                  </h3>
                  {isLongText && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setExpandedId((prev) => (prev === flat.id ? null : flat.id))}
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
                  <p className="text-xs text-muted-foreground">Текст оголошення відсутній.</p>
                )}
              </div>
            </div>

            {/* One-click Status Pills & Personal Notes */}
            <div className="space-y-3 rounded-xl border bg-card p-4">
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
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Особисті нотатки
                </span>
                <Textarea
                  value={note}
                  onChange={(e) => setNoteDraft({ id: flat.id, text: e.target.value })}
                  placeholder="Думки після дзвінка або перегляду..."
                  rows={5}
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!noteDirty || isUpdating}
                    onClick={() => onUpdateFlat(flat.id, { userNote: note })}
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-background p-3">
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
                  title="Копіювати телефон"
                  onClick={handleCopyPhone}
                >
                  {copiedPhone ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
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

          <Link
            href={`/flats/${flat.id}`}
            className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Повна сторінка
          </Link>
        </div>
      </SheetContent>

      {/* Fullscreen Lightbox */}
      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent className="max-w-5xl border-none bg-black/95 p-2 text-white sm:max-w-5xl">
          <DialogTitle className="sr-only">
            {addressLine} — фото {slide + 1}
          </DialogTitle>
          {flat.photos[slide] && (
            <div className="relative flex h-[80vh] w-full items-center justify-center">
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
                    className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    onClick={() => carouselApi?.scrollNext()}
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
