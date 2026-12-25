"use client";

import { cn } from "@/lib/utils";
import type { FlatSource } from "@/types/flat";

const LOGO_META: Record<FlatSource, { src: string; alt: string }> = {
  olx: { src: "/logos/olx.png", alt: "OLX" },
  lun: { src: "/logos/lun.jpg", alt: "ЛУН" },
  domria: { src: "/logos/domria.png", alt: "DOM.RIA" },
  viktor: { src: "/logos/telegram.png", alt: "Telegram" },
};

export function SourceLogo({
  source,
  sourceLabel,
  className,
}: {
  source: FlatSource;
  sourceLabel?: string;
  className?: string;
}) {
  const isRieltor =
    source === "lun" && Boolean(sourceLabel?.toLowerCase().includes("rieltor"));
  const meta = isRieltor
    ? { src: "/logos/rieltor.png", alt: "Rieltor.ua" }
    : LOGO_META[source] ?? LOGO_META.viktor;

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={meta.src}
      alt={meta.alt}
      width={16}
      height={16}
      decoding="async"
      className={cn("h-4 w-4 shrink-0 rounded-[3px] object-contain", className)}
    />
  );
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
          "inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white/95 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-900 shadow-xs dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-100",
          className
        )}
      >
        <SourceLogo source="olx" className="h-3.5 w-3.5" />
        <span>OLX</span>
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
        {isRieltor && (
          <SourceLogo source="lun" sourceLabel="rieltor" className="h-3.5 w-3.5" />
        )}
        <span>ЛУН{isRieltor ? " · Rieltor" : ""}</span>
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
