"use client";

import { cn } from "@/lib/utils";
import type { FlatSource } from "@/types/flat";

export function SourceLogo({
  source,
  className,
}: {
  source: FlatSource;
  className?: string;
}) {
  switch (source) {
    case "olx":
      return (
        <svg
          viewBox="0 0 38 18"
          className={cn("h-3.5 w-auto shrink-0", className)}
          aria-label="OLX"
        >
          <circle cx="8" cy="9" r="5" fill="none" stroke="#23E5DB" strokeWidth="3.2" />
          <rect x="16.5" y="2.5" width="3.2" height="13" rx="1" fill="#23E5DB" />
          <path
            d="M23 3.5L32.5 14.5M32.5 3.5L23 14.5"
            stroke="#23E5DB"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      );
    case "lun":
      return (
        <svg
          viewBox="0 0 18 18"
          className={cn("h-3.5 w-3.5 shrink-0", className)}
          aria-label="LUN"
        >
          <rect width="18" height="18" rx="4" fill="#FF5A36" />
          <path
            d="M4.5 13.2L7.7 5.2H10.3L13.5 13.2H11L9 7.8L7 13.2H4.5Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    case "domria":
      return (
        <svg
          viewBox="0 0 18 18"
          className={cn("h-3.5 w-3.5 shrink-0", className)}
          aria-label="DOM.RIA"
        >
          <rect width="18" height="18" rx="4" fill="#1E60D5" />
          <path
            d="M3.5 9.2L9 4.5L14.5 9.2V13.8H10.8V10.3H7.2V13.8H3.5V9.2Z"
            fill="#FFFFFF"
          />
          <circle cx="13.2" cy="5.2" r="2" fill="#E14B3C" />
        </svg>
      );
    case "viktor":
    default:
      return (
        <svg
          viewBox="0 0 18 18"
          className={cn("h-3.5 w-3.5 shrink-0", className)}
          aria-label="Telegram"
        >
          <circle cx="9" cy="9" r="9" fill="#26A5E4" />
          <path
            d="M13.3 5.4L11.7 12.9C11.6 13.4 11.3 13.5 10.9 13.3L8.5 11.5L7.4 12.6C7.2 12.8 7.1 12.9 6.8 12.9L7 10.4L11.5 6.3C11.7 6.1 11.4 6 11.2 6.2L5.6 9.7L3.2 8.9C2.7 8.8 2.7 8.4 3.3 8.2L12.6 4.6C13.1 4.4 13.5 4.7 13.3 5.4Z"
            fill="#FFFFFF"
          />
        </svg>
      );
  }
}

export function SourceBadge({
  source,
  sourceLabel,
  className,
}: {
  source: FlatSource;
  sourceLabel?: string;
  className?: string;
}) {
  if (source === "olx") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-md bg-[#002F34] px-2 py-0.5 text-[11px] font-semibold text-white shadow-xs",
          className
        )}
      >
        <SourceLogo source="olx" className="h-3" />
      </span>
    );
  }

  if (source === "lun") {
    const isRieltor = sourceLabel?.toLowerCase().includes("rieltor");
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-md border border-orange-200 bg-white/95 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-900 shadow-xs dark:border-orange-900/50 dark:bg-zinc-900/95 dark:text-zinc-100",
          className
        )}
      >
        <SourceLogo source="lun" className="h-3.5 w-3.5" />
        <span>ЛУН{isRieltor ? " · rieltor" : ""}</span>
      </span>
    );
  }

  if (source === "domria") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-white/95 px-1.5 py-0.5 text-[11px] font-semibold text-[#1E60D5] shadow-xs dark:border-blue-900/50 dark:bg-zinc-900/95 dark:text-blue-400",
          className
        )}
      >
        <SourceLogo source="domria" className="h-3.5 w-3.5" />
        <span>DOM.RIA</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-white/95 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700 shadow-xs dark:border-sky-900/50 dark:bg-zinc-900/95 dark:text-sky-300",
        className
      )}
    >
      <SourceLogo source="viktor" className="h-3.5 w-3.5" />
      <span>Viktor</span>
    </span>
  );
}
