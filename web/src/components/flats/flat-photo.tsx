"use client";

import * as React from "react";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FlatPhotoProps {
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
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const [portraitSrc, setPortraitSrc] = React.useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = React.useState<string | null>(null);
  const [errorSrc, setErrorSrc] = React.useState<string | null>(null);

  const normalizedSrc = src.trim();
  const hasError = !normalizedSrc || errorSrc === normalizedSrc;
  const isLoaded = !hasError && loadedSrc === normalizedSrc;
  const isPortrait = portraitSrc === normalizedSrc;
  const useContain = mode === "contain" || isPortrait;

  React.useEffect(() => {
    const img = imgRef.current;
    if (!img || !normalizedSrc) return;
    if (img.complete && img.naturalWidth > 0) {
      const portrait = mode === "smart" && img.naturalHeight > img.naturalWidth;
      queueMicrotask(() => {
        if (portrait) {
          setPortraitSrc(normalizedSrc);
        }
        setLoadedSrc(normalizedSrc);
      });
    }
  }, [normalizedSrc, mode]);

  const handleLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (mode === "smart" && img.naturalHeight > img.naturalWidth) {
      setPortraitSrc(normalizedSrc);
    }
    setLoadedSrc(normalizedSrc);
  };

  const handleError = () => {
    setErrorSrc(normalizedSrc);
  };

  if (hasError) {
    return (
      <div
        className={cn(
          "flex h-full w-full flex-col items-center justify-center gap-1.5 bg-muted/70 px-3 text-center text-muted-foreground",
          className
        )}
      >
        <ImageOff className="h-6 w-6 opacity-55" />
        <span className="text-xs text-muted-foreground/80">
          Фото недоступне
        </span>
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      className={cn(
        "relative h-full w-full overflow-hidden bg-zinc-900/10 dark:bg-zinc-950/75",
        onClick && "cursor-zoom-in",
        className
      )}
    >
      {useContain && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={normalizedSrc}
            alt=""
            aria-hidden="true"
            loading={loading}
            decoding="async"
            className={cn(
              "pointer-events-none absolute inset-0 h-full w-full scale-115 object-cover blur-2xl transition-opacity duration-300 ease-out",
              isLoaded ? "opacity-50" : "opacity-0"
            )}
          />
          <div
            className={cn(
              "pointer-events-none absolute inset-0 bg-black/15 transition-opacity duration-300",
              isLoaded ? "opacity-100" : "opacity-0"
            )}
          />
        </>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={normalizedSrc}
        alt={alt}
        loading={loading}
        decoding="async"
        onLoad={handleLoad}
        onError={handleError}
        className={cn(
          "relative z-10 h-full w-full transition-opacity duration-300 ease-out",
          useContain ? "object-contain" : "object-cover",
          isLoaded ? "opacity-100" : "opacity-0"
        )}
      />
    </div>
  );
}
