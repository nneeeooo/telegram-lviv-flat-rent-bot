"use client";

import * as React from "react";
import { AlertTriangle, EyeOff, Heart, ImageOff, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FlatListing, FlatStatus } from "@/types/flat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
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

  React.useEffect(() => {
    if (!carouselApi) return;
    const syncSlide = () => setCurrentSlide(carouselApi.selectedScrollSnap());
    queueMicrotask(syncSlide);
    carouselApi.on("select", syncSlide);
    carouselApi.on("reInit", syncSlide);
    return () => {
      carouselApi.off("select", syncSlide);
      carouselApi.off("reInit", syncSlide);
    };
  }, [carouselApi]);

  const safeSlide =
    photos.length > 0 ? Math.min(currentSlide, photos.length - 1) : 0;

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

  const dotWindowStart =
    photos.length <= MAX_VISIBLE_DOTS
      ? 0
      : Math.max(
          0,
          Math.min(
            safeSlide - Math.floor(MAX_VISIBLE_DOTS / 2),
            photos.length - MAX_VISIBLE_DOTS
          )
        );
  const dotCount = Math.min(photos.length, MAX_VISIBLE_DOTS);

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect?.(flat);
    }
  };

  const handleQuickRecheckClick = async (
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    if (!onQuickRecheck || isAiQueued) return;
    setIsQueueingAi(true);
    try {
      await onQuickRecheck(flat.id);
    } catch {
      // handled upstream
    } finally {
      setIsQueueingAi(false);
    }
  };

  return (
    <Card
      size="sm"
      data-flat-id={flat.id}
      tabIndex={0}
      onMouseEnter={() => onHover?.(flat.id)}
      onMouseLeave={() => onHover?.(null)}
      onClick={() => onSelect?.(flat)}
      onKeyDown={handleCardKeyDown}
      className={cn(
        "cursor-pointer gap-0 py-0 transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected && "ring-2 ring-primary",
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
                  idx === safeSlide ||
                  idx === (safeSlide + 1) % photos.length ||
                  idx === (safeSlide - 1 + photos.length) % photos.length;
                return (
                  <CarouselItem key={`${src}-${idx}`} className="h-full pl-0">
                    {isNear ? (
                      <FlatPhoto
                        src={getCardThumbUrl(src)}
                        alt={`${addressLine} фото ${idx + 1}`}
                        mode="contain"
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
                  className="left-2 h-7 w-7 border-0 bg-black/50 text-white opacity-0 backdrop-blur-sm transition-opacity hover:bg-black/70 hover:text-white group-hover/card:opacity-100 focus-visible:opacity-100"
                />
                <CarouselNext
                  aria-label="Наступне фото"
                  onClick={(e) => {
                    e.stopPropagation();
                    carouselApi?.scrollNext();
                  }}
                  className="right-2 h-7 w-7 border-0 bg-black/50 text-white opacity-0 backdrop-blur-sm transition-opacity hover:bg-black/70 hover:text-white group-hover/card:opacity-100 focus-visible:opacity-100"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/50 to-transparent" />
                <div
                  aria-hidden="true"
                  className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1"
                >
                  {Array.from({ length: dotCount }).map((_, i) => {
                    const slideIdx = dotWindowStart + i;
                    const isActive = slideIdx === safeSlide;
                    return (
                      <button
                        key={slideIdx}
                        type="button"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.stopPropagation();
                          carouselApi?.scrollTo(slideIdx);
                        }}
                        className={cn(
                          "cursor-pointer rounded-full transition-all",
                          isActive
                            ? "h-1.5 w-2.5 bg-white"
                            : "size-1.5 bg-white/55 hover:bg-white/85"
                        )}
                      />
                    );
                  })}
                </div>
                <span className="pointer-events-none absolute right-2 bottom-2 z-10 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-white">
                  {safeSlide + 1}/{photos.length}
                </span>
              </>
            )}
          </Carousel>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
            <ImageOff className="size-6 opacity-50" />
            <span className="text-xs">Немає фото</span>
          </div>
        )}

        <div className="pointer-events-none absolute top-2.5 left-2.5 z-10">
          <Badge className={cn("tabular-nums shadow-xs", scoreMeta.badgeClass)}>
            {scoreMeta.label}
          </Badge>
        </div>

        <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={isSaved ? "Прибрати зі збережених" : "Зберегти"}
            onClick={(e) => {
              e.stopPropagation();
              onStatusChange?.(flat.id, isSaved ? "viewed" : "saved");
            }}
            className="size-7 rounded-full bg-black/45 text-white backdrop-blur-sm hover:bg-black/65 hover:text-white"
          >
            <Heart
              className={cn(
                "size-3.5",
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
            className="size-7 rounded-full bg-black/45 text-white backdrop-blur-sm hover:bg-black/65 hover:text-white"
          >
            <EyeOff
              className={cn("size-3.5", isHidden ? "text-rose-400" : "text-white")}
            />
          </Button>
        </div>
      </div>

      {(flat.internetPhoto || flat.newAccount) && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive">
          <AlertTriangle className="size-3.5 shrink-0" />
          {flat.internetPhoto && <span>Фото з інтернету</span>}
          {flat.internetPhoto && flat.newAccount && <span>·</span>}
          {flat.newAccount && <span>Новий акаунт (1 день)</span>}
        </div>
      )}

      <CardContent className="flex flex-1 flex-col gap-2 py-3">
        <div className="space-y-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-base font-bold tracking-tight tabular-nums">
                {primary}
              </span>
              {flat.previousPriceUah != null &&
                flat.previousPriceUah !== flat.priceUah && (
                  <Badge
                    variant={
                      flat.priceUah < flat.previousPriceUah
                        ? "secondary"
                        : "destructive"
                    }
                    className="h-4 px-1.5 text-[10px] tabular-nums"
                  >
                    {flat.priceUah < flat.previousPriceUah ? "↓ -" : "↑ +"}
                    {formatMoney(
                      Math.abs(flat.priceUah - flat.previousPriceUah),
                      "UAH"
                    )}
                  </Badge>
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
                  className="size-1.5 rounded-full bg-sky-500"
                />
              )}
              <span>{formatRelativeDate(flat.publishedAt)}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums text-muted-foreground">
            <span>{secondary}</span>
            {pricePerSqm != null && (
              <span>· {formatMoney(pricePerSqm, "UAH")}/м²</span>
            )}
            {isGoodValue && (
              <Badge
                variant="secondary"
                title={`Нижче медіани ринку (${formatMoney(medianPricePerSqm!, "UAH")}/м²)`}
                className="h-4 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
              >
                Вигідно/м²
              </Badge>
            )}
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 truncate text-sm font-medium">
              {addressLine}
            </div>
            {flat.inZone && (
              <span
                title="У зоні пошуку"
                className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
              >
                <span className="size-1.5 rounded-full bg-emerald-500" />
                У зоні
              </span>
            )}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {[flat.district || null, specsLine || null]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
      </CardContent>

      <CardFooter className="mt-auto justify-between gap-2 bg-transparent py-2 text-xs text-muted-foreground">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
            <SourceLogo
              source={flat.source}
              sourceLabel={flat.sourceLabel}
              className="size-3.5 shrink-0"
            />
            <span className="truncate">{getSourceLabel(flat)}</span>
          </span>
          {flat.seller === "owner" && (
            <>
              <span aria-hidden="true">·</span>
              <span className="shrink-0 font-medium text-foreground">
                Власник
              </span>
            </>
          )}
          {flat.phone && (
            <span title={`Телефон: ${flat.phone}`} aria-label="Є номер телефону">
              <Phone className="size-3" />
            </span>
          )}
        </div>

        {checked ? (
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400">
            <GeminiIcon className="size-3" />
            Gemini
          </span>
        ) : isAiQueued ? (
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
            <GeminiIcon className="size-3 animate-spin" />
            В черзі AI
          </span>
        ) : onQuickRecheck ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleQuickRecheckClick}
            className="group/ai -mr-1.5 h-6 gap-1 px-1.5 text-xs text-muted-foreground"
          >
            <GeminiIcon className="size-3 opacity-50 grayscale group-hover/ai:opacity-100 group-hover/ai:grayscale-0" />
            <span className="group-hover/ai:hidden">Без AI</span>
            <span className="hidden group-hover/ai:inline">Запустити AI</span>
          </Button>
        ) : (
          <span>Без AI</span>
        )}
      </CardFooter>
    </Card>
  );
});
