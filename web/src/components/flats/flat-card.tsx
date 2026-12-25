"use client";

import * as React from "react";
import { EyeOff, Heart, ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FlatListing, FlatStatus } from "@/types/flat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import { GeminiBadge } from "./gemini-badge";
import { SourceBadge } from "./source-badge";
import {
  HEATING_LABELS,
  REMONT_LABELS,
  formatFlatPrices,
  formatMoney,
  formatPublishedDate,
  getCardThumbUrl,
  getScoreMeta,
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

  const specChips = [
    flat.studio ? "Студія" : flat.rooms != null ? `${flat.rooms} кімн.` : null,
    flat.area != null ? `${flat.area} м²` : null,
    flat.floor != null
      ? flat.floorsTotal != null
        ? `${flat.floor}/${flat.floorsTotal} пов.`
        : `${flat.floor} пов.`
      : null,
    flat.remont !== "unknown" ? REMONT_LABELS[flat.remont] : null,
    flat.heating !== "unknown" ? HEATING_LABELS[flat.heating] : null,
  ].filter((chip): chip is string => Boolean(chip));

  return (
    <Card
      size="sm"
      onMouseEnter={() => onHover?.(flat.id)}
      onMouseLeave={() => onHover?.(null)}
      onClick={() => onSelect?.(flat)}
      className={cn(
        "cursor-pointer gap-0 py-0 transition-all hover:-translate-y-0.5 hover:shadow-md",
        selected && "ring-2 ring-primary",
        isHidden && "opacity-60"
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
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={getCardThumbUrl(src)}
                        alt={`${addressLine} фото ${idx + 1}`}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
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
                  className="left-2 bg-background/85 backdrop-blur-xs opacity-0 transition-opacity group-hover/card:opacity-100"
                />
                <CarouselNext
                  onClick={(e) => {
                    e.stopPropagation();
                    carouselApi?.scrollNext();
                  }}
                  className="right-2 bg-background/85 backdrop-blur-xs opacity-0 transition-opacity group-hover/card:opacity-100"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/45 to-transparent" />
                <span className="pointer-events-none absolute right-2 bottom-2 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-medium tabular-nums text-white">
                  {currentSlide + 1} / {photos.length}
                </span>
              </>
            )}
          </Carousel>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
            <ImageOff className="h-6 w-6" />
            <span className="text-xs">Немає фото</span>
          </div>
        )}

        {/* Top-left overlay badges */}
        <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap items-center gap-1.5">
          <Badge className={cn("shadow-xs", scoreMeta.badgeClass)}>{scoreMeta.label}</Badge>
          <SourceBadge source={flat.source} sourceLabel={flat.sourceLabel} />
          {isGeminiChecked(flat) ? (
            <GeminiBadge compact className="pointer-events-auto" />
          ) : flat.recheckRequested ? (
            <GeminiBadge compact queued className="pointer-events-auto" />
          ) : null}
        </div>

        {/* Top-right quick actions */}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            aria-label={isSaved ? "Прибрати зі збережених" : "Зберегти"}
            onClick={(e) => {
              e.stopPropagation();
              onStatusChange?.(flat.id, isSaved ? "viewed" : "saved");
            }}
            className="rounded-full bg-background/90 shadow-xs backdrop-blur-xs hover:bg-background"
          >
            <Heart
              className={cn(
                "h-4 w-4 transition-colors",
                isSaved ? "fill-rose-500 text-rose-500" : "text-foreground"
              )}
            />
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            aria-label={isHidden ? "Повернути з прихованих" : "Приховати"}
            onClick={(e) => {
              e.stopPropagation();
              onStatusChange?.(flat.id, isHidden ? "viewed" : "hidden");
            }}
            className="rounded-full bg-background/90 shadow-xs backdrop-blur-xs hover:bg-background"
          >
            <EyeOff
              className={cn(
                "h-4 w-4 transition-colors",
                isHidden ? "text-destructive" : "text-foreground"
              )}
            />
          </Button>
        </div>
      </div>

      {/* Scam warning strip */}
      {(flat.internetPhoto || flat.newAccount) && (
        <div className="flex flex-wrap items-center gap-2 border-y border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {flat.internetPhoto && <span>🚨 КАРТИНКА З ІНТЕРНЕТУ</span>}
          {flat.newAccount && <span>⚠️ 1-day account</span>}
        </div>
      )}

      {/* Card body */}
      <div className="flex flex-col gap-2 p-3">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-lg font-bold tracking-tight tabular-nums">{primary}</span>
            <span className="text-xs tabular-nums text-muted-foreground">{secondary}</span>
            {flat.previousPriceUah != null && flat.previousPriceUah !== flat.priceUah && (
              <Badge
                variant="outline"
                className={cn(
                  "h-4 px-1.5 text-[10px] font-semibold",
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
          <span className="shrink-0 text-[11px] text-muted-foreground">
            {formatPublishedDate(flat.publishedAt)}
          </span>
        </div>

        <div className="line-clamp-1 text-sm font-medium text-foreground">
          {addressLine}
          {flat.district && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              · {flat.district}
            </span>
          )}
        </div>

        {specChips.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {specChips.map((chip) => (
              <Badge key={chip} variant="outline" className="h-5 rounded-md px-1.5 text-[11px]">
                {chip}
              </Badge>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
});
