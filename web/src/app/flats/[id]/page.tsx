"use client";

import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  ImageOff,
  Link2,
  MapPin,
  Maximize2,
  Phone,
  Save,
  Wallet,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { FlatListing, FlatStatus } from "@/types/flat";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { AiOverview } from "@/components/flats/ai-overview";
import { FlatPhoto } from "@/components/flats/flat-photo";
import { GeminiBadge } from "@/components/flats/gemini-badge";
import { SourceBadge } from "@/components/flats/source-badge";
import {
  HEATING_LABELS,
  SELLER_LABELS,
  STATUS_LABELS,
  estimateMoveInCost,
  formatFlatPrices,
  formatMoney,
  formatPublishedDate,
  getCardThumbUrl,
  getGoogleMapsUrl,
  getScoreMeta,
  isGeminiChecked,
} from "@/components/flats/flat-utils";

const LvivMap = dynamic(() => import("@/components/map/lviv-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center rounded-xl border border-border/70 bg-muted/40 text-xs text-muted-foreground">
      Завантаження карти...
    </div>
  ),
});

const ALL_STATUSES: FlatStatus[] = ["new", "viewed", "saved", "contacted", "hidden"];

const QUICK_NOTE_CHIPS = [
  "Комунальні: ",
  "Світло / опалення: ",
  "Перегляд: ",
  "Без тварин/дітей: ",
];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

