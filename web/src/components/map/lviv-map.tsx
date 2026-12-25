"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import {
  setWorkerUrl,
  type FillLayerSpecification,
  type FilterSpecification,
  type LineLayerSpecification,
} from "maplibre-gl";
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";
import MapGL, {
  Layer,
  Marker,
  NavigationControl,
  Source,
  type MapLayerMouseEvent,
  type MapRef,
  type ViewStateChangeEvent,
} from "react-map-gl/maplibre";
import Supercluster from "supercluster";
import {
  ChevronDown,
  ChevronUp,
  Heart,
  ImageOff,
  Layers,
  LocateFixed,
  Phone,
  Search,
  Star,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  formatFlatPrices,
  getCardThumbUrl,
  getScoreMeta,
  STATUS_LABELS,
} from "@/components/flats/flat-utils";
import streetsGeo from "@/data/streets-geo.json";
import { STREETS_DATA } from "@/lib/streets";
import { cn } from "@/lib/utils";
import type { FlatListing, StreetTier } from "@/types/flat";

if (typeof window !== "undefined") {
  setWorkerUrl("/maplibre-gl-worker.mjs");
}

export interface LvivMapProps {
  listings: FlatListing[];
  hoveredId?: string | null;
  selectedId?: string | null;
  onSelectFlat?: (flat: FlatListing) => void;
  onHoverFlat?: (id: string | null) => void;
  onBoundsChange?: (bounds: [number, number, number, number] | null) => void;
  activeBounds?: [number, number, number, number] | null;
  selectedStreets?: string[];
  onToggleStreet?: (shortName: string) => void;
  streetTiers?: Record<string, StreetTier>;
  highlightedStreet?: string | null;
  currency?: "UAH" | "USD";
  className?: string;
  initialCenter?: [number, number];
  initialZoom?: number;
}

const MAP_STYLE_LIGHT =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const MAP_STYLE_DARK =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const DEFAULT_CENTER: [number, number] = [24.006, 49.83];
const DEFAULT_ZOOM = 13.5;
const DEFAULT_BBOX: [number, number, number, number] = [23.92, 49.78, 24.1, 49.88];
const BBOX_EPSILON = 1e-5;
const PREVIEW_CARD_WIDTH = 276;
const PREVIEW_FLIP_THRESHOLD_Y = 136;

const MAP_CONTAINER_STYLE = { width: "100%", height: "100%" } as const;

const INTERACTIVE_LAYER_IDS = [
  "lviv-streets-hit",
  "lviv-streets-excluded",
  "lviv-streets-listed",
  "lviv-streets-adjacent",
  "lviv-streets-hover",
  "lviv-streets-selected",
];

const LINE_ROUND_LAYOUT: NonNullable<LineLayerSpecification["layout"]> = {
  "line-cap": "round",
  "line-join": "round",
};

const FILTER_EXCLUDED: FilterSpecification = ["==", ["get", "tier"], "excluded"];
const FILTER_ADJACENT: FilterSpecification = ["==", ["get", "tier"], "adjacent"];
const FILTER_LISTED: FilterSpecification = ["==", ["get", "tier"], "listed"];
const FILTER_NONE: FilterSpecification = ["==", ["get", "shortName"], "__none__"];

const BASE_STREETS_GEO = streetsGeo as GeoJSON.FeatureCollection;

const HULL_GEOJSON: GeoJSON.FeatureCollection = (() => {
  const hull = STREETS_DATA.hull;
  const ring =
    hull.length > 0 &&
    (hull[0][0] !== hull[hull.length - 1][0] ||
      hull[0][1] !== hull[hull.length - 1][1])
      ? [...hull, hull[0]]
      : hull;

  return {
    type: "FeatureCollection",
    features:
      ring.length >= 4
        ? [
            {
              type: "Feature",
              properties: { district: STREETS_DATA.district },
              geometry: {
                type: "Polygon",
                coordinates: [ring],
              },
            },
          ]
        : [],
  };
})();

interface ThemeLayerPaints {
  zoneFill: NonNullable<FillLayerSpecification["paint"]>;
  zoneLine: NonNullable<LineLayerSpecification["paint"]>;
  hit: NonNullable<LineLayerSpecification["paint"]>;
  excluded: NonNullable<LineLayerSpecification["paint"]>;
  adjacent: NonNullable<LineLayerSpecification["paint"]>;
  listed: NonNullable<LineLayerSpecification["paint"]>;
  hoverHalo: NonNullable<LineLayerSpecification["paint"]>;
  hoverLine: NonNullable<LineLayerSpecification["paint"]>;
  selectedHalo: NonNullable<LineLayerSpecification["paint"]>;
  selectedLine: NonNullable<LineLayerSpecification["paint"]>;
}

