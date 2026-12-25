"use client";

import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  ImageOff,
  MapPin,
  Phone,
  Save,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AiOverview } from "@/components/flats/ai-overview";
import { FlatPhoto } from "@/components/flats/flat-photo";
import { SourceBadge } from "@/components/flats/source-badge";
import {
  HEATING_LABELS,
  SELLER_LABELS,
  STATUS_LABELS,
  formatFlatPrices,
  formatPublishedDate,
  getGoogleMapsUrl,
} from "@/components/flats/flat-utils";

const LvivMap = dynamic(() => import("@/components/map/lviv-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center rounded-xl border bg-muted/40 text-xs text-muted-foreground">
      Завантаження карти...
    </div>
  ),
});

const ALL_STATUSES: FlatStatus[] = ["new", "viewed", "saved", "contacted", "hidden"];

export default function FlatDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const queryClient = useQueryClient();

  const [noteDraft, setNoteDraft] = React.useState<{ id: string; text: string } | null>(null);
  const [carouselApi, setCarouselApi] = React.useState<CarouselApi>();
  const [slide, setSlide] = React.useState(0);

  const { data, isLoading, isError, error } = useQuery<FlatListing | { item: FlatListing }>({
    queryKey: ["flat", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await fetch(`/api/flats/${id}`);
      if (!res.ok) {
        throw new Error(`Оголошення не знайдено (${res.status})`);
      }
      return res.json();
    },
    refetchInterval: (query) => {
      const d = query.state.data;
      const item = d ? ("item" in d ? d.item : d) : null;
      return item?.recheckRequested ? 5_000 : false;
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

  const updateMutation = useMutation({
    mutationFn: async (patch: { status?: FlatStatus; userNote?: string }) => {
      const res = await fetch(`/api/flats/${id}`, {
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

  const recheckMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/flats/${id}/recheck`, { method: "POST" });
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

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-4">
        <div className="h-8 w-40 animate-pulse rounded bg-muted" />
        <div className="h-96 animate-pulse rounded-xl bg-muted" />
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
  const addressLine = flat.street
    ? [flat.street, flat.house].filter(Boolean).join(", ")
    : flat.title;
  const noteDirty = note !== flat.userNote;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 pb-12">
      {/* Top navigation & summary header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
          <ArrowLeft className="h-4 w-4" />
          Назад до списку
        </Link>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <SourceBadge source={flat.source} sourceLabel={flat.sourceLabel} />
          <span>Опубліковано: {formatPublishedDate(flat.publishedAt)}</span>
        </div>
      </div>

      {/* Title & price */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{addressLine}</h1>
          <p className="text-sm text-muted-foreground">
            {flat.district} · {SELLER_LABELS[flat.seller]}
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold">{primary}</div>
          <div className="text-sm text-muted-foreground">{secondary}</div>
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

      {/* Full photo gallery */}
      <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border bg-muted">
        {flat.photos.length > 0 ? (
          <Carousel setApi={setCarouselApi} opts={{ loop: flat.photos.length > 1 }} className="h-full w-full">
            <CarouselContent className="ml-0 h-full">
              {flat.photos.map((src, idx) => (
                <CarouselItem key={`${src}-${idx}`} className="h-full pl-0">
                  <FlatPhoto
                    src={src}
                    alt={`${addressLine} фото ${idx + 1}`}
                    mode="contain"
                    loading={idx === 0 ? "eager" : "lazy"}
                  />
                </CarouselItem>
              ))}
            </CarouselContent>
            {flat.photos.length > 1 && (
              <>
                <CarouselPrevious className="left-3 bg-background/85 backdrop-blur-xs" />
                <CarouselNext className="right-3 bg-background/85 backdrop-blur-xs" />
                <span className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-black/65 px-2.5 py-0.5 text-xs font-medium text-white">
                  {slide + 1} / {flat.photos.length}
                </span>
              </>
            )}
          </Carousel>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <ImageOff className="h-10 w-10" />
            <span className="text-sm">Немає фото</span>
          </div>
        )}
      </div>

      {/* Main grid: AI Overview + Raw text vs Contact + Mini map + Status */}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">
              {flat.studio ? "Студія" : flat.rooms != null ? `${flat.rooms} кімн.` : "Кімнати ?"}
            </Badge>
            {flat.area != null && <Badge variant="outline">{flat.area} м²</Badge>}
            {flat.floor != null && (
              <Badge variant="outline">
                {flat.floorsTotal != null
                  ? `${flat.floor}/${flat.floorsTotal} пов.`
                  : `${flat.floor} пов.`}
              </Badge>
            )}
            <Badge variant="outline">Опалення: {HEATING_LABELS[flat.heating]}</Badge>
          </div>

          <AiOverview
            flat={flat}
            onRecheck={() => recheckMutation.mutate()}
            isRechecking={recheckMutation.isPending}
          />

          <Card>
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
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Контакти та посилання</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {flat.phone && (
                <a
                  href={`tel:${flat.phone}`}
                  className={cn(buttonVariants({ variant: "default" }), "w-full justify-start")}
                >
                  <Phone className="h-4 w-4" />
                  {flat.phone}
                </a>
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
            </CardContent>
          </Card>

          {/* Status & notes editor */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Статус та нотатки</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Select
                value={flat.status}
                onValueChange={(val) => {
                  if (val) updateMutation.mutate({ status: val as FlatStatus });
                }}
                disabled={updateMutation.isPending}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALL_STATUSES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {STATUS_LABELS[st]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Textarea
                value={note}
                onChange={(e) => setNoteDraft({ id: flat.id, text: e.target.value })}
                placeholder="Особисті нотатки..."
                rows={4}
              />

              <Button
                type="button"
                size="sm"
                className="w-full"
                disabled={!noteDirty || updateMutation.isPending}
                onClick={() => updateMutation.mutate({ userNote: note })}
              >
                <Save className="h-4 w-4" />
                Зберегти нотатку
              </Button>
            </CardContent>
          </Card>

          {/* Mini map */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Розташування</CardTitle>
            </CardHeader>
            <CardContent>
              {flat.lat != null && flat.lon != null ? (
                <div className="h-64 overflow-hidden rounded-lg border">
                  <LvivMap
                    listings={[flat]}
                    hoveredId={null}
                    selectedId={flat.id}
                    onSelectFlat={() => {}}
                    onHoverFlat={() => {}}
                    onBoundsChange={() => {}}
                    activeBounds={null}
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
    </div>
  );
}