export default function FlatDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const queryClient = useQueryClient();

  const [noteDraft, setNoteDraft] = React.useState<{ id: string; text: string } | null>(null);
  const [carouselApi, setCarouselApi] = React.useState<CarouselApi>();
  const [slide, setSlide] = React.useState(0);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);
  const [copiedPhone, setCopiedPhone] = React.useState(false);
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [noteSaved, setNoteSaved] = React.useState(false);

  const phoneTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const linkTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedNoteTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (phoneTimerRef.current) clearTimeout(phoneTimerRef.current);
      if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
      if (savedNoteTimerRef.current) clearTimeout(savedNoteTimerRef.current);
    };
  }, []);

  const { data, isLoading, isError, error } = useQuery<FlatListing | { item: FlatListing }>({
    queryKey: ["flat", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}`);
      if (!res.ok) {
        throw new Error(`Оголошення не знайдено (${res.status})`);
      }
      return res.json();
    },
    refetchInterval: (query) => {
      const d = query.state.data;
      const item = d ? ("item" in d ? d.item : d) : null;
      const active =
        item?.recheckRequested ||
        item?.recheckStatus === "pending" ||
        item?.recheckStatus === "processing";
      return active ? 5_000 : false;
    },
  });

  const flat: FlatListing | null = React.useMemo(() => {
    if (!data) return null;
    return "item" in data ? data.item : data;
  }, [data]);

  const note =
    noteDraft && flat && noteDraft.id === flat.id
      ? noteDraft.text
      : (flat?.userNote ?? "");

  React.useEffect(() => {
    if (!carouselApi) return;
    const onSelect = () => setSlide(carouselApi.selectedScrollSnap());
    queueMicrotask(onSelect);
    carouselApi.on("select", onSelect);
    return () => {
      carouselApi.off("select", onSelect);
    };
  }, [carouselApi]);

  const photoCount = flat?.photos.length ?? 0;

  React.useEffect(() => {
    if (photoCount === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      if (e.key === "ArrowRight" && photoCount > 1) {
        e.preventDefault();
        carouselApi?.scrollNext();
        return;
      }
      if (e.key === "ArrowLeft" && photoCount > 1) {
        e.preventDefault();
        carouselApi?.scrollPrev();
        return;
      }
      if (e.key.toLowerCase() === "f" || e.code === "KeyF") {
        e.preventDefault();
        setLightboxOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [carouselApi, photoCount]);

  const updateMutation = useMutation({
    mutationFn: async (patch: { status?: FlatStatus; userNote?: string }) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        throw new Error(`Не вдалося оновити (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flat", id] });
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    },
  });

  const router = useRouter();
  const autoMarkedIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!flat || flat.status !== "new") return;
    if (autoMarkedIdRef.current === flat.id) return;
    autoMarkedIdRef.current = flat.id;
    updateMutation.mutate({ status: "viewed" });
  }, [flat, updateMutation]);

  const recheckMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}/recheck`, {
        method: "POST",
      });
      if (!res.ok) {
        throw new Error(`Не вдалося поставити в чергу (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flat", id] });
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["ai-queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    },
  });

  const cancelRecheckMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}/recheck`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new Error(`Не вдалося скасувати (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flat", id] });
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["ai-queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    },
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  if (isError || !flat) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <Link href="/" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
          <ArrowLeft className="h-4 w-4" />
          Назад до списку
        </Link>
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>Помилка</AlertTitle>
          <AlertDescription>
            {error instanceof Error ? error.message : "Оголошення не знайдено."}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const { primary, secondary } = formatFlatPrices(flat, "UAH");
  const scoreMeta = getScoreMeta(flat.score);
  const addressLine = flat.street
    ? [flat.street, flat.house].filter(Boolean).join(", ")
    : flat.title;
  const noteDirty = note !== flat.userNote;
  const pricePerSqm =
    flat.area && flat.area > 0 ? Math.round(flat.priceUah / flat.area) : null;
  const priceChanged =
    flat.previousPriceUah != null && flat.previousPriceUah !== flat.priceUah;
  const priceDropped =
    priceChanged && flat.priceUah < (flat.previousPriceUah ?? flat.priceUah);
  const isQueued =
    flat.recheckRequested ||
    flat.recheckStatus === "pending" ||
    flat.recheckStatus === "processing";

  const handleCopyPhone = async () => {
    if (!flat.phone) return;
    try {
      await navigator.clipboard.writeText(flat.phone);
      setCopiedPhone(true);
      if (phoneTimerRef.current) clearTimeout(phoneTimerRef.current);
      phoneTimerRef.current = setTimeout(() => setCopiedPhone(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyLink = async () => {
    try {
      const fullUrl = `${window.location.origin}/flats/${encodeURIComponent(flat.id)}`;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      if (linkTimerRef.current) clearTimeout(linkTimerRef.current);
      linkTimerRef.current = setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveNote = async () => {
    if (!noteDirty || updateMutation.isPending) return;
    try {
      await updateMutation.mutateAsync({ userNote: note });
      setNoteSaved(true);
      if (savedNoteTimerRef.current) clearTimeout(savedNoteTimerRef.current);
      savedNoteTimerRef.current = setTimeout(() => setNoteSaved(false), 2200);
    } catch {
      // handled by mutation state
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 pb-12">
      {/* Top navigation & summary header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
          <ArrowLeft className="h-4 w-4" />
          Назад до списку
        </Link>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge className={cn("text-xs tabular-nums", scoreMeta.badgeClass)}>
            {scoreMeta.label}
          </Badge>
          {isQueued ? (
            <GeminiBadge queued />
          ) : isGeminiChecked(flat) ? (
            <GeminiBadge />
          ) : null}
          <SourceBadge source={flat.source} sourceLabel={flat.sourceLabel} />
          <span className="tabular-nums">
            Опубліковано: {formatPublishedDate(flat.publishedAt)}
          </span>
        </div>
      </div>

      {/* Title & price */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold tracking-tight">{addressLine}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>
              {flat.district} · {SELLER_LABELS[flat.seller]}
            </span>
            <Badge
              variant="outline"
              className={cn(
                "h-5 px-1.5 text-[11px]",
                flat.inZone
                  ? "border-emerald-300/90 bg-emerald-50/70 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-300"
                  : "border-border/70 text-muted-foreground"
              )}
            >
              {flat.inZone ? "У зоні" : "Поза зоною"}
            </Badge>
          </div>
        </div>

        <div className="space-y-1 sm:text-right">
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <span className="text-2xl font-bold tracking-tight tabular-nums">
              {primary}
            </span>
            {priceChanged && flat.previousPriceUah != null && (
              <Badge
                variant="outline"
                className={cn(
                  "h-5 gap-0.5 px-1.5 text-[11px] font-semibold tabular-nums",
                  priceDropped
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                    : "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                )}
              >
                {priceDropped ? (
                  <ArrowDown className="h-3 w-3" />
                ) : (
                  <ArrowUp className="h-3 w-3" />
                )}
                {priceDropped ? "-" : "+"}
                {formatMoney(Math.abs(flat.priceUah - flat.previousPriceUah), "UAH")}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-sm tabular-nums text-muted-foreground sm:justify-end">
            <span>{secondary}</span>
            {pricePerSqm != null && (
              <span>· {formatMoney(pricePerSqm, "UAH")}/м²</span>
            )}
          </div>
        </div>
      </div>

      {/* Scam alerts */}
      {(flat.internetPhoto || flat.newAccount) && (
        <div className="space-y-2">
          {flat.internetPhoto && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>Фото з інтернету</AlertTitle>
              <AlertDescription>
                Фото можуть бути взяті з інтернету або іншого оголошення.
              </AlertDescription>
            </Alert>
          )}
          {flat.newAccount && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>Новий акаунт (1 день)</AlertTitle>
              <AlertDescription>
                Новий акаунт продавця — перевірте документи перед завдатком.
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}

      {/* Full photo gallery + thumbnail strip */}
      <div className="space-y-2.5">
        <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-border/70 bg-muted">
          {flat.photos.length > 0 ? (
            <Carousel
              key={flat.id}
              setApi={setCarouselApi}
              opts={{ loop: flat.photos.length > 1 }}
              className="h-full w-full"
            >
              <CarouselContent className="ml-0 h-full">
                {flat.photos.map((src, idx) => (
                  <CarouselItem key={`${src}-${idx}`} className="h-full pl-0">
                    <FlatPhoto
                      src={src}
                      alt={`${addressLine} фото ${idx + 1}`}
                      mode="contain"
                      loading={idx === 0 ? "eager" : "lazy"}
                      onClick={() => setLightboxOpen(true)}
                    />
                  </CarouselItem>
                ))}
              </CarouselContent>
              {flat.photos.length > 1 && (
                <>
                  <CarouselPrevious className="left-3 bg-background/85 backdrop-blur-xs" />
                  <CarouselNext className="right-3 bg-background/85 backdrop-blur-xs" />
                  <span className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-black/65 px-2.5 py-0.5 text-xs font-medium tabular-nums text-white">
                    {slide + 1} / {flat.photos.length}
                  </span>
                </>
              )}
              <Button
                type="button"
                variant="secondary"
                size="icon-xs"
                onClick={() => setLightboxOpen(true)}
                title="На весь екран (F)"
                aria-label="Відкрити фото на весь екран"
                className="absolute top-3 right-3 z-20 rounded-full bg-black/55 text-white backdrop-blur-xs hover:bg-black/75 hover:text-white"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </Button>
            </Carousel>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
              <ImageOff className="h-10 w-10" />
              <span className="text-sm">Немає фото</span>
            </div>
          )}
        </div>

        {flat.photos.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {flat.photos.map((src, idx) => (
              <button
                key={`thumb-${idx}`}
                type="button"
                onClick={() => carouselApi?.scrollTo(idx)}
                className={cn(
                  "relative h-16 w-24 shrink-0 overflow-hidden rounded-md border border-border/70 transition-all",
                  idx === slide
                    ? "ring-2 ring-primary ring-offset-1"
                    : "opacity-65 hover:opacity-100"
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={getCardThumbUrl(src)}
                  alt={`Мініатюра ${idx + 1}`}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main grid: AI Overview + Raw text vs Contact + Status + Mini map */}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {/* 4-tile Spec Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-border/70 bg-card px-3.5 py-2.5">
              <div className="text-[11px] text-muted-foreground">Кімнати</div>
              <div className="text-sm font-semibold">
                {flat.studio
                  ? "Студія"
                  : flat.rooms != null
                    ? `${flat.rooms} кімн.`
                    : "Не вказано"}
              </div>
            </div>
            <div className="rounded-xl border border-border/70 bg-card px-3.5 py-2.5">
              <div className="text-[11px] text-muted-foreground">Площа</div>
              <div className="text-sm font-semibold tabular-nums">
                {flat.area != null ? `${flat.area} м²` : "Не вказано"}
              </div>
            </div>
            <div className="rounded-xl border border-border/70 bg-card px-3.5 py-2.5">
              <div className="text-[11px] text-muted-foreground">Поверх</div>
              <div className="text-sm font-semibold tabular-nums">
                {flat.floor != null
                  ? flat.floorsTotal != null
                    ? `${flat.floor} з ${flat.floorsTotal}`
                    : `${flat.floor}`
                  : "Не вказано"}
              </div>
            </div>
            <div className="rounded-xl border border-border/70 bg-card px-3.5 py-2.5">
              <div className="text-[11px] text-muted-foreground">Опалення</div>
              <div className="text-sm font-semibold">
                {HEATING_LABELS[flat.heating]}
              </div>
            </div>
          </div>

          {/* Move-in cost estimator */}
          {flat.priceUah > 0 && (() => {
            const est = estimateMoveInCost(flat);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-card px-4 py-3 text-xs">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Wallet className="h-4 w-4 shrink-0 text-foreground/70" />
                  <span>{est.label}</span>
                </div>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  Старт заселення:{" "}
                  {est.totalMinUah === est.totalMaxUah
                    ? `~${formatMoney(est.totalMinUah, "UAH")}`
                    : `${formatMoney(est.totalMinUah, "UAH")}–${formatMoney(est.totalMaxUah, "UAH")}`}
                </span>
              </div>
            );
          })()}

          <AiOverview
            flat={flat}
            onRecheck={() => {
              recheckMutation.mutate(undefined, {
                onSuccess: () =>
                  toast.success("Додано в чергу Gemini AI", {
                    action: {
                      label: "Черга AI",
                      onClick: () => router.push("/queue?tab=ai"),
                    },
                  }),
              });
            }}
            onCancelRecheck={() => cancelRecheckMutation.mutate()}
            isRechecking={recheckMutation.isPending}
            isCancellingRecheck={cancelRecheckMutation.isPending}
          />

          <Card className="border border-border/70 bg-card ring-0">
            <CardHeader>
              <CardTitle className="text-base">Оригінальний текст оголошення</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="text-sm font-medium">{flat.title}</div>
              <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-foreground/90">
                {flat.rawText || "Текст оголошення відсутній."}
              </pre>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          {/* Contact card */}
          <Card className="border border-border/70 bg-card ring-0">
            <CardHeader>
              <CardTitle className="text-base">Контакти та посилання</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {flat.phone && (
                <div className="flex items-center gap-1.5">
                  <a
                    href={`tel:${flat.phone}`}
                    className={cn(
                      buttonVariants({ variant: "default" }),
                      "min-w-0 flex-1 justify-start"
                    )}
                  >
                    <Phone className="h-4 w-4" />
                    <span className="truncate">{flat.phone}</span>
                  </a>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    title={copiedPhone ? "Телефон скопійовано" : "Копіювати телефон"}
                    aria-label="Копіювати телефон"
                    onClick={handleCopyPhone}
                  >
                    {copiedPhone ? (
                      <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              )}
              <a
                href={flat.url}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "outline" }), "w-full justify-start")}
              >
                <ExternalLink className="h-4 w-4" />
                Відкрити оригінал
              </a>
              <a
                href={getGoogleMapsUrl(flat)}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(buttonVariants({ variant: "outline" }), "w-full justify-start")}
              >
                <MapPin className="h-4 w-4" />
                Google Maps
              </a>
              <Button
                type="button"
                variant="outline"
                className="w-full justify-start"
                onClick={handleCopyLink}
              >
                {copiedLink ? (
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
                {copiedLink ? "Посилання скопійовано" : "Копіювати посилання"}
              </Button>
            </CardContent>
          </Card>

          {/* Status & notes editor */}
          <Card className="border border-border/70 bg-card ring-0">
            <CardHeader>
              <CardTitle className="text-base">Статус та нотатки</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {ALL_STATUSES.map((st) => (
                  <Button
                    key={st}
                    type="button"
                    size="xs"
                    variant={flat.status === st ? "default" : "outline"}
                    disabled={updateMutation.isPending}
                    onClick={() => updateMutation.mutate({ status: st })}
                  >
                    {STATUS_LABELS[st]}
                  </Button>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Особисті нотатки
                  </span>
                  {noteSaved && !noteDirty && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      <Check className="h-3 w-3" />
                      Збережено
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {QUICK_NOTE_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        const prefix = note.trim() ? `${note.trimEnd()}\n` : "";
                        setNoteDraft({ id: flat.id, text: `${prefix}${chip}` });
                        if (noteSaved) setNoteSaved(false);
                      }}
                      className="cursor-pointer rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      + {chip.replace(/:\s*$/, "")}
                    </button>
                  ))}
                </div>
                <Textarea
                  value={note}
                  onChange={(e) => {
                    setNoteDraft({ id: flat.id, text: e.target.value });
                    if (noteSaved) setNoteSaved(false);
                  }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleSaveNote();
                    }
                  }}
                  placeholder="Думки після дзвінка або перегляду..."
                  rows={4}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    Ctrl+Enter для збереження
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!noteDirty || updateMutation.isPending}
                    onClick={() => void handleSaveNote()}
                  >
                    <Save className="h-4 w-4" />
                    Зберегти нотатку
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Mini map */}
          <Card className="border border-border/70 bg-card ring-0">
            <CardHeader>
              <CardTitle className="text-base">Розташування</CardTitle>
            </CardHeader>
            <CardContent>
              {flat.lat != null && flat.lon != null ? (
                <div className="h-64 overflow-hidden rounded-lg border border-border/70">
                  <LvivMap
                    listings={[flat]}
                    hoveredId={null}
                    selectedId={flat.id}
                    initialCenter={[flat.lon, flat.lat]}
                    initialZoom={15}
                    className="h-full w-full"
                  />
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Координати не вказано для цього оголошення.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Fullscreen Lightbox */}
      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent
          showCloseButton={false}
          className="max-w-5xl border-none bg-black/95 p-2 text-white ring-0 sm:max-w-5xl"
        >
          <DialogTitle className="sr-only">
            {addressLine} — фото {slide + 1}
          </DialogTitle>
          {flat.photos[slide] && (
            <div className="relative flex h-[80vh] w-full items-center justify-center">
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                onClick={() => setLightboxOpen(false)}
                aria-label="Закрити перегляд"
                title="Закрити (Esc / F)"
                className="absolute top-2 right-2 z-20 rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                <X className="h-4 w-4" />
              </Button>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={flat.photos[slide]}
                alt={`${addressLine} фото ${slide + 1}`}
                className="max-h-full max-w-full object-contain"
              />
              {flat.photos.length > 1 && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    onClick={() => carouselApi?.scrollPrev()}
                    aria-label="Попереднє фото"
                    className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    onClick={() => carouselApi?.scrollNext()}
                    aria-label="Наступне фото"
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </Button>
                  <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-xs tabular-nums">
                    {slide + 1} / {flat.photos.length}
                  </span>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