const LAYER_PAINTS: Record<"light" | "dark", ThemeLayerPaints> = {
  light: {
    zoneFill: {
      "fill-color": "#10b981",
      "fill-opacity": 0.06,
    },
    zoneLine: {
      "line-color": "#047857",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 1.4, 15.5, 2.2],
      "line-opacity": 0.68,
      "line-dasharray": [3, 2],
    },
    hit: {
      "line-color": "#000000",
      "line-width": 22,
      "line-opacity": 0.01,
    },
    excluded: {
      "line-color": "#64748b",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 1.2, 15.5, 2],
      "line-opacity": 0.45,
      "line-dasharray": [2, 2],
    },
    adjacent: {
      "line-color": "#d97706",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 2, 15.5, 3.4],
      "line-opacity": 0.68,
    },
    listed: {
      "line-color": "#059669",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 2.6, 15.5, 4.4],
      "line-opacity": 0.88,
    },
    hoverHalo: {
      "line-color": "#0ea5e9",
      "line-width": 12,
      "line-opacity": 0.28,
    },
    hoverLine: {
      "line-color": "#0284c7",
      "line-width": 5,
      "line-opacity": 0.96,
    },
    selectedHalo: {
      "line-color": "#2563eb",
      "line-width": 11,
      "line-opacity": 0.24,
    },
    selectedLine: {
      "line-color": "#1d4ed8",
      "line-width": 5,
      "line-opacity": 1,
    },
  },
  dark: {
    zoneFill: {
      "fill-color": "#34d399",
      "fill-opacity": 0.09,
    },
    zoneLine: {
      "line-color": "#34d399",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 1.5, 15.5, 2.4],
      "line-opacity": 0.78,
      "line-dasharray": [3, 2],
    },
    hit: {
      "line-color": "#000000",
      "line-width": 22,
      "line-opacity": 0.01,
    },
    excluded: {
      "line-color": "#94a3b8",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 1.2, 15.5, 2],
      "line-opacity": 0.42,
      "line-dasharray": [2, 2],
    },
    adjacent: {
      "line-color": "#fbbf24",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 2.1, 15.5, 3.6],
      "line-opacity": 0.76,
    },
    listed: {
      "line-color": "#34d399",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11.5, 2.8, 15.5, 4.6],
      "line-opacity": 0.92,
    },
    hoverHalo: {
      "line-color": "#38bdf8",
      "line-width": 13,
      "line-opacity": 0.36,
    },
    hoverLine: {
      "line-color": "#7dd3fc",
      "line-width": 5.2,
      "line-opacity": 1,
    },
    selectedHalo: {
      "line-color": "#3b82f6",
      "line-width": 12,
      "line-opacity": 0.4,
    },
    selectedLine: {
      "line-color": "#60a5fa",
      "line-width": 5.2,
      "line-opacity": 1,
    },
  },
};

