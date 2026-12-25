"use client";

import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Clock,
  HelpCircle,
  Loader2,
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
  formatWashingMachineStatus,
  getScoreMeta,
  isGeminiChecked,
} from "./flat-utils";

interface AiOverviewProps {
  flat: FlatListing;
  onRecheck?: (id: string) => void;
  isRechecking?: boolean;
  className?: string;
}

const TONE_CLASS: Record<"positive" | "negative" | "neutral", string> = {
  positive:
    "border-emerald-200/80 bg-emerald-50/80 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-300",
  negative:
    "border-rose-200/80 bg-rose-50/80 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-300",
  neutral: "border-border/70 bg-muted/50 text-muted-foreground",
};

type StepState = "done" | "active" | "pending";

export function AiOverview({
  flat,
  onRecheck,
  isRechecking = false,
  className,
}: AiOverviewProps) {
  const scoreMeta = getScoreMeta(flat.score);
  const bed = formatBedStatus(flat.doubleBed);
  const bathtub = formatBathtubStatus(flat.bathtub);
  const washer = formatWashingMachineStatus(flat.washingMachine);
  const checked = isGeminiChecked(flat);
  const isQueued =
    flat.recheckRequested ||
    flat.recheckStatus === "pending" ||
    flat.recheckStatus === "processing";
  const isProcessing = flat.recheckStatus === "processing" || isRechecking;

  const progressPct = checked ? 100 : isProcessing ? 72 : isQueued ? 50 : 28;

  const steps: { label: string; state: StepState }[] = [
    { label: "Парсинг", state: "done" },
    {
      label: "Черга AI",
      state: checked ? "done" : isQueued ? "active" : "pending",
    },
    {
      label: "Аналіз фото",
      state: checked ? "done" : isProcessing ? "active" : "pending",
    },
    {
      label: "Вердикт",
      state: checked ? "done" : "pending",
    },
  ];

  const roomCoverage = [
    { label: `Кімната x${flat.roomsShown}`, ok: flat.roomsShown > 0 },
    { label: "Кухня", ok: flat.hasKitchen },
    { label: "Ванна", ok: flat.hasBathroom },
    { label: "Балкон", ok: flat.hasBalcony },
  ];

  return (
    <div
      className={cn(
        "flex flex-col gap-4 rounded-xl border border-border/70 bg-card p-4",
        className
      )}
    >
      {/* Rating header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={cn("text-xs tabular-nums", scoreMeta.badgeClass)}>
            {scoreMeta.label}
          </Badge>
          {checked ? (
            <GeminiBadge />
          ) : isQueued ? (
            <GeminiBadge queued />
          ) : (
            <Badge variant="outline" className="text-xs text-muted-foreground">
              Очікує Gemini
            </Badge>
          )}
          {flat.remont !== "unknown" && (
            <Badge variant="secondary" className="text-xs">
              {REMONT_LABELS[flat.remont]}
            </Badge>
          )}
        </div>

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

      {/* 4-Stage Visual Pipeline Progress */}
      <div className="space-y-2 rounded-lg border border-border/60 bg-muted/30 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-muted-foreground">
            {checked
              ? "Повний AI аналіз завершено"
              : isProcessing
                ? "Gemini аналізує фото та текст..."
                : isQueued
                  ? "У черзі Gemini AI"
                  : "Поки лише базовий парсинг тексту"}
          </span>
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
            <span className="font-semibold tabular-nums">{progressPct}%</span>
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            style={{ width: `${progressPct}%` }}
            className={cn(
              "h-full rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-rose-500 transition-all duration-500",
              isQueued && !checked && "animate-pulse"
            )}
          />
        </div>

        <div className="grid grid-cols-4 gap-1.5 pt-0.5">
          {steps.map((step) => (
            <div
              key={step.label}
              className={cn(
                "flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px]",
                step.state === "done" &&
                  "bg-emerald-500/10 font-medium text-emerald-700 dark:text-emerald-300",
                step.state === "active" &&
                  "bg-indigo-500/10 font-medium text-indigo-700 dark:text-indigo-300",
                step.state === "pending" && "text-muted-foreground"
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
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {roomCoverage.map((room) => (
          <div
            key={room.label}
            className={cn(
              "flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs",
              room.ok
                ? "border-emerald-200/80 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"
                : "border-border/70 bg-muted/40 text-muted-foreground"
            )}
          >
            <span>{room.label}</span>
            {room.ok ? (
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <span className="text-muted-foreground/60">—</span>
            )}
          </div>
        ))}
      </div>

      {/* Gemini notes */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <GeminiIcon className="h-3.5 w-3.5" />
          <span>Висновок Gemini</span>
        </div>
        {flat.geminiNotes.length > 0 ? (
          <ol className="list-decimal space-y-1 pl-4 text-sm leading-relaxed text-foreground/90">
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
            {flat.missingFields.map((field) => (
              <Badge
                key={field}
                variant="outline"
                className="text-xs font-normal text-muted-foreground"
              >
                {field}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
