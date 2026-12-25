"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, EyeOff, Heart, Home, PhoneCall, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { GeminiBadge } from "@/components/flats/gemini-badge";
import { SourceLogo } from "@/components/flats/source-badge";
import {
  HEATING_LABELS,
  REMONT_LABELS,
  SELLER_LABELS,
  formatBathtubStatus,
  formatBedStatus,
  formatMoney,
  getCardThumbUrl,
  getScoreMeta,
  getSourceLabel,
  isGeminiChecked,
} from "@/components/flats/flat-utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { FlatListing, FlatStatus } from "@/types/flat";

type SavedTab = "saved" | "contacted" | "hidden";

interface FlatsResponse {
  listings?: FlatListing[];
  items?: FlatListing[];
}

export default function SavedPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<SavedTab>("saved");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const { data, isLoading, isError } = useQuery<FlatsResponse | FlatListing[]>({
    queryKey: ["flats", "saved-page"],
    queryFn: async () => {
      const res = await fetch("/api/flats?hideHidden=false");
      if (!res.ok) throw new Error(`Failed to fetch flats (${res.status})`);
      return res.json();
    },
  });

  const allFlats = useMemo(() => {
    if (!data) return [];
    if (Array.isArray(data)) return data;
    return data.listings ?? data.items ?? [];
  }, [data]);

  const byTab = useMemo(
    () => ({
      saved: allFlats.filter((f) => f.status === "saved"),
      contacted: allFlats.filter((f) => f.status === "contacted"),
      hidden: allFlats.filter((f) => f.status === "hidden"),
    }),
    [allFlats]
  );

  const selectedFlats = useMemo(
    () => allFlats.filter((f) => selectedIds.includes(f.id)).slice(0, 4),
    [allFlats, selectedIds]
  );

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: FlatStatus }) => {
      const res = await fetch(`/api/flats/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("Не вдалося оновити статус");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["flats"] });
      queryClient.invalidateQueries({ queryKey: ["queue"] });
      queryClient.invalidateQueries({ queryKey: ["queue-count"] });
    },
  });

  const toggleSelect = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      if (checked) {
        if (prev.includes(id) || prev.length >= 4) return prev;
        return [...prev, id];
      }
      return prev.filter((item) => item !== id);
    });
  };

  const renderList = (flats: FlatListing[]) => {
    if (flats.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-border/80 bg-card/50 p-10 text-center text-sm text-muted-foreground">
          У цьому списку ще немає квартир.
        </div>
      );
    }

    return (
      <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70 bg-card">
        {flats.map((flat) => {
          const isChecked = selectedIds.includes(flat.id);
          const disableCheck = !isChecked && selectedIds.length >= 4;
          const streetLabel = flat.street
            ? `${flat.street}${flat.house ? `, ${flat.house}` : ""}`
            : flat.district;
          const scoreMeta = getScoreMeta(flat.score);
          const specsLine = [
            flat.area ? `${flat.area} м²` : null,
            flat.floor != null
              ? `${flat.floor}${flat.floorsTotal ? `/${flat.floorsTotal}` : ""} пов.`
              : null,
            flat.remont !== "unknown" ? REMONT_LABELS[flat.remont] : null,
            flat.district || null,
          ]
            .filter(Boolean)
            .join(" · ");

          return (
            <div
              key={flat.id}
              className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="pt-1">
                  <Checkbox
                    checked={isChecked}
                    disabled={disableCheck}
                    aria-label={`Обрати ${flat.title} для порівняння`}
                    onCheckedChange={(checked) =>
                      toggleSelect(flat.id, Boolean(checked))
                    }
                  />
                </div>

                <div className="h-18 w-24 shrink-0 overflow-hidden rounded-lg bg-muted">
                  {flat.photos[0] ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={getCardThumbUrl(flat.photos[0])}
                      alt={flat.title}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                      <Home className="h-5 w-5" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold tabular-nums">
                      {formatMoney(flat.priceUah, "UAH")}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {formatMoney(flat.priceUsd, "USD")}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                        scoreMeta.badgeClass
                      )}
                    >
                      {scoreMeta.label}
                    </span>
                    {isGeminiChecked(flat) && <GeminiBadge compact />}
                  </div>

                  <p className="truncate text-sm font-medium">{streetLabel}</p>

                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <SourceLogo
                        source={flat.source}
                        sourceLabel={flat.sourceLabel}
                        className="h-3.5 w-3.5"
                      />
                      <span>{getSourceLabel(flat)}</span>
                    </span>
                    {specsLine && (
                      <>
                        <span>·</span>
                        <span>{specsLine}</span>
                      </>
                    )}
                  </div>

                  {flat.userNote && (
                    <p className="line-clamp-1 text-xs italic text-muted-foreground">
                      Нотатка: {flat.userNote}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                {flat.status !== "contacted" && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      statusMutation.mutate({ id: flat.id, status: "contacted" })
                    }
                  >
                    <PhoneCall className="h-3 w-3" />
                    Зв&apos;язались
                  </Button>
                )}
                {flat.status !== "saved" && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      statusMutation.mutate({ id: flat.id, status: "saved" })
                    }
                  >
                    <Heart className="h-3 w-3" />
                    Зберегти
                  </Button>
                )}
                {flat.status !== "hidden" && (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      statusMutation.mutate({ id: flat.id, status: "hidden" })
                    }
                    title="Приховати"
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Link
                  href={`/flats/${encodeURIComponent(flat.id)}`}
                  className={buttonVariants({ variant: "ghost", size: "xs" })}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Збережені та порівняння
          </h1>
          <p className="text-xs text-muted-foreground sm:text-sm">
            Позначте до 4 квартир, щоб порівняти їх параметри поруч.
          </p>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex items-center gap-2">
            <Badge variant="secondary">Обрано {selectedIds.length}/4</Badge>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSelectedIds([])}
            >
              <X className="h-3.5 w-3.5" />
              Очистити
            </Button>
          </div>
        )}
      </div>

      {isLoading && (
        <div className="h-48 animate-pulse rounded-xl border bg-muted/40" />
      )}

      {isError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">
          Не вдалося завантажити квартири.
        </div>
      )}

      {!isLoading && !isError && (
        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as SavedTab)}
        >
          <TabsList className="h-9">
            <TabsTrigger value="saved">
              Збережені ({byTab.saved.length})
            </TabsTrigger>
            <TabsTrigger value="contacted">
              Зв&apos;язались ({byTab.contacted.length})
            </TabsTrigger>
            <TabsTrigger value="hidden">
              Приховані ({byTab.hidden.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="saved" className="mt-4">
            {renderList(byTab.saved)}
          </TabsContent>
          <TabsContent value="contacted" className="mt-4">
            {renderList(byTab.contacted)}
          </TabsContent>
          <TabsContent value="hidden" className="mt-4">
            {renderList(byTab.hidden)}
          </TabsContent>
        </Tabs>
      )}

      {selectedFlats.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-border/70 bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">
            Порівняння обраних ({selectedFlats.length}/4)
          </h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">Параметр</TableHead>
                {selectedFlats.map((flat) => (
                  <TableHead key={flat.id} className="min-w-44">
                    <Link
                      href={`/flats/${encodeURIComponent(flat.id)}`}
                      className="inline-flex items-center gap-1 font-medium hover:underline"
                    >
                      {flat.street ?? flat.title}
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">Ціна</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id} className="tabular-nums">
                    {formatMoney(f.priceUah, "UAH")} ·{" "}
                    {formatMoney(f.priceUsd, "USD")}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Адреса</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id} className="whitespace-normal">
                    {f.street
                      ? `${f.street}${f.house ? `, ${f.house}` : ""}`
                      : f.district}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Площа</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {f.area != null ? `${f.area} м²` : "—"}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Поверх</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {f.floor != null
                      ? `${f.floor}${f.floorsTotal ? ` / ${f.floorsTotal}` : ""}`
                      : "—"}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Оцінка AI</TableCell>
                {selectedFlats.map((f) => {
                  const scoreMeta = getScoreMeta(f.score);
                  return (
                    <TableCell key={f.id}>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                          scoreMeta.badgeClass
                        )}
                      >
                        {scoreMeta.label}
                      </span>
                    </TableCell>
                  );
                })}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Ремонт</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{REMONT_LABELS[f.remont]}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Ліжко</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {formatBedStatus(f.doubleBed).label}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Санвузол</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {formatBathtubStatus(f.bathtub).label}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Опалення</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{HEATING_LABELS[f.heating]}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Продавець</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{SELLER_LABELS[f.seller]}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Нотатки Gemini</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id} className="whitespace-normal text-xs">
                    {f.geminiNotes.length > 0 ? (
                      <ul className="list-disc space-y-1 pl-4">
                        {f.geminiNotes.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Моя нотатка</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id} className="whitespace-normal text-xs">
                    {f.userNote || "—"}
                  </TableCell>
                ))}
              </TableRow>
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
