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
      role="img"
      className={cn("h-3.5 w-3.5 shrink-0", className)}
      aria-label="Gemini AI"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="50%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#E06377" />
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
              "inline-flex h-[22px] shrink-0 items-center rounded-md border text-[11px] font-semibold leading-none tracking-[-0.01em] shadow-2xs backdrop-blur-xs select-none transition-colors",
              queued
                ? "border-amber-500/35 bg-amber-50/90 text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-200"
                : "border-border/70 bg-indigo-50/75 text-indigo-700 dark:border-border/70 dark:bg-indigo-500/15 dark:text-indigo-200",
              compact ? "w-[22px] justify-center px-0" : "gap-1.5 px-2",
              className
            )}
          />
        }
      >
        <GeminiIcon
          className={cn(
            "h-3.5 w-3.5",
            queued &&
              "animate-[spin_2.5s_linear_infinite] motion-reduce:animate-none"
          )}
        />
        {!compact && <span>{queued ? "В черзі AI" : "Gemini"}</span>}
      </TooltipTrigger>
      <TooltipContent>
        {queued ? "В черзі на перевірку Gemini" : "Перевірено Gemini AI"}
      </TooltipContent>
    </Tooltip>
  );
}
