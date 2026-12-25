"use client";

import * as React from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function GeminiIcon({ className }: { className?: string }) {
  const gradId = React.useId();
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={cn("h-3.5 w-3.5 shrink-0", className)}
      aria-label="Gemini AI"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1C73E8" />
          <stop offset="50%" stopColor="#7B61FF" />
          <stop offset="100%" stopColor="#D96570" />
        </linearGradient>
      </defs>
      <path
        d="M12 2C12.7 7.1 16.9 11.3 22 12C16.9 12.7 12.7 16.9 12 22C11.3 16.9 7.1 12.7 2 12C7.1 11.3 11.3 7.1 12 2Z"
        fill={`url(#${gradId})`}
      />
    </svg>
  );
}

export function GeminiBadge({
  compact = false,
  queued = false,
  className,
}: {
  compact?: boolean;
  queued?: boolean;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-md border bg-white/95 text-[11px] font-semibold shadow-xs backdrop-blur-xs dark:bg-zinc-900/95",
              queued
                ? "animate-pulse border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300"
                : "border-indigo-200 text-indigo-700 dark:border-indigo-900/60 dark:text-indigo-300",
              compact ? "px-1.5 py-0.5" : "px-2 py-0.5",
              className
            )}
          />
        }
      >
        <GeminiIcon className={cn("h-3.5 w-3.5", queued && "animate-spin")} />
        {!compact && <span>{queued ? "В черзі AI" : "Gemini"}</span>}
      </TooltipTrigger>
      <TooltipContent>
        {queued ? "В черзі на перевірку Gemini" : "Перевірено Gemini AI"}
      </TooltipContent>
    </Tooltip>
  );
}
