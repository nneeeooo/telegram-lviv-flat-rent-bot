"use client";

import * as React from "react";
import { AlertTriangle, EyeOff, Heart, ImageOff, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FlatListing, FlatStatus } from "@/types/flat";
import { Button } from "@/components/ui/button";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import { FlatPhoto } from "./flat-photo";
import { GeminiIcon } from "./gemini-badge";
import { SourceLogo } from "./source-badge";
import {
  HEATING_LABELS,
  REMONT_LABELS,
  formatFlatPrices,
  formatMoney,
  formatPublishedDate,
  formatRelativeDate,
  getCardThumbUrl,
  getScoreMeta,
  getSourceLabel,
  isGeminiChecked,
} from "./flat-utils";

export interface FlatCardProps {
  flat: FlatListing;
  currency?: "UAH" | "USD";
  selected?: boolean;
  medianPricePerSqm?: number | null;
  onSelect?: (flat: FlatListing) => void;
  onHover?: (id: string | null) => void;
  onStatusChange?: (id: string, nextStatus: FlatStatus) => void;
  onQuickRecheck?: (id: string) => void | Promise<void>;
}

const MAX_VISIBLE_DOTS = 5;

export const FlatCard = React.memo(function FlatCard({
  flat,
  currency = "UAH",
  selected = false,
  medianPricePerSqm = null,
  onSelect,
  onHover,
  onStatusChange,
  onQuickRecheck,
}: FlatCardProps) {
  const [carouselApi, setCarouselApi] = React.useState<CarouselApi>();
  const [currentSlide, setCurrentSlide] = React.useState(0);
  const [isQueueingAi, setIsQueueingAi] = React.useState(false);

  const photos = flat.photos.slice(0, 10);
  const scoreMeta = getScoreMeta(flat.score);
  const { primary, secondary } = formatFlatPrices(flat, currency);
  const isSaved = flat.status === "saved";
  const isHidden = flat.status === "hidden";
  const checked = isGeminiChecked(flat);
  const isAiQueued = flat.recheckRequested || isQueueingAi;

  const pricePerSqm =
    flat.area != null && flat.area > 0 && flat.priceUah > 0
      ? Math.round(flat.priceUah / flat.area)
      : null;
  const isGoodValue =
    pricePerSqm != null &&
    medianPricePerSqm != null &&
    medianPricePerSqm > 0 &&
    !flat.internetPhoto &&
    !flat.newAccount &&
    pricePerSqm <= medianPricePerSqm * 0.85;

  const safeSlide =
    photos.length > 0 ? Math.min(currentSlide, photos.length - 1) : 0;

  React.useEffect(() => {
    if (!carouselApi) return;
    const onSlideSelect = () => setCurrentSlide(carouselApi.selectedScrollSnap());
    queueMicrotask(onSlideSelect);
    carouselApi.on("select", onSlideSelect);
    carouselApi.on("reInit", onSlideSelect);
    return () => {
      carouselApi.off("select", onSlideSelect);
      carouselApi.off("reInit", onSlideSelect);
    };
  }, [carouselApi]);

  const addressLine = flat.street
    ? [flat.street, flat.house].filter(Boolean).join(", ")
    : flat.title;

  const specsLine = [
    flat.studio ? "Студія" : flat.rooms != null ? `${flat.rooms} кімн.` : null,
    flat.area != null ? `${flat.area} м²` : null,
    flat.floor != null
      ? flat.floorsTotal != null
        ? `${flat.floor}/${flat.floorsTotal} пов.`
        : `${flat.floor} пов.`
      : null,
    flat.remont !== "unknown" ? REMONT_LABELS[flat.remont] : null,
    flat.heating !== "unknown" ? HEATING_LABELS[flat.heating] : null,
  ]
    .filter((item): item is string => Boolean(item))
    .join(" · ");

  const dotCount = Math.min(photos.length, MAX_VISIBLE_DOTS);
  const dotWindowStart =
    photos.length <= MAX_VISIBLE_DOTS
      ? 0
      : Math.max(
          0,
          Math.min(safeSlide - 2, photos.length - MAX_VISIBLE_DOTS)
        );

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect?.(flat);
    }
  };

  const handleQuickRecheckClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!onQuickRecheck || isAiQueued) return;
    setIsQueueingAi(true);
    Promise.resolve(onQuickRecheck(flat.id))
      .catch(() => {
        // Parent mutation handles error feedback.
      })
      .finally(() => {
        setIsQueueingAi(false);
      });
  };

  return (
    <article
      data-flat-id={flat.id}
      tabIndex={0}
      onMouseEnter={() => onHover?.(flat.id)}
      onMouseLeave={() => onHover?.(null)}
      onClick={() => onSelect?.(flat)}
      onKeyDown={handleCardKeyDown}
      className={cn(
        "group/card flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-border/70 bg-card text-card-foreground shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        selected &&
          "border-primary/65 shadow-md ring-2 ring-primary/25 dark:ring-primary/35",
        isHidden && "opacity-55 hover:opacity-80"
      )}
    >
      {/* Photo carousel */}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
        {photos.length > 0 ? (
          <Carousel
            setApi={setCarouselApi}
            opts={{ loop: photos.length > 1 }}
            className="h-full w-full"
          >
            <CarouselContent className="ml-0 h-full">
              {photos.map((src, idx) => {
                const isNear =
                  idx === safeSlide ||
                  idx === (safeSlide + 1) % photos.length ||
                  idx === (safeSlide - 1 + photos.length) % photos.length;
                return (
                  <CarouselItem key={`${src}-${idx}`} className="h-full pl-0">
                    {isNear ? (
                      <FlatPhoto
                        src={getCardThumbUrl(src)}
                        alt={`${addressLine} фото ${idx + 1}`}
                        mode="smart"
                        loading="lazy"
                      />
                    ) : (
                      <div className="h-full w-full bg-muted" />
                    )}
                  </CarouselItem>
                );
              })}
            </CarouselContent>
            {photos.length > 1 && (
              <>
                <CarouselPrevious
                  aria-label="Попереднє фото"
                  onClick={(e) => {
                    e.stopPropagation();
                    carouselApi?.scrollPrev();
                  }}
                  className="left-2 h-7 w-7 border-0 bg-black/45 text-white opacity-0 backdrop-blur-md transition-opacity hover:bg-black/65 hover:text-white focus-visible:opacity-100 group-hover/card:opacity-100"
                />
                <CarouselNext
                  aria-label="Наступне фото"
                  onClick={(e) => {
                    e.stopPropagation();
                    carouselApi?.scrollNext();
                  }}
                  className="right-2 h-7 w-7 border-0 bg-black/45 text-white opacity-0 backdrop-blur-md transition-opacity hover:bg-black/65 hover:text-white focus-visible:opacity-100 group-hover/card:opacity-100"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11 bg-gradient-to-t from-black/50 via-black/15 to-transparent" />

                {/* Subtle pagination dots (up to 5 indicators) */}
                <div
                  className="absolute bottom-2.5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  {Array.from({ length: dotCount }).map((_, i) => {
                    const slideIdx = dotWindowStart + i;
                    const isActive = slideIdx === safeSlide;
                    const isEdgeSmall =
                      photos.length > MAX_VISIBLE_DOTS &&
                      ((i === 0 && dotWindowStart > 0) ||
                        (i === dotCount - 1 &&
                          dotWindowStart + dotCount < photos.length));
                    return (
                      <button
                        key={slideIdx}
                        type="button"
                        aria-label={`Фото ${slideIdx + 1}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          carouselApi?.scrollTo(slideIdx);
                        }}
                        className={cn(
                          "cursor-pointer rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white",
                          isActive
                            ? "h-1.5 w-2.5 bg-white shadow-xs"
                            : isEdgeSmall
                              ? "h-1 w-1 bg-white/45 hover:bg-white/75"
                              : "h-1.5 w-1.5 bg-white/55 hover:bg-white/85"
                        )}
                      />
                    );
                  })}
                </div>

                <span className="pointer-events-none absolute right-2.5 bottom-2 z-10 rounded-full bg-black/45 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white/90 backdrop-blur-xs">
                  {safeSlide + 1}/{photos.length}
                </span>
              </>
            )}
          </Carousel>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-muted/70 text-muted-foreground">
            <ImageOff className="h-6 w-6 opacity-50" />
            <span className="text-xs text-muted-foreground/80">Немає фото</span>
          </div>
        )}

        {/* Top-left: single crisp score pill */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums shadow-xs backdrop-blur-md",
              scoreMeta.badgeClass
            )}
          >
            {scoreMeta.label}
          </span>
        </div>

        {/* Top-right: sleek dark-glass quick actions */}
        <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={isSaved ? "Прибрати зі збережених" : "Зберегти"}
            onClick={(e) => {
              e.stopPropagation();
              onStatusChange?.(flat.id, isSaved ? "viewed" : "saved");
            }}
            className="h-7 w-7 rounded-full bg-black/40 text-white backdrop-blur-md transition-all hover:bg-black/65 hover:text-white focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <Heart
              className={cn(
                "h-3.5 w-3.5 transition-colors",
                isSaved ? "fill-rose-500 text-rose-500" : "text-white"
              )}
            />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={isHidden ? "Повернути з прихованих" : "Приховати"}
            onClick={(e) => {
              e.stopPropagation();
              onStatusChange?.(flat.id, isHidden ? "viewed" : "hidden");
            }}
            className="h-7 w-7 rounded-full bg-black/40 text-white backdrop-blur-md transition-all hover:bg-black/65 hover:text-white focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <EyeOff
              className={cn(
                "h-3.5 w-3.5 transition-colors",
                isHidden ? "text-rose-400" : "text-white"
              )}
            />
          </Button>
        </div>
      </div>

      {/* Scam warning strip */}
      {(flat.internetPhoto || flat.newAccount) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-rose-200/80 bg-rose-50/90 px-3.5 py-1.5 text-[11px] font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {flat.internetPhoto && <span>Фото з інтернету</span>}
          {flat.internetPhoto && flat.newAccount && <span>·</span>}
          {flat.newAccount && <span>Новий акаунт (1 день)</span>}
        </div>
      )}

      {/* Clean typographic body */}
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <div className="space-y-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-[17px] font-bold tracking-tight tabular-nums">
                {primary}
              </span>
              {flat.previousPriceUah != null &&
                flat.previousPriceUah !== flat.priceUah && (
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums",
                      flat.priceUah < flat.previousPriceUah
                        ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                        : "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                    )}
                  >
                    {flat.priceUah < flat.previousPriceUah ? "↓ -" : "↑ +"}
                    {formatMoney(
                      Math.abs(flat.priceUah - flat.previousPriceUah),
                      "UAH"
                    )}
                  </span>
                )}
            </div>
            <span
              title={formatPublishedDate(flat.publishedAt)}
              className="inline-flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-muted-foreground"
            >
              {flat.status === "new" && (
                <span
                  aria-label="Нове"
                  title="Нове оголошення"
                  className="h-1.5 w-1.5 rounded-full bg-sky-500"
                />
              )}
              <span>{formatRelativeDate(flat.publishedAt)}</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums text-muted-foreground">
            <span>{secondary}</span>
            {pricePerSqm != null && (
              <span className="text-muted-foreground/75">
                · {formatMoney(pricePerSqm, "UAH")}/м²
              </span>
            )}
            {isGoodValue && (
              <span
                title={`Нижче медіани ринку (${formatMoney(medianPricePerSqm!, "UAH")}/м²)`}
                className="rounded-full bg-emerald-500/12 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
              >
                Вигідно/м²
              </span>
            )}
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 truncate text-sm font-medium text-foreground">
              {addressLine}
            </div>
            {flat.inZone && (
              <span
                title="У зоні пошуку"
                className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span>У зоні</span>
              </span>
            )}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {[flat.district || null, specsLine || null].filter(Boolean).join(" · ")}
          </div>
        </div>

        {/* Hairline footer: Source (+ Owner) + Gemini status */}
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
              <SourceLogo
                source={flat.source}
                sourceLabel={flat.sourceLabel}
                className="h-3.5 w-3.5 shrink-0"
              />
              <span className="truncate">{getSourceLabel(flat)}</span>
            </span>
            {flat.seller === "owner" && (
              <>
                <span aria-hidden="true" className="text-muted-foreground/50">
                  ·
                </span>
                <span className="shrink-0 font-medium text-foreground/75">
                  Власник
                </span>
              </>
            )}
            {flat.phone && (
              <span
                title={`Телефон: ${flat.phone}`}
                aria-label="Є номер телефону"
                className="inline-flex shrink-0 items-center text-muted-foreground/70"
              >
                <Phone className="h-3 w-3" />
              </span>
            )}
          </div>

          {checked ? (
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400">
              <GeminiIcon className="h-3 w-3" />
              <span>Gemini</span>
            </span>
          ) : isAiQueued ? (
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
              <GeminiIcon className="h-3 w-3 animate-spin" />
              <span>В черзі AI</span>
            </span>
          ) : onQuickRecheck ? (
            <button
              type="button"
              aria-label="Запустити перевірку Gemini AI"
              onClick={handleQuickRecheckClick}
              className="group/ai -mr-1.5 inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground/75 transition-colors hover:bg-indigo-500/10 hover:text-indigo-600 focus-visible:bg-indigo-500/10 focus-visible:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:hover:text-indigo-400 dark:focus-visible:text-indigo-400"
            >
              <GeminiIcon className="h-3 w-3 opacity-40 grayscale transition-all group-hover/ai:opacity-100 group-hover/ai:grayscale-0 group-focus-visible/ai:opacity-100 group-focus-visible/ai:grayscale-0" />
              <span className="group-hover/ai:hidden group-focus-visible/ai:hidden">
                Без AI
              </span>
              <span className="hidden group-hover/ai:inline group-focus-visible/ai:inline">
                Запустити AI
              </span>
            </button>
          ) : (
            <span className="shrink-0 text-muted-foreground/70">Без AI</span>
          )}
        </div>
      </div>
    </article>
  );
});