function subscribeDarkMode(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("flats-theme-change", onStoreChange);
  const observer = new MutationObserver(onStoreChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => {
    window.removeEventListener("flats-theme-change", onStoreChange);
    observer.disconnect();
  };
}

function getDarkModeSnapshot(): boolean {
  return document.documentElement.classList.contains("dark");
}

function getDarkModeServerSnapshot(): boolean {
  return false;
}

function formatMarkerPrice(
  flat: FlatListing,
  currency?: "UAH" | "USD"
): string {
  const effectiveCurrency =
    currency ?? (flat.priceCurrency === "USD" ? "USD" : "UAH");
  if (effectiveCurrency === "USD") {
    return `$${Math.round(flat.priceUsd)}`;
  }
  if (flat.priceUah >= 1000) {
    const rounded = Math.round((flat.priceUah / 1000) * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}k ₴`;
  }
  return `${Math.round(flat.priceUah)} ₴`;
}

function getMarkerScoreTheme(score: number): {
  pillBg: string;
  pointerFill: string;
} {
  if (score >= 4) {
    return {
      pillBg: "bg-emerald-600 text-white",
      pointerFill: "fill-emerald-600",
    };
  }
  if (score === 3) {
    return {
      pillBg: "bg-amber-500 text-white",
      pointerFill: "fill-amber-500",
    };
  }
  return {
    pillBg: "bg-rose-600 text-white",
    pointerFill: "fill-rose-600",
  };
}

function pluralizeListings(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return "оголошень";
  if (mod10 >= 1 && mod10 <= 4) return "оголошення";
  return "оголошень";
}

function getClusterSizeClass(pointCount: number): string {
  if (pointCount >= 40) return "size-12 text-sm";
  if (pointCount >= 16) return "size-11 text-[13px]";
  if (pointCount >= 6) return "size-10 text-xs";
  return "size-9 text-xs";
}

function formatStreetTierLabel(tier: string): string {
  if (tier === "listed") return "Основна";
  if (tier === "excluded") return "Вимкнена";
  return "Прилегла";
}

function streetTierDotClass(tier: string): string {
  if (tier === "listed") return "bg-emerald-600 dark:bg-emerald-400";
  if (tier === "excluded") return "bg-slate-500 dark:bg-slate-400";
  return "bg-amber-600 dark:bg-amber-400";
}

interface LocalHoverAnchor {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ClusterMarkerProps {
  clusterId: number;
  lon: number;
  lat: number;
  pointCount: number;
  isHovered: boolean;
  onExpand: (clusterId: number, lon: number, lat: number) => void;
  onHoverChange: (clusterId: number | null) => void;
}

const ClusterMarker = memo(function ClusterMarker({
  clusterId,
  lon,
  lat,
  pointCount,
  isHovered,
  onExpand,
  onHoverChange,
}: ClusterMarkerProps) {
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onExpand(clusterId, lon, lat);
  };

  const countLabel = `${pointCount} ${pluralizeListings(pointCount)}`;

  return (
    <Marker
      longitude={lon}
      latitude={lat}
      anchor="center"
      style={{ zIndex: isHovered ? 18 : 8 }}
    >
      <button
        type="button"
        onClick={handleClick}
        onMouseEnter={() => onHoverChange(clusterId)}
        onMouseLeave={() => onHoverChange(null)}
        title={`${countLabel} — наблизити`}
        aria-label={`Кластер: ${countLabel}. Натисніть, щоб наблизити`}
        className={cn(
          "flex cursor-pointer items-center justify-center rounded-full border-2 border-white bg-slate-900/95 font-bold tabular-nums text-white shadow-md ring-4 ring-slate-900/20 transition-all duration-150 focus-visible:outline-none focus-visible:ring-sky-500/60 dark:border-slate-900 dark:bg-slate-100 dark:text-slate-950 dark:ring-slate-100/25",
          getClusterSizeClass(pointCount),
          isHovered &&
            "scale-112 border-sky-200 ring-6 ring-sky-500/35 dark:border-sky-700 dark:ring-sky-400/40"
        )}
      >
        {pointCount}
      </button>
    </Marker>
  );
});

interface FlatPriceMarkerProps {
  flat: FlatListing;
  lon: number;
  lat: number;
  currency?: "UAH" | "USD";
  isHovered: boolean;
  isSelected: boolean;
  onSelect?: (flat: FlatListing) => void;
  onMarkerEnter: (id: string, lon: number, lat: number) => void;
  onMarkerLeave: (id: string) => void;
}

const FlatPriceMarker = memo(function FlatPriceMarker({
  flat,
  lon,
  lat,
  currency,
  isHovered,
  isSelected,
  onSelect,
  onMarkerEnter,
  onMarkerLeave,
}: FlatPriceMarkerProps) {
  const isSaved = flat.status === "saved";
  const isContacted = flat.status === "contacted";
  const isViewed = flat.status === "viewed";
  const isHidden = flat.status === "hidden";

  const zIndex = isSelected
    ? 30
    : isHovered
      ? 20
      : isSaved || isContacted
        ? 10
        : isHidden
          ? 1
          : isViewed
            ? 3
            : 5;

  const scoreTheme = getMarkerScoreTheme(flat.score);
  const priceLabel = formatMarkerPrice(flat, currency);
  const address = flat.street
    ? [flat.street, flat.house].filter(Boolean).join(", ")
    : flat.title;

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onSelect?.(flat);
  };

  const isElevated = isSelected || isHovered;

  return (
    <Marker
      longitude={lon}
      latitude={lat}
      anchor="bottom"
      style={{ zIndex }}
    >
      <button
        type="button"
        onClick={handleClick}
        onMouseEnter={() => onMarkerEnter(flat.id, lon, lat)}
        onMouseLeave={() => onMarkerLeave(flat.id)}
        onFocus={() => onMarkerEnter(flat.id, lon, lat)}
        onBlur={() => onMarkerLeave(flat.id)}
        aria-label={`${address} — ${priceLabel}`}
        className={cn(
          "group relative flex origin-bottom cursor-pointer flex-col items-center drop-shadow-[0_2px_4px_rgba(0,0,0,0.28)] transition-all duration-150 focus-visible:outline-none",
          isSelected
            ? "scale-115 drop-shadow-[0_4px_10px_rgba(0,0,0,0.42)]"
            : isHovered
              ? "scale-110 drop-shadow-[0_3px_8px_rgba(0,0,0,0.36)]"
              : "hover:scale-105",
          !isElevated && isViewed && "opacity-70 saturate-50",
          !isElevated && isHidden && "opacity-45 grayscale"
        )}
      >
        <span
          className={cn(
            "relative z-10 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-4 font-bold tracking-tight tabular-nums whitespace-nowrap transition-shadow duration-150",
            scoreTheme.pillBg,
            isSelected
              ? "border-white ring-[2.5px] ring-slate-950/90 dark:border-slate-950 dark:ring-white/95"
              : isHovered
                ? "border-white ring-2 ring-white/85 dark:border-slate-900 dark:ring-white/80"
                : isSaved
                  ? "border-white ring-2 ring-emerald-300/95 dark:border-slate-900 dark:ring-emerald-400/90"
                  : isContacted
                    ? "border-white ring-2 ring-sky-300/95 dark:border-slate-900 dark:ring-sky-400/90"
                    : "border-white/85 dark:border-slate-900/85"
          )}
        >
          {isContacted && <Phone className="size-2.5 shrink-0 opacity-95" />}
          <span>{priceLabel}</span>

          {isSaved && (
            <span
              aria-hidden="true"
              className="absolute -top-1.5 -right-1.5 flex size-3.5 items-center justify-center rounded-full bg-rose-500 text-white shadow-xs ring-[1.5px] ring-white dark:ring-slate-900"
            >
              <Heart className="size-2 fill-current" />
            </span>
          )}
        </span>

        {/* Crisp seamless pointer stem */}
        <svg
          aria-hidden="true"
          viewBox="0 0 12 6.5"
          className="relative z-20 -mt-[1.5px] h-[6px] w-[11px] shrink-0 overflow-visible"
        >
          <path d="M1 0 L6 5.5 L11 0 Z" className={scoreTheme.pointerFill} />
          <path
            d="M1 0.25 L6 5.5 L11 0.25"
            fill="none"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={cn(
              isSelected
                ? "stroke-white dark:stroke-slate-950"
                : "stroke-white/85 dark:stroke-slate-900/85"
            )}
          />
        </svg>
      </button>
    </Marker>
  );
});

interface HoverPreviewCardProps {
  flat: FlatListing;
  anchor: LocalHoverAnchor;
  currency?: "UAH" | "USD";
}

const HoverPreviewCard = memo(function HoverPreviewCard({
  flat,
  anchor,
  currency,
}: HoverPreviewCardProps) {
  const [failedThumbSrc, setFailedThumbSrc] = useState<string | null>(null);
  const effectiveCurrency =
    currency ?? (flat.priceCurrency === "USD" ? "USD" : "UAH");
  const { primary, secondary } = formatFlatPrices(flat, effectiveCurrency);
  const scoreMeta = getScoreMeta(flat.score);
  const thumb = flat.photos[0] ? getCardThumbUrl(flat.photos[0]) : null;
  const showThumb = Boolean(thumb && failedThumbSrc !== thumb);
  const address = flat.street
    ? [flat.street, flat.house].filter(Boolean).join(", ")
    : flat.title;

  const specs = [
    flat.studio ? "Студія" : flat.rooms != null ? `${flat.rooms} кімн.` : null,
    flat.area != null ? `${flat.area} м²` : null,
    flat.floor != null
      ? flat.floorsTotal != null
        ? `${flat.floor}/${flat.floorsTotal} пов.`
        : `${flat.floor} пов.`
      : null,
  ]
    .filter((item): item is string => Boolean(item))
    .join(" · ");

  const cardWidth = Math.min(PREVIEW_CARD_WIDTH, Math.max(200, anchor.width - 24));
  const clampedLeft = Math.min(
    Math.max(12, anchor.x - cardWidth / 2),
    Math.max(12, anchor.width - cardWidth - 12)
  );
  const placeBelow = anchor.y < PREVIEW_FLIP_THRESHOLD_Y;
  const top = placeBelow
    ? Math.min(anchor.y + 10, Math.max(12, anchor.height - 96))
    : Math.max(96, anchor.y - 40);

  const showStatusTag = flat.status !== "new";

  return (
    <div
      role="tooltip"
      style={{
        left: clampedLeft,
        top,
        width: cardWidth,
      }}
      className={cn(
        "pointer-events-none absolute z-40 overflow-hidden rounded-xl border border-border/80 bg-popover/95 text-popover-foreground shadow-xl backdrop-blur-md animate-in fade-in-0 zoom-in-95 duration-150",
        !placeBelow && "-translate-y-full"
      )}
    >
      <div className="flex items-stretch">
        <div className="relative h-[78px] w-[86px] shrink-0 overflow-hidden bg-muted">
          {showThumb && thumb ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={thumb}
              alt=""
              loading="eager"
              decoding="async"
              onError={() => setFailedThumbSrc(thumb)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground/60">
              <ImageOff className="size-4" />
            </div>
          )}
          {flat.status === "saved" && (
            <span className="absolute top-1.5 left-1.5 flex size-4 items-center justify-center rounded-full bg-rose-500/95 text-white shadow-xs">
              <Heart className="size-2.5 fill-current" />
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-between px-2.5 py-2">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate text-[13px] leading-tight font-bold tabular-nums">
                {primary}
              </span>
              <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                {secondary}
              </span>
            </div>
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] leading-none font-semibold tabular-nums",
                scoreMeta.badgeClass
              )}
            >
              <Star className="size-2.5 fill-current" />
              {scoreMeta.label}
            </span>
          </div>

          <p className="truncate text-[11px] font-medium text-foreground/90">
            {address}
          </p>

          <div className="flex items-center justify-between gap-1.5 text-[10px] text-muted-foreground">
            <span className="truncate">{specs || flat.district}</span>
            {showStatusTag && (
              <span
                className={cn(
                  "shrink-0 rounded px-1 py-0.5 text-[9px] leading-none font-medium",
                  flat.status === "saved"
                    ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                    : flat.status === "contacted"
                      ? "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                      : "bg-muted text-muted-foreground"
                )}
              >
                {STATUS_LABELS[flat.status]}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export const LvivMap = memo(function LvivMap({
  listings,
  hoveredId,
  selectedId,
  onSelectFlat,
  onHoverFlat,
  onBoundsChange,
  activeBounds,
  selectedStreets = [],
  onToggleStreet,
  streetTiers,
  highlightedStreet = null,
  currency,
  className,
  initialCenter = DEFAULT_CENTER,
  initialZoom = DEFAULT_ZOOM,
}: LvivMapProps) {
  const mapRef = useRef<MapRef | null>(null);
  const programmaticMoveRef = useRef(false);

  const [viewport, setViewport] = useState<{
    bbox: [number, number, number, number];
    zoomFloor: number;
  }>(() => ({
    bbox: DEFAULT_BBOX,
    zoomFloor: Math.floor(initialZoom),
  }));
  const [hasMoved, setHasMoved] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [hoveredClusterId, setHoveredClusterId] = useState<number | null>(null);
  const [localHover, setLocalHover] = useState<LocalHoverAnchor | null>(null);
  const [hoveredStreet, setHoveredStreet] = useState<{
    name: string;
    shortName: string;
    tier: string;
  } | null>(null);

  const isDark = useSyncExternalStore(
    subscribeDarkMode,
    getDarkModeSnapshot,
    getDarkModeServerSnapshot
  );

  const paints = isDark ? LAYER_PAINTS.dark : LAYER_PAINTS.light;

  const geoListings = useMemo(
    () =>
      listings.filter(
        (item): item is FlatListing & { lat: number; lon: number } =>
          item.lat != null &&
          item.lon != null &&
          Number.isFinite(item.lat) &&
          Number.isFinite(item.lon)
      ),
    [listings]
  );

  const clusterIndex = useMemo(() => {
    const index = new Supercluster<{ flat: FlatListing }>({
      radius: 46,
      maxZoom: 16,
    });
    index.load(
      geoListings.map((flat) => ({
        type: "Feature",
        properties: { flat },
        geometry: {
          type: "Point",
          coordinates: [flat.lon, flat.lat],
        },
      }))
    );
    return index;
  }, [geoListings]);

  const clusters = useMemo(
    () => clusterIndex.getClusters(viewport.bbox, viewport.zoomFloor),
    [clusterIndex, viewport.bbox, viewport.zoomFloor]
  );

  const visibleFlatsById = useMemo(() => {
    const byId = new Map<string, FlatListing>();
    for (const feature of clusters) {
      const props = feature.properties as
        | { cluster: true }
        | { cluster?: false; flat: FlatListing };
      if (!props.cluster && props.flat) {
        byId.set(props.flat.id, props.flat);
      }
    }
    return byId;
  }, [clusters]);

  const hoveredPreviewFlat = localHover
    ? (visibleFlatsById.get(localHover.id) ?? null)
    : null;

  const syncViewportBounds = useCallback((zoomOverride?: number) => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    const bounds = map.getBounds();
    const nextBbox: [number, number, number, number] = [
      bounds.getWest(),
      bounds.getSouth(),
      bounds.getEast(),
      bounds.getNorth(),
    ];
    const nextZoomFloor = Math.floor(zoomOverride ?? map.getZoom());

    setViewport((prev) => {
      if (
        prev.zoomFloor === nextZoomFloor &&
        Math.abs(prev.bbox[0] - nextBbox[0]) < BBOX_EPSILON &&
        Math.abs(prev.bbox[1] - nextBbox[1]) < BBOX_EPSILON &&
        Math.abs(prev.bbox[2] - nextBbox[2]) < BBOX_EPSILON &&
        Math.abs(prev.bbox[3] - nextBbox[3]) < BBOX_EPSILON
      ) {
        return prev;
      }
      return { bbox: nextBbox, zoomFloor: nextZoomFloor };
    });
  }, []);

  const handleLoad = useCallback(() => {
    syncViewportBounds();
  }, [syncViewportBounds]);

  const handleMoveStart = useCallback(() => {
    setLocalHover((prev) => (prev === null ? prev : null));
    setHoveredClusterId((prev) => (prev === null ? prev : null));
    setHoveredStreet((prev) => (prev === null ? prev : null));
  }, []);

  const handleMoveEnd = useCallback(
    (evt: ViewStateChangeEvent) => {
      syncViewportBounds(evt.viewState.zoom);
      if (programmaticMoveRef.current) {
        programmaticMoveRef.current = false;
        return;
      }
      setHasMoved(true);
    },
    [syncViewportBounds]
  );

  const handleResetView = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    setLocalHover(null);
    setHoveredClusterId(null);
    setHasMoved(false);

    const c = map.getCenter();
    const alreadyCentered =
      Math.abs(c.lng - initialCenter[0]) < 1e-4 &&
      Math.abs(c.lat - initialCenter[1]) < 1e-4 &&
      Math.abs(map.getZoom() - initialZoom) < 0.05 &&
      Math.abs(map.getBearing()) < 0.5 &&
      Math.abs(map.getPitch()) < 0.5;

    if (alreadyCentered) return;

    programmaticMoveRef.current = true;
    map.flyTo({
      center: initialCenter,
      zoom: initialZoom,
      bearing: 0,
      pitch: 0,
      duration: 450,
      essential: true,
    });
  }, [initialCenter, initialZoom]);

  const handleSearchArea = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map || !onBoundsChange) return;
    const b = map.getBounds();
    onBoundsChange([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
    setHasMoved(false);
  }, [onBoundsChange]);

  const handleClearArea = useCallback(() => {
    onBoundsChange?.(null);
    setHasMoved(false);
  }, [onBoundsChange]);

  const handleClusterExpand = useCallback(
    (clusterId: number, lon: number, lat: number) => {
      const expansionZoom = Math.min(
        clusterIndex.getClusterExpansionZoom(clusterId) + 0.5,
        17.5
      );
      setHoveredClusterId(null);
      mapRef.current?.flyTo({
        center: [lon, lat],
        zoom: expansionZoom,
        duration: 420,
        essential: true,
      });
    },
    [clusterIndex]
  );

  const handleClusterHover = useCallback((clusterId: number | null) => {
    setHoveredClusterId(clusterId);
    if (clusterId !== null) {
      setHoveredStreet((prev) => (prev === null ? prev : null));
      setLocalHover((prev) => (prev === null ? prev : null));
    }
  }, []);

  const handleMarkerEnter = useCallback(
    (id: string, lon: number, lat: number) => {
      onHoverFlat?.(id);
      setHoveredStreet((prev) => (prev === null ? prev : null));
      const map = mapRef.current?.getMap();
      if (!map) return;
      const pt = map.project([lon, lat]);
      const rect = map.getContainer().getBoundingClientRect();
      setLocalHover({
        id,
        x: pt.x,
        y: pt.y,
        width: rect.width,
        height: rect.height,
      });
    },
    [onHoverFlat]
  );

  const handleMarkerSelect = useCallback(
    (flat: FlatListing) => {
      setLocalHover(null);
      onSelectFlat?.(flat);
    },
    [onSelectFlat]
  );

  const handleMarkerLeave = useCallback(
    (id: string) => {
      onHoverFlat?.(null);
      setLocalHover((prev) => (prev?.id === id ? null : prev));
    },
    [onHoverFlat]
  );

  const handleMapMouseMove = useCallback((evt: MapLayerMouseEvent) => {
    const feat = evt.features?.[0];
    const props = feat?.properties as
      | { name?: string; shortName?: string; tier?: string }
      | undefined;
    const nextShort = props?.shortName && props?.name ? props.shortName : null;
    setHoveredStreet((prev) => {
      if (!nextShort || !props?.name) return prev === null ? prev : null;
      if (prev?.shortName === nextShort && prev.tier === (props.tier ?? "listed")) {
        return prev;
      }
      return {
        name: props.name,
        shortName: nextShort,
        tier: props.tier ?? "listed",
      };
    });
  }, []);

  const handleMapMouseLeave = useCallback(() => {
    setHoveredStreet((prev) => (prev === null ? prev : null));
  }, []);

  const handleMapClick = useCallback(
    (evt: MapLayerMouseEvent) => {
      if (!onToggleStreet) return;
      const feat = evt.features?.[0];
      const shortName = feat?.properties?.shortName;
      if (typeof shortName === "string" && shortName) {
        onToggleStreet(shortName);
      }
    },
    [onToggleStreet]
  );

  const selectedStreetFilter = useMemo<FilterSpecification>(
    () =>
      selectedStreets.length > 0
        ? ["in", ["get", "shortName"], ["literal", selectedStreets]]
        : FILTER_NONE,
    [selectedStreets]
  );

  const streetsGeoWithTiers = useMemo(() => {
    if (!streetTiers || Object.keys(streetTiers).length === 0) {
      return BASE_STREETS_GEO;
    }
    return {
      ...BASE_STREETS_GEO,
      features: BASE_STREETS_GEO.features.map((feat) => {
        const shortName = feat.properties?.shortName;
        if (typeof shortName === "string" && streetTiers[shortName]) {
          return {
            ...feat,
            properties: {
              ...feat.properties,
              tier: streetTiers[shortName],
            },
          };
        }
        return feat;
      }),
    };
  }, [streetTiers]);

  const hasExcludedStreets = useMemo(
    () =>
      Boolean(
        streetTiers && Object.values(streetTiers).some((t) => t === "excluded")
      ),
    [streetTiers]
  );

  const activeHoverStreet = hoveredStreet?.shortName ?? highlightedStreet;
  const hoveredStreetFilter = useMemo<FilterSpecification>(
    () =>
      activeHoverStreet
        ? ["==", ["get", "shortName"], activeHoverStreet]
        : FILTER_NONE,
    [activeHoverStreet]
  );

  const showBoundsControls = Boolean(onBoundsChange && (hasMoved || activeBounds));

  return (
    <div className={cn("relative h-full w-full overflow-hidden", className)}>
      <MapGL
        ref={mapRef}
        initialViewState={{
          longitude: initialCenter[0],
          latitude: initialCenter[1],
          zoom: initialZoom,
        }}
        mapStyle={isDark ? MAP_STYLE_DARK : MAP_STYLE_LIGHT}
        interactiveLayerIds={INTERACTIVE_LAYER_IDS}
        cursor={hoveredStreet && onToggleStreet ? "pointer" : "grab"}
        onMouseMove={handleMapMouseMove}
        onMouseLeave={handleMapMouseLeave}
        onClick={handleMapClick}
        onLoad={handleLoad}
        onMoveStart={handleMoveStart}
        onMoveEnd={handleMoveEnd}
        style={MAP_CONTAINER_STYLE}
      >
        <NavigationControl position="top-right" />

        {/* District Hull Polygon */}
        <Source id="lviv-zone-hull" type="geojson" data={HULL_GEOJSON}>
          <Layer id="lviv-zone-fill" type="fill" paint={paints.zoneFill} />
          <Layer id="lviv-zone-line" type="line" paint={paints.zoneLine} />
        </Source>

        {/* Exact OSM Streets (excluded, adjacent, listed, hover, selected) */}
        <Source id="lviv-streets" type="geojson" data={streetsGeoWithTiers}>
          <Layer
            id="lviv-streets-hit"
            type="line"
            layout={LINE_ROUND_LAYOUT}
            paint={paints.hit}
          />
          <Layer
            id="lviv-streets-excluded"
            type="line"
            filter={FILTER_EXCLUDED}
            layout={LINE_ROUND_LAYOUT}
            paint={paints.excluded}
          />
          <Layer
            id="lviv-streets-adjacent"
            type="line"
            filter={FILTER_ADJACENT}
            layout={LINE_ROUND_LAYOUT}
            paint={paints.adjacent}
          />
          <Layer
            id="lviv-streets-listed"
            type="line"
            filter={FILTER_LISTED}
            layout={LINE_ROUND_LAYOUT}
            paint={paints.listed}
          />
          <Layer
            id="lviv-streets-hover-halo"
            type="line"
            filter={hoveredStreetFilter}
            layout={LINE_ROUND_LAYOUT}
            paint={paints.hoverHalo}
          />
          <Layer
            id="lviv-streets-hover"
            type="line"
            filter={hoveredStreetFilter}
            layout={LINE_ROUND_LAYOUT}
            paint={paints.hoverLine}
          />
          <Layer
            id="lviv-streets-selected-halo"
            type="line"
            filter={selectedStreetFilter}
            layout={LINE_ROUND_LAYOUT}
            paint={paints.selectedHalo}
          />
          <Layer
            id="lviv-streets-selected"
            type="line"
            filter={selectedStreetFilter}
            layout={LINE_ROUND_LAYOUT}
            paint={paints.selectedLine}
          />
        </Source>

        {/* Clusters & Price Pill Markers */}
        {clusters.map((feature) => {
          const [lon, lat] = feature.geometry.coordinates;
          const props = feature.properties as
            | {
                cluster: true;
                cluster_id: number;
                point_count: number;
              }
            | {
                cluster?: false;
                flat: FlatListing;
              };

          if (props.cluster) {
            return (
              <ClusterMarker
                key={`cluster-${props.cluster_id}`}
                clusterId={props.cluster_id}
                lon={lon}
                lat={lat}
                pointCount={props.point_count}
                isHovered={hoveredClusterId === props.cluster_id}
                onExpand={handleClusterExpand}
                onHoverChange={handleClusterHover}
              />
            );
          }

          const flat = props.flat;
          const isSelected = flat.id === selectedId;
          const isHovered = flat.id === hoveredId || flat.id === localHover?.id;

          return (
            <FlatPriceMarker
              key={flat.id}
              flat={flat}
              lon={lon}
              lat={lat}
              currency={currency}
              isHovered={isHovered}
              isSelected={isSelected}
              onSelect={handleMarkerSelect}
              onMarkerEnter={handleMarkerEnter}
              onMarkerLeave={handleMarkerLeave}
            />
          );
        })}
      </MapGL>

      {/* Floating Marker Hover Preview Card */}
      {localHover && hoveredPreviewFlat && (
        <HoverPreviewCard
          flat={hoveredPreviewFlat}
          anchor={localHover}
          currency={currency}
        />
      )}

      {/* Re-center ("Скинути вигляд") Control next to MapLibre NavigationControl */}
      <div className="pointer-events-none absolute top-2.5 right-12 z-10">
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          onClick={handleResetView}
          title="Скинути вигляд"
          aria-label="Скинути вигляд"
          className="pointer-events-auto size-[30px] rounded-lg border-border/80 bg-background/85 text-foreground shadow-md backdrop-blur-md hover:bg-background dark:border-white/15 dark:bg-zinc-900/85 dark:hover:bg-zinc-900"
        >
          <LocateFixed className="size-4" />
        </Button>
      </div>

      {/* Floating Search / Clear Area Glassmorphic Pill */}
      {showBoundsControls && (
        <div className="pointer-events-none absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5">
          {hasMoved && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="pointer-events-auto h-8 gap-1.5 rounded-full border-border/80 bg-background/85 px-3.5 text-xs font-medium text-foreground shadow-lg backdrop-blur-md hover:bg-background dark:border-white/15 dark:bg-zinc-900/85 dark:hover:bg-zinc-900"
              onClick={handleSearchArea}
            >
              <Search className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Шукати в цій області</span>
            </Button>
          )}
          {activeBounds && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="pointer-events-auto h-8 gap-1.5 rounded-full border-emerald-500/45 bg-emerald-500/15 px-3 text-xs font-medium text-emerald-900 shadow-lg backdrop-blur-md hover:bg-emerald-500/25 dark:border-emerald-400/40 dark:bg-emerald-950/85 dark:text-emerald-100 dark:hover:bg-emerald-900/90"
              onClick={handleClearArea}
            >
              <X className="size-3.5" />
              <span>Скинути область</span>
            </Button>
          )}
        </div>
      )}

      {/* Hovered Street Pill */}
      {hoveredStreet && (
        <div className="pointer-events-none absolute top-3 left-3 z-10 flex max-w-[44%] items-center gap-1.5 rounded-full border border-border/80 bg-background/90 px-2.5 py-1 text-xs font-medium shadow-md backdrop-blur-md dark:border-white/15 dark:bg-zinc-900/90">
          <span
            className={cn(
              "size-2 shrink-0 rounded-full",
              streetTierDotClass(hoveredStreet.tier)
            )}
          />
          <span className="truncate">{hoveredStreet.name}</span>
          <span className="shrink-0 text-[10px] text-muted-foreground">
            {formatStreetTierLabel(hoveredStreet.tier)}
          </span>
        </div>
      )}

      {/* Collapsible Legend Pill (bottom-left) */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-col items-start">
        {legendOpen ? (
          <div className="pointer-events-auto w-48 rounded-xl border border-border/80 bg-background/90 p-2.5 text-[11px] text-foreground shadow-lg backdrop-blur-md animate-in fade-in-0 slide-in-from-bottom-1 duration-150 dark:border-white/15 dark:bg-zinc-900/90">
            <button
              type="button"
              onClick={() => setLegendOpen(false)}
              aria-expanded={true}
              className="mb-2 flex w-full cursor-pointer items-center justify-between text-xs font-semibold text-foreground"
            >
              <span className="inline-flex items-center gap-1.5">
                <Layers className="size-3.5 text-muted-foreground" />
                Легенда
              </span>
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </button>

            <div className="space-y-1.5 text-muted-foreground">
              <div className="flex items-center gap-2">
                <span className="h-[3px] w-4 shrink-0 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                <span>Основні</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-[3px] w-4 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400" />
                <span>Прилеглі</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-0 w-4 shrink-0 border-t-2 border-dashed border-emerald-700 dark:border-emerald-400" />
                <span>Межа зони</span>
              </div>
              {hasExcludedStreets && (
                <div className="flex items-center gap-2">
                  <span className="h-0 w-4 shrink-0 border-t-2 border-dashed border-slate-500 dark:border-slate-400" />
                  <span>Вимкнені</span>
                </div>
              )}
              {selectedStreets.length > 0 && (
                <div className="flex items-center gap-2 font-medium text-blue-600 dark:text-blue-400">
                  <span className="h-[3px] w-4 shrink-0 rounded-full bg-blue-600 dark:bg-blue-400" />
                  <span>Обрано ({selectedStreets.length})</span>
                </div>
              )}
            </div>

            {geoListings.length > 0 && (
              <div className="mt-2 flex items-center justify-between border-t border-border/70 pt-2 text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-emerald-600" />
                  4–5
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-amber-500" />
                  3
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-rose-600" />
                  1–2
                </span>
                <span className="inline-flex items-center gap-0.5 text-rose-500">
                  <Heart className="size-2.5 fill-current" />
                </span>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setLegendOpen(true)}
            aria-expanded={false}
            aria-label="Відкрити легенду карти"
            className="pointer-events-auto inline-flex cursor-pointer items-center gap-2 rounded-full border border-border/80 bg-background/85 px-2.5 py-1 text-[11px] font-medium text-foreground shadow-md backdrop-blur-md transition-colors hover:bg-background dark:border-white/15 dark:bg-zinc-900/85 dark:hover:bg-zinc-900"
          >
            <Layers className="size-3.5 text-muted-foreground" />
            <span>Легенда</span>
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <span className="size-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              <span className="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400" />
            </span>
            {selectedStreets.length > 0 && (
              <span className="rounded-full bg-blue-600/15 px-1.5 py-px text-[10px] leading-tight font-semibold tabular-nums text-blue-600 dark:bg-blue-400/20 dark:text-blue-400">
                {selectedStreets.length}
              </span>
            )}
            <ChevronUp className="size-3 text-muted-foreground" />
          </button>
        )}
      </div>
    </div>
  );
});

export default LvivMap;
