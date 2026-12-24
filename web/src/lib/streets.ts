import rawStreets from "@/data/streets.json";
import type { StreetsData } from "@/types/flat";

export const STREETS_DATA: StreetsData = rawStreets as unknown as StreetsData;

export function shortStreetName(osm: string): string {
  const words = osm.trim().split(/\s+/);
  if (words.length <= 1) return osm.trim();
  if (words[0] === "вулиця" || words[0] === "площа") {
    return words.slice(1).join(" ");
  }
  if (words[words.length - 1] === "вулиця") {
    return words.slice(0, -1).join(" ");
  }
  return osm.trim();
}

export interface StreetEntry {
  name: string;
  shortName: string;
  tier: "listed" | "adjacent";
}

export const ALL_STREETS: StreetEntry[] = [
  ...STREETS_DATA.listed.map((name) => ({
    name,
    shortName: shortStreetName(name),
    tier: "listed" as const,
  })),
  ...STREETS_DATA.adjacent.map((name) => ({
    name,
    shortName: shortStreetName(name),
    tier: "adjacent" as const,
  })),
];

/** Ray-casting point-in-polygon port of src/zone.rs::in_zone */
export function inZone(lat: number, lon: number): boolean {
  const h = STREETS_DATA.hull;
  if (!h.length) return false;
  let inside = false;
  let j = h.length - 1;
  for (let i = 0; i < h.length; i++) {
    const [xi, yi] = h[i];
    const [xj, yj] = h[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
    j = i;
  }
  return inside;
}
