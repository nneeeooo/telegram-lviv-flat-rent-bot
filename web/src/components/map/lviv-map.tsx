"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { setWorkerUrl, type FilterSpecification } from "maplibre-gl";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Map, {
  Layer,
  Marker,
  NavigationControl,
  Source,
  type MapLayerMouseEvent,
  type MapRef,
  type ViewStateChangeEvent,
} from "react-map-gl/maplibre";
import Supercluster from "supercluster";
import { SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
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

function formatMarkerPrice(flat: FlatListing): string {
  if (flat.priceCurrency === "USD") {
    return `$${flat.priceUsd}`;
  }
  if (flat.priceUah >= 1000) {
    const k = flat.priceUah / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}k ₴`;
  }
  return `${flat.priceUah} ₴`;
}

function markerColorClass(score: number): string {
  if (score >= 4) return "bg-emerald-600 text-white";
  if (score === 3) return "bg-amber-500 text-white";
  return "bg-rose-600 text-white";
}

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
  className,
  initialCenter = DEFAULT_CENTER,
  initialZoom = DEFAULT_ZOOM,
}: LvivMapProps) {
  const mapRef = useRef<MapRef | null>(null);
  const [zoom, setZoom] = useState(initialZoom);
  const [bbox, setBbox] = useState<[number, number, number, number]>([
    23.92, 49.78, 24.1, 49.88,
  ]);
  const [hasMoved, setHasMoved] = useState(false);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const sync = () =>
      setIsDark(document.documentElement.classList.contains("dark"));
    queueMicrotask(sync);
    const onTheme = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === "boolean") setIsDark(custom.detail);
      else sync();
    };
    window.addEventListener("flats-theme-change", onTheme);
    return () => window.removeEventListener("flats-theme-change", onTheme);
  }, []);
  const [hoveredStreet, setHoveredStreet] = useState<{
    name: string;
    shortName: string;
    tier: string;
  } | null>(null);

  const hullGeoJson = useMemo(() => {
    const hull = STREETS_DATA.hull;
    const ring =
      hull.length > 0 &&
      (hull[0][0] !== hull[hull.length - 1][0] ||
        hull[0][1] !== hull[hull.length - 1][1])
        ? [...hull, hull[0]]
        : hull;

    return {
      type: "FeatureCollection" as const,
      features:
        ring.length >= 4
          ? [
              {
                type: "Feature" as const,
                properties: { district: STREETS_DATA.district },
                geometry: {
                  type: "Polygon" as const,
                  coordinates: [ring],
                },
              },
            ]
          : [],
    };
  }, []);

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
      radius: 45,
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
    () => clusterIndex.getClusters(bbox, Math.floor(zoom)),
    [clusterIndex, bbox, zoom]
  );

  const syncViewportBounds = useCallback(() => {
    const map = mapRef.current?.getMap();
    if (!map) return;
    const bounds = map.getBounds();
    setBbox([
      bounds.getWest(),
      bounds.getSouth(),
      bounds.getEast(),
      bounds.getNorth(),
    ]);
    setZoom(map.getZoom());
  }, []);

  const handleMoveEnd = useCallback(
    (evt: ViewStateChangeEvent) => {
      syncViewportBounds();
      setZoom(evt.viewState.zoom);
      setHasMoved(true);
    },
    [syncViewportBounds]
  );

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

  const handleMapMouseMove = useCallback((evt: MapLayerMouseEvent) => {
    const feat = evt.features?.[0];
    const props = feat?.properties as
      | { name?: string; shortName?: string; tier?: string }
      | undefined;
    const nextShort = props?.shortName && props?.name ? props.shortName : null;
    setHoveredStreet((prev) => {
      if (!nextShort || !props?.name) return prev === null ? prev : null;
      if (prev?.shortName === nextShort) return prev;
      return {
        name: props.name,
        shortName: nextShort,
        tier: props.tier ?? "listed",
      };
    });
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

  const selectedStreetFilter = useMemo(
    () =>
      selectedStreets.length > 0
        ? (["in", ["get", "shortName"], ["literal", selectedStreets]] as const)
        : (["==", ["get", "shortName"], "__none__"] as const),
    [selectedStreets]
  );

  const streetsGeoWithTiers = useMemo(() => {
    const base = streetsGeo as GeoJSON.FeatureCollection;
    if (!streetTiers || Object.keys(streetTiers).length === 0) return base;
    return {
      ...base,
      features: base.features.map((feat) => {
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

  const activeHoverStreet = hoveredStreet?.shortName ?? highlightedStreet;
  const hoveredStreetFilter = useMemo(
    () =>
      activeHoverStreet
        ? (["==", ["get", "shortName"], activeHoverStreet] as const)
        : (["==", ["get", "shortName"], "__none__"] as const),
    [activeHoverStreet]
  );

  return (
    <div className={cn("relative h-full w-full overflow-hidden", className)}>
      <Map
        ref={mapRef}
        initialViewState={{
          longitude: initialCenter[0],
          latitude: initialCenter[1],
          zoom: initialZoom,
        }}
        mapStyle={isDark ? MAP_STYLE_DARK : MAP_STYLE_LIGHT}
        interactiveLayerIds={[
          "lviv-streets-hit",
          "lviv-streets-excluded",
          "lviv-streets-listed",
          "lviv-streets-adjacent",
          "lviv-streets-hover",
          "lviv-streets-selected",
        ]}
        cursor={hoveredStreet && onToggleStreet ? "pointer" : "grab"}
        onMouseMove={handleMapMouseMove}
        onMouseLeave={() => setHoveredStreet(null)}
        onClick={handleMapClick}
        onLoad={syncViewportBounds}
        onMoveEnd={handleMoveEnd}
        style={{ width: "100%", height: "100%" }}
      >
        <NavigationControl position="top-right" />

        {/* District Hull Polygon */}
        <Source id="lviv-zone-hull" type="geojson" data={hullGeoJson}>
          <Layer
            id="lviv-zone-fill"
            type="fill"
            paint={{
              "fill-color": "#10b981",
              "fill-opacity": 0.05,
            }}
          />
          <Layer
            id="lviv-zone-line"
            type="line"
            paint={{
              "line-color": "#059669",
              "line-width": 1.5,
              "line-opacity": 0.55,
              "line-dasharray": [3, 2],
            }}
          />
        </Source>

        {/* Exact OSM Streets (excluded, listed, adjacent, selected) */}
        <Source
          id="lviv-streets"
          type="geojson"
          data={streetsGeoWithTiers}
        >
          <Layer
            id="lviv-streets-hit"
            type="line"
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": "#000000",
              "line-width": 22,
              "line-opacity": 0.01,
            }}
          />
          <Layer
            id="lviv-streets-excluded"
            type="line"
            filter={["==", ["get", "tier"], "excluded"]}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": "#94a3b8",
              "line-width": 1.5,
              "line-opacity": 0.4,
              "line-dasharray": [2, 2],
            }}
          />
          <Layer
            id="lviv-streets-adjacent"
            type="line"
            filter={["==", ["get", "tier"], "adjacent"]}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": "#d97706",
              "line-width": 2.5,
              "line-opacity": 0.55,
            }}
          />
          <Layer
            id="lviv-streets-listed"
            type="line"
            filter={["==", ["get", "tier"], "listed"]}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": "#059669",
              "line-width": 3.5,
              "line-opacity": 0.85,
            }}
          />
          <Layer
            id="lviv-streets-hover-halo"
            type="line"
            filter={hoveredStreetFilter as unknown as FilterSpecification}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": "#0ea5e9",
              "line-width": 11,
              "line-opacity": 0.3,
            }}
          />
          <Layer
            id="lviv-streets-hover"
            type="line"
            filter={hoveredStreetFilter as unknown as FilterSpecification}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": "#0284c7",
              "line-width": 5,
              "line-opacity": 0.95,
            }}
          />
          <Layer
            id="lviv-streets-selected-halo"
            type="line"
            filter={selectedStreetFilter as unknown as FilterSpecification}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": "#2563eb",
              "line-width": 10,
              "line-opacity": 0.25,
            }}
          />
          <Layer
            id="lviv-streets-selected"
            type="line"
            filter={selectedStreetFilter as unknown as FilterSpecification}
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={{
              "line-color": "#2563eb",
              "line-width": 5,
              "line-opacity": 1,
            }}
          />
        </Source>

        {/* Clusters & Markers */}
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
              <Marker
                key={`cluster-${props.cluster_id}`}
                longitude={lon}
                latitude={lat}
                anchor="center"
              >
                <button
                  type="button"
                  onClick={() => {
                    const expansionZoom = Math.min(
                      clusterIndex.getClusterExpansionZoom(props.cluster_id),
                      17
                    );
                    mapRef.current?.flyTo({
                      center: [lon, lat],
                      zoom: expansionZoom,
                      duration: 350,
                    });
                  }}
                  className="flex size-9 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-slate-900 text-xs font-semibold text-white shadow-md transition-transform hover:scale-110"
                >
                  {props.point_count}
                </button>
              </Marker>
            );
          }

          const flat = props.flat;
          const isHighlighted =
            flat.id === hoveredId || flat.id === selectedId;

          return (
            <Marker
              key={flat.id}
              longitude={lon}
              latitude={lat}
              anchor="center"
              style={{ zIndex: isHighlighted ? 20 : 1 }}
            >
              <button
                type="button"
                onClick={() => onSelectFlat?.(flat)}
                onMouseEnter={() => onHoverFlat?.(flat.id)}
                onMouseLeave={() => onHoverFlat?.(null)}
                className={cn(
                  "cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shadow-md transition-all",
                  markerColorClass(flat.score),
                  isHighlighted &&
                    "scale-115 ring-2 ring-white ring-offset-2 ring-offset-slate-900"
                )}
              >
                {formatMarkerPrice(flat)}
              </button>
            </Marker>
          );
        })}
      </Map>

      {/* Floating Search / Clear Area Controls */}
      {(hasMoved || activeBounds) && (
        <div className="pointer-events-none absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2">
          {hasMoved && onBoundsChange && (
            <Button
              type="button"
              size="sm"
              className="pointer-events-auto gap-1.5 shadow-lg"
              onClick={handleSearchArea}
            >
              <SearchIcon className="size-3.5" />
              <span>Search this area</span>
            </Button>
          )}
          {activeBounds && onBoundsChange && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="pointer-events-auto gap-1 shadow-lg"
              onClick={handleClearArea}
            >
              <XIcon className="size-3.5" />
              <span>Clear area</span>
            </Button>
          )}
        </div>
      )}

      {/* Hovered Street Pill */}
      {hoveredStreet && (
        <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-md border bg-background/95 px-2.5 py-1 text-xs font-medium shadow-md backdrop-blur">
          <span>{hoveredStreet.name}</span>
          <span className="ml-1.5 text-[10px] text-muted-foreground">
            {hoveredStreet.tier === "listed"
              ? "список"
              : hoveredStreet.tier === "excluded"
                ? "вимкнено"
                : "прилегла"}
          </span>
        </div>
      )}

      {/* Compact Legend Pill */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-3 rounded-md border bg-background/90 px-2.5 py-1 text-[11px] text-muted-foreground shadow-sm backdrop-blur">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1 w-3.5 rounded-full bg-emerald-600" />
          Список
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1 w-3.5 rounded-full bg-amber-600" />
          Прилеглі
        </span>
        {selectedStreets.length > 0 && (
          <span className="inline-flex items-center gap-1.5 font-medium text-blue-600">
            <span className="h-1 w-3.5 rounded-full bg-blue-600" />
            Обрано ({selectedStreets.length})
          </span>
        )}
      </div>
    </div>
  );
});

export default LvivMap;
