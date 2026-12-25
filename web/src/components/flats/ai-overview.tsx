"use client";

import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Clock,
  HelpCircle,
  Loader2,
  Minus,
  RefreshCw,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { FlatListing } from "@/types/flat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GeminiBadge, GeminiIcon } from "./gemini-badge";
import {
  REMONT_LABELS,
  formatBathtubStatus,
  formatBedStatus,
  formatPublishedDate,
  formatWashingMachineStatus,
  getScoreMeta,
  isGeminiChecked,
} from "./flat-utils";

export interface AiOverviewProps {
  flat: FlatListing;
  onRecheck?: (id: string) => void;
  onCancelRecheck?: (id: string) => void;
  isRechecking?: boolean;
  isCancellingRecheck?: boolean;
  className?: string;
}

const TONE_CLASS: Record<"positive" | "negative" | "neutral", string> = {
  positive:
    "border-emerald-200/80 bg-emerald-50/85 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300",
  negative:
    "border-rose-200/80 bg-rose-50/85 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300",
  neutral:
    "border-border/70 bg-muted/45 text-muted-foreground dark:bg-muted/25",
};

type StepState = "done" | "active" | "pending";

export function AiOverview({
  flat,
  onRecheck,
  onCancelRecheck,
  isRechecking = false,
  isCancellingRecheck = false,
  className,
}: AiOverviewProps) {
  const scoreMeta = getScoreMeta(flat.score);
  const bed = formatBedStatus(flat.doubleBed);
  const bathtub = formatBathtubStatus(flat.bathtub);
  const washer = formatWashingMachineStatus(flat.washingMachine);
  const checked = isGeminiChecked(flat);

  const isProcessing = flat.recheckStatus === "processing" || isRechecking;
  const isPending =
    !isProcessing &&
    (flat.recheckStatus === "pending" ||
      (flat.recheckRequested &&
        flat.recheckStatus !== "done" &&
        flat.recheckStatus !== "failed"));
  const isQueued = isProcessing || isPending;
  const isFailed = !isQueued && flat.recheckStatus === "failed";
  const canCancelRecheck =
    flat.recheckStatus === "pending" &&
    !isRechecking &&
    Boolean(onCancelRecheck);

  const progressPct = isProcessing ? 75 : isPending ? 50 : checked ? 100 : 25;

  const steps: { label: string; state: StepState }[] = [
    { label: "Парсинг", state: "done" },
    {
      label: "Черга AI",
      state:
        isProcessing || (checked && !isQueued)
          ? "done"
          : isPending
            ? "active"
            : "pending",
    },
    {
      label: "Аналіз фото",
      state: isProcessing
        ? "active"
        : checked && !isQueued
          ? "done"
          : "pending",
    },
    {
      label: "Вердикт",
      state: checked && !isQueued ? "done" : "pending",
    },
  ];

  const roomCoverage = [
    { label: `Кімната ×${flat.roomsShown}`, ok: flat.roomsShown > 0 },
    { label: "Кухня", ok: flat.hasKitchen },
    { label: "Ванна", ok: flat.hasBathroom },
    { label: "Балкон", ok: flat.hasBalcony },
  ];
  const coveredCount = roomCoverage.filter((room) => room.ok).length;

  const statusText = isProcessing
    ? "Gemini аналізує фото та текст..."
    : isPending
      ? checked
        ? "У черзі на повторну перевірку AI"
        : "У черзі Gemini AI"
      : checked
        ? "Повний AI аналіз завершено"
        : isFailed
          ? "Остання перевірка Gemini не вдалась"
          : "Поки лише базовий парсинг тексту";

  return (
    <div
      className={cn(
        "flex flex-col gap-4 rounded-xl border border-border/70 bg-card p-4",
        className
      )}
    >
      {/* Rating & AI action header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge className={cn("text-xs tabular-nums", scoreMeta.badgeClass)}>
            {scoreMeta.label}
          </Badge>
          {isQueued ? (
            <GeminiBadge queued />
          ) : checked ? (
            <GeminiBadge />
          ) : (
            <Badge
              variant="outline"
              className="border-border/70 text-xs text-muted-foreground"
            >
              Очікує Gemini
            </Badge>
          )}
          {flat.remont !== "unknown" && (
            <Badge variant="secondary" className="text-xs font-medium">
              {REMONT_LABELS[flat.remont]}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canCancelRecheck && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isCancellingRecheck}
              onClick={() => onCancelRecheck?.(flat.id)}
              title="Прибрати з черги AI"
              className="border-rose-200/80 text-rose-700 hover:bg-rose-50 hover:text-rose-800 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/40 dark:hover:text-rose-200"
            >
              {isCancellingRecheck ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <X className="h-3.5 w-3.5" />
              )}
              Скасувати
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant={isQueued ? "secondary" : "outline"}
            disabled={isQueued || isRechecking}
            onClick={() => onRecheck?.(flat.id)}
          >
            {isQueued || isRechecking ? (
              <GeminiIcon className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {isProcessing
              ? "Обробка..."
              : isQueued
                ? "В черзі AI"
                : checked
                  ? "Перевірити ще раз"
                  : "Запустити Gemini"}
          </Button>
        </div>
      </div>

      {/* 4-Stage Visual Pipeline Progress */}
      <div className="space-y-2.5 rounded-lg border border-border/70 bg-muted/35 p-3 dark:bg-muted/20">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              className={cn(
                "inline-flex items-center gap-1 font-medium",
                isFailed
                  ? "text-rose-700 dark:text-rose-300"
                  : isQueued
                    ? "text-indigo-700 dark:text-indigo-300"
                    : checked
                      ? "text-foreground"
                      : "text-muted-foreground"
              )}
            >
              {isFailed && <AlertCircle className="h-3 w-3 shrink-0" />}
              {statusText}
            </span>
            {flat.recheckRequestedAt && (isQueued || isFailed) && (
              <span className="inline-flex items-center gap-1 tabular-nums text-muted-foreground">
                <Clock className="h-3 w-3 shrink-0 opacity-75" />
                Додано {formatPublishedDate(flat.recheckRequestedAt)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isQueued && (
              <Link
                href="/queue?tab=ai"
                className="inline-flex items-center gap-0.5 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Черга AI
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            )}
            <span className="font-semibold tabular-nums text-foreground">
              {progressPct}%
            </span>
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/90 dark:bg-muted/60">
          <div
            style={{ width: `${progressPct}%` }}
            className={cn(
              "h-full rounded-full transition-all duration-500",
              isQueued
                ? "animate-pulse bg-gradient-to-r from-blue-500 via-indigo-500 to-rose-500"
                : checked
                  ? "bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-500"
                  : "bg-foreground/25 dark:bg-foreground/30"
            )}
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-0.5 sm:grid-cols-4">
          {steps.map((step) => (
            <div
              key={step.label}
              className={cn(
                "flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors",
                step.state === "done" &&
                  "border-emerald-200/80 bg-emerald-500/10 font-medium text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-500/15 dark:text-emerald-300",
                step.state === "active" &&
                  "border-indigo-300/80 bg-indigo-500/12 font-medium text-indigo-700 dark:border-indigo-700/70 dark:bg-indigo-500/20 dark:text-indigo-200",
                step.state === "pending" &&
                  "border-transparent bg-background/60 text-muted-foreground dark:bg-background/30"
              )}
            >
              {step.state === "done" ? (
                <Check className="h-3 w-3 shrink-0" />
              ) : step.state === "active" ? (
                <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
              ) : (
                <Clock className="h-3 w-3 shrink-0 opacity-60" />
              )}
              <span className="truncate">{step.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Amenity pills */}
      <div className="flex flex-wrap gap-1.5">
        {[bed, bathtub, washer].map((item) => (
          <span
            key={item.label}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium",
              TONE_CLASS[item.tone]
            )}
          >
            {item.tone === "positive" ? (
              <Check className="h-3 w-3 shrink-0" />
            ) : item.tone === "negative" ? (
              <X className="h-3 w-3 shrink-0" />
            ) : (
              <HelpCircle className="h-3 w-3 shrink-0 opacity-70" />
            )}
            <span>{item.label}</span>
          </span>
        ))}
      </div>

      {/* Room-photo coverage grid */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span className="font-medium">Покриття на фото</span>
          <span className="tabular-nums font-medium">
            {coveredCount}/{roomCoverage.length}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {roomCoverage.map((room) => (
            <div
              key={room.label}
              className={cn(
                "flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs",
                room.ok
                  ? "border-emerald-200/80 bg-emerald-50/75 font-medium text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200"
                  : "border-border/70 bg-muted/35 text-muted-foreground dark:bg-muted/20"
              )}
            >
              <span className="truncate">{room.label}</span>
              {room.ok ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Minus className="h-3.5 w-3.5 shrink-0 opacity-45" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Gemini notes */}
      <div className="space-y-1.5 border-t border-border/60 pt-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <GeminiIcon className="h-3.5 w-3.5" />
          <span>Висновок Gemini</span>
        </div>
        {flat.geminiNotes.length > 0 ? (
          <ol className="list-decimal space-y-1.5 pl-4 text-sm leading-relaxed text-foreground/90 marker:font-medium marker:text-muted-foreground">
            {flat.geminiNotes.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ol>
        ) : (
          <p className="text-xs text-muted-foreground">
            {isQueued
              ? "Очікуємо відповідь Gemini..."
              : "Нотаток ще немає — натисніть «Запустити Gemini»."}
          </p>
        )}
      </div>

      {/* Missing fields */}
      {flat.missingFields.length > 0 && (
        <div className="space-y-1.5 border-t border-border/60 pt-3">
          <div className="text-xs font-medium text-muted-foreground">
            Не вказано в оголошенні
          </div>
          <div className="flex flex-wrap gap-1.5">
            {flat.missingFields.map((field) => {
              const FIELD_LABELS: Record<string, string> = {
                street: "Вулиця",
                house: "Будинок",
                heating: "Опалення",
                area: "Площа",
                floor: "Поверх",
                rooms: "Кімнати",
                phone: "Телефон",
                remont: "Ремонт",
                doubleBed: "Двоспальне ліжко",
                double_bed: "Двоспальне ліжко",
                bathtub: "Ванна",
                washingMachine: "Пральна машина",
                washing_machine: "Пральна машина",
                seller: "Продавець",
                photos: "Фото",
              };
              const label = FIELD_LABELS[field] ?? field;
              return (
                <Badge
                  key={field}
                  variant="outline"
                  className="border-border/70 text-xs font-normal text-muted-foreground"
                >
                  {label}
                </Badge>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
