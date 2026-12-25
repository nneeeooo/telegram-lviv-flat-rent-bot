"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Heart, Home, PhoneCall, EyeOff, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SourceBadge } from "@/components/flats/source-badge";
import { getCardThumbUrl } from "@/components/flats/flat-utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import type { FlatListing, FlatStatus } from "@/types/flat";

type SavedTab = "saved" | "contacted" | "hidden";

interface FlatsResponse {
  listings?: FlatListing[];
  items?: FlatListing[];
}

function formatUah(value: number): string {
  return `${Math.round(value).toLocaleString("uk-UA")} ₴`;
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
      if (!res.ok) throw new Error("Failed to update flat status");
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
        <Card className="p-8 text-center text-sm text-muted-foreground">
          No flats in this list yet.
        </Card>
      );
    }

    return (
      <div className="grid gap-3 md:grid-cols-2">
        {flats.map((flat) => {
          const isChecked = selectedIds.includes(flat.id);
          const disableCheck = !isChecked && selectedIds.length >= 4;
          const streetLabel = flat.street
            ? `${flat.street}${flat.house ? `, ${flat.house}` : ""}`
            : flat.district;

          return (
            <Card key={flat.id} className="flex gap-3 p-4">
              <div className="pt-1">
                <Checkbox
                  checked={isChecked}
                  disabled={disableCheck}
                  aria-label={`Select ${flat.title} for comparison`}
                  onCheckedChange={(checked) =>
                    toggleSelect(flat.id, Boolean(checked))
                  }
                />
              </div>

              <div className="h-20 w-24 shrink-0 overflow-hidden rounded-md bg-muted">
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

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <SourceBadge source={flat.source} sourceLabel={flat.sourceLabel} />
                  <Badge variant="secondary">{flat.score}/5</Badge>
                  <span className="text-sm font-semibold">
                    {formatUah(flat.priceUah)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    (${Math.round(flat.priceUsd)})
                  </span>
                </div>

                <p className="truncate text-sm font-medium">{streetLabel}</p>

                <p className="text-xs text-muted-foreground">
                  {flat.area ? `${flat.area} m²` : "Area ?"} ·{" "}
                  {flat.floor != null
                    ? `${flat.floor}${flat.floorsTotal ? `/${flat.floorsTotal}` : ""} fl`
                    : "Floor ?"}
                  {" · "}
                  {flat.remont}
                </p>

                {flat.userNote && (
                  <p className="line-clamp-1 text-xs italic text-muted-foreground">
                    Note: {flat.userNote}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {flat.status !== "contacted" && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        statusMutation.mutate({ id: flat.id, status: "contacted" })
                      }
                    >
                      <PhoneCall className="h-3 w-3" />
                      Contacted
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
                      Save
                    </Button>
                  )}
                  {flat.status !== "hidden" && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() =>
                        statusMutation.mutate({ id: flat.id, status: "hidden" })
                      }
                    >
                      <EyeOff className="h-3 w-3" />
                      Hide
                    </Button>
                  )}
                  <Link
                    href={`/flats/${encodeURIComponent(flat.id)}`}
                    className={buttonVariants({ variant: "ghost", size: "xs" })}
                  >
                    Open
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Saved & Triage</h1>
          <p className="text-sm text-muted-foreground">
            Select up to 4 flats with checkboxes to compare them side by side.
          </p>
        </div>

        {selectedIds.length > 0 && (
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{selectedIds.length}/4 selected</Badge>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSelectedIds([])}
            >
              <X className="h-3.5 w-3.5" />
              Clear selection
            </Button>
          </div>
        )}
      </div>

      {isLoading && (
        <div className="h-48 animate-pulse rounded-xl border bg-muted/40" />
      )}

      {isError && (
        <Card className="p-6 text-sm text-destructive">
          Failed to load flats.
        </Card>
      )}

      {!isLoading && !isError && (
        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as SavedTab)}
        >
          <TabsList>
            <TabsTrigger value="saved">
              Saved ({byTab.saved.length})
            </TabsTrigger>
            <TabsTrigger value="contacted">
              Contacted ({byTab.contacted.length})
            </TabsTrigger>
            <TabsTrigger value="hidden">
              Hidden ({byTab.hidden.length})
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
        <Card className="p-4">
          <h2 className="mb-3 text-base font-semibold">
            Side-by-side comparison ({selectedFlats.length}/4)
          </h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-36">Attribute</TableHead>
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
                <TableCell className="font-medium">Price (UAH / USD)</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {formatUah(f.priceUah)} · ${Math.round(f.priceUsd)}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Street</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id} className="whitespace-normal">
                    {f.street
                      ? `${f.street}${f.house ? `, ${f.house}` : ""}`
                      : f.district}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Area</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {f.area != null ? `${f.area} m²` : "—"}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Floor</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    {f.floor != null
                      ? `${f.floor}${f.floorsTotal ? ` / ${f.floorsTotal}` : ""}`
                      : "—"}
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Score</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>
                    <Badge variant="secondary">{f.score}/5</Badge>
                  </TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Remont</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{f.remont}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Double bed</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{f.doubleBed}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Bathtub</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{f.bathtub}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Heating</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{f.heating}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Seller</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id}>{f.seller}</TableCell>
                ))}
              </TableRow>
              <TableRow>
                <TableCell className="font-medium">Gemini notes</TableCell>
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
                <TableCell className="font-medium">User note</TableCell>
                {selectedFlats.map((f) => (
                  <TableCell key={f.id} className="whitespace-normal text-xs">
                    {f.userNote || "—"}
                  </TableCell>
                ))}
              </TableRow>
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
