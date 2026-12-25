"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

interface FlatPhotoProps {
  src: string;
  alt: string;
  mode?: "smart" | "contain";
  loading?: "lazy" | "eager";
  onClick?: () => void;
  className?: string;
}

export function FlatPhoto({
  src,
  alt,
  mode = "contain",
  loading = "lazy",
  onClick,
  className,
}: FlatPhotoProps) {
  const [portraitSrc, setPortraitSrc] = React.useState<string | null>(null);
  const isPortrait = portraitSrc === src;
  const useContain = mode === "contain" || isPortrait;

  return (
    <div
      onClick={onClick}
      className={cn(
        "relative h-full w-full overflow-hidden bg-zinc-900/15 dark:bg-zinc-950/75",
        onClick && "cursor-zoom-in",
        className
      )}
    >
      {useContain && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt=""
            aria-hidden="true"
            loading={loading}
            decoding="async"
            className="pointer-events-none absolute inset-0 h-full w-full scale-115 object-cover opacity-50 blur-2xl"
          />
          <div className="pointer-events-none absolute inset-0 bg-black/15" />
        </>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading={loading}
        decoding="async"
        onLoad={(e) => {
          if (mode !== "smart") return;
          const img = e.currentTarget;
          if (img.naturalHeight > img.naturalWidth) {
            setPortraitSrc(src);
          }
        }}
        className={cn(
          "relative z-10 h-full w-full",
          useContain ? "object-contain" : "object-cover"
        )}
      />
    </div>
  );
}
