"use client";

import * as React from "react";
import { AlertTriangle, EyeOff, Heart, ImageOff } from "lucide-react";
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
  getCardThumbUrl,
  getScoreMeta,
  getSourceLabel,
  isGeminiChecked,
} from "./flat-utils";

interface FlatCardProps {
  flat: FlatListing;
  currency?: "UAH" | "USD";
  selected?: boolean;
  onSelect?: (flat: FlatListing) => void;
  onHover?: (id: string | null) => void;
  onStatusChange?: (id: string, nextStatus: FlatStatus) => void;
}

export const FlatCard = React.memo(function FlatCard({
  flat,
  currency = "UAH",
  selected = false,
  onSelect,
  onHover,
  onStatusChange,
}: FlatCardProps) {
  const [carouselApi, setCarouselApi] = React.useState<CarouselApi>();
  const [currentSlide, setCurrentSlide] = React.useState(0);

  const photos = flat.photos.slice(0, 10);
  const scoreMeta = getScoreMeta(flat.score);
  const { primary, secondary } = formatFlatPrices(flat, currency);
  const isSaved = flat.status === "saved";
  const isHidden = flat.status === "hidden";
  const checked = isGeminiChecked(flat);

  React.useEffect(() => {
    if (!carouselApi) return;
    const onSlideSelect = () => setCurrentSlide(carouselApi.selectedScrollSnap());
    onSlideSelect();
    carouselApi.on("select", onSlideSelect);
    return () => {
      carouselApi.off("select", onSlideSelect);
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

  return (
    <article
      onMouseEnter={() => onHover?.(flat.id)}
      onMouseLeave={() => onHover?.(null)}
      onClick={() => onSelect?.(flat)}
      className={cn(
        "group/card flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-border/70 bg-card text-card-foreground shadow-xs transition-all duration-200 hover:border-border hover:shadow-md",
        selected && "border-primary/60 ring-2 ring-primary/30",
        isHidden && "opacity-55"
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
                  idx === currentSlide ||
                  idx === (currentSlide + 1) % photos.length ||
                  idx === (currentSlide - 1 + photos.length) % photos.length;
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
                  onClick={(e) => {
                    e.stopPropagation();
                    carouselApi?.scrollPrev();
                  }}
                  className="left-2 h-7 w-7 border-0 bg-black/45 text-white opacity-0 backdrop-blur-md transition-opacity hover:bg-black/65 hover:text-white group-hover/card:opacity-100"
                />
                <CarouselNext
                  onClick={(e) => {
                    e.stopPropagation();
                    carouselApi?.scrollNext();
                  }}
                  className="right-2 h-7 w-7 border-0 bg-black/45 text-white opacity-0 backdrop-blur-md transition-opacity hover:bg-black/65 hover:text-white group-hover/card:opacity-100"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/45 to-transparent" />
                <span className="pointer-events-none absolute right-2.5 bottom-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium tabular-nums text-white backdrop-blur-xs">
                  {currentSlide + 1}/{photos.length}
                </span>
              </>
            )}
          </Carousel>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
            <ImageOff className="h-6 w-6 opacity-60" />
            <span className="text-xs">Немає фото</span>
          </div>
        )}

        {/* Top-left: single crisp score pill */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-1.5">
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
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={isSaved ? "Прибрати зі збережених" : "Зберегти"}
            onClick={(e) => {
              e.stopPropagation();
              onStatusChange?.(flat.id, isSaved ? "viewed" : "saved");
            }}
            className="h-7 w-7 rounded-full bg-black/40 text-white backdrop-blur-md hover:bg-black/60 hover:text-white"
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
            className="h-7 w-7 rounded-full bg-black/40 text-white backdrop-blur-md hover:bg-black/60 hover:text-white"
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
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="text-[17px] font-bold tracking-tight tabular-nums">
              {primary}
            </span>
            <span className="text-xs tabular-nums text-muted-foreground">
              {secondary}
            </span>
            {flat.previousPriceUah != null &&
              flat.previousPriceUah !== flat.priceUah && (
                <span
                  className={cn(
                    "inline-flex items-center rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums",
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
          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
            {formatPublishedDate(flat.publishedAt)}
          </span>
        </div>

        <div className="space-y-0.5">
          <div className="truncate text-sm font-medium text-foreground">
            {addressLine}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {[flat.district || null, specsLine || null].filter(Boolean).join(" · ")}
          </div>
        </div>

        {/* Hairline footer: Source + Gemini status */}
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
            <SourceLogo
              source={flat.source}
              sourceLabel={flat.sourceLabel}
              className="h-3.5 w-3.5"
            />
            <span className="truncate">{getSourceLabel(flat)}</span>
          </span>

          {checked ? (
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400">
              <GeminiIcon className="h-3 w-3" />
              <span>Gemini</span>
            </span>
          ) : flat.recheckRequested ? (
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
              <GeminiIcon className="h-3 w-3 animate-spin" />
              <span>В черзі AI</span>
            </span>
          ) : (
            <span className="shrink-0 text-muted-foreground/70">Без AI</span>
          )}
        </div>
      </div>
    </article>
  );
});
