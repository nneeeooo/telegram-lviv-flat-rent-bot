"use client";

import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FlatListing } from "@/types/flat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GeminiBadge } from "./gemini-badge";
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
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300",
  negative:
    "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300",
  neutral: "border-border bg-muted/60 text-muted-foreground",
};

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

  const roomCoverage = [
    { label: `Кімната x${flat.roomsShown}`, ok: flat.roomsShown > 0 },
    { label: "Кухня", ok: flat.hasKitchen },
    { label: "Ванна", ok: flat.hasBathroom },
    { label: "Балкон", ok: flat.hasBalcony },
  ];

  return (
    <div className={cn("flex flex-col gap-4 rounded-xl border bg-card p-4", className)}>
      {/* Rating header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge className={cn("text-xs", scoreMeta.badgeClass)}>{scoreMeta.label}</Badge>
          {isGeminiChecked(flat) ? (
            <GeminiBadge />
          ) : (
            <Badge variant="outline" className="text-xs text-muted-foreground">
              Очікує Gemini
            </Badge>
          )}
          <Badge variant="secondary" className="text-xs">
            {REMONT_LABELS[flat.remont]}
          </Badge>
        </div>

        <Button
          type="button"
          size="sm"
          variant={flat.recheckRequested ? "secondary" : "outline"}
          disabled={flat.recheckRequested || isRechecking}
          onClick={() => onRecheck?.(flat.id)}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", isRechecking && "animate-spin")} />
          {flat.recheckRequested ? "Queued" : "Queue Gemini Re-check"}
        </Button>
      </div>

      {/* Amenity pills */}
      <div className="flex flex-wrap gap-1.5">
        {[bed, bathtub, washer].map((item) => (
          <Badge
            key={item.label}
            variant="outline"
            className={cn("h-6 rounded-md px-2 text-xs font-normal", TONE_CLASS[item.tone])}
          >
            {item.label}
          </Badge>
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
                ? "border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"
                : "border-border bg-muted/40 text-muted-foreground"
            )}
          >
            <span>{room.label}</span>
            <span>{room.ok ? "✓" : "—"}</span>
          </div>
        ))}
      </div>

      {/* Gemini notes */}
      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-foreground">🤖 Gemini каже:</div>
        {flat.geminiNotes.length > 0 ? (
          <ol className="list-decimal space-y-1 pl-4 text-sm text-foreground/90">
            {flat.geminiNotes.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ol>
        ) : (
          <p className="text-xs text-muted-foreground">Немає нотаток від Gemini.</p>
        )}
      </div>

      {/* Missing fields */}
      {flat.missingFields.length > 0 && (
        <div className="space-y-1 border-t pt-3">
          <div className="text-xs font-medium text-muted-foreground">❔ не вказано:</div>
          <div className="flex flex-wrap gap-1.5">
            {flat.missingFields.map((field) => (
              <Badge key={field} variant="outline" className="text-xs font-normal text-muted-foreground">
                {field}
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
