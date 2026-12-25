export type FlatSource = "olx" | "lun" | "domria" | "viktor";
export type Remont = "novobudova" | "norm" | "babkin" | "vsratyi" | "unknown";
export type Heating = "individual" | "central" | "unknown";
export type Seller = "owner" | "agency" | "unknown";
export type FlatStatus = "new" | "viewed" | "saved" | "contacted" | "hidden";
export type RecheckStatus = "idle" | "pending" | "processing" | "done" | "failed";
export type BedStatus = "yes" | "no" | "unknown";
export type BathtubStatus = "bathtub" | "shower" | "unknown";
export type WashingMachineStatus = "front_load" | "top_load" | "none" | "unknown";

export interface FlatListing {
  id: string;
  externalId: string;
  source: FlatSource;
  sourceLabel: string;
  url: string;
  title: string;
  priceAmount: number;
  priceCurrency: "UAH" | "USD" | "EUR";
  priceUah: number;
  priceUsd: number;
  previousPriceUah?: number | null;
  street: string | null;
  house: string | null;
  district: string;
  inZone: boolean;
  lat: number | null;
  lon: number | null;
  rooms: number | null;
  studio: boolean;
  floor: number | null;
  floorsTotal: number | null;
  area: number | null;
  heating: Heating;
  seller: Seller;
  phone: string | null;
  publishedAt: string;
  createdAt: string;
  /** 1..5 integer matching src/listing.rs */
  score: number;
  internetPhoto: boolean;
  newAccount: boolean;
  remont: Remont;
  doubleBed: BedStatus;
  bathtub: BathtubStatus;
  washingMachine: WashingMachineStatus;
  roomsShown: number;
  hasKitchen: boolean;
  hasBathroom: boolean;
  hasBalcony: boolean;
  geminiNotes: string[];
  missingFields: string[];
  rawText: string;
  photos: string[];
  status: FlatStatus;
  userNote: string;
  recheckRequested: boolean;
  recheckStatus?: RecheckStatus;
  recheckRequestedAt?: string | null;
}

export const LVIV_DISTRICTS = [
  "Франківський",
  "Галицький",
  "Личаківський",
  "Залізничний",
  "Шевченківський",
  "Сихівський",
] as const;

export interface FlatFilters {
  q?: string;
  districts?: string[];
  streets?: string[];
  minPrice?: number;
  maxPrice?: number;
  currency?: "UAH" | "USD";
  rooms?: number[];
  sources?: FlatSource[];
  remonts?: Remont[];
  minScore?: number;
  heating?: Heating | "any";
  seller?: Seller | "any";
  onlyDoubleBed?: boolean;
  onlyBathtub?: boolean;
  onlyInZone?: boolean;
  hideScam?: boolean;
  hideHidden?: boolean;
  status?: FlatStatus | "all";
  sort?: "newest" | "score" | "price_asc" | "price_desc";
  /** [west, south, east, north] */
  bounds?: [number, number, number, number] | null;
}

export interface StreetsData {
  source: string;
  district: string;
  listed: string[];
  adjacent: string[];
  /** [lon, lat] polygon points */
  hull: [number, number][];
}

export type StreetTier = "listed" | "adjacent" | "excluded";

export interface StreetStat {
  name: string;
  shortName: string;
  tier: StreetTier;
  isCustom?: boolean;
  count: number;
  medianPriceUah: number | null;
  avgScore: number | null;
}

export interface AiQueueJob {
  id: number;
  listingId: string;
  status: Exclude<RecheckStatus, "idle">;
  requestedAt: string;
  processedAt: string | null;
  listing: FlatListing;
}

export interface AiQueueStats {
  pending: number;
  processing: number;
  done: number;
  failed: number;
  checkedListings: number;
  uncheckedListings: number;
  totalListings: number;
}

export interface AiWorkerStatus {
  configured: boolean;
  running: boolean;
  currentListingId: string | null;
  conversationId: string | null;
  chatCreatedAt: string | null;
  callsInChat: number;
  rateRemaining: number;
  rateLimit: number;
  lastError: string | null;
  lastRunAt: string | null;
}

export interface AiQueueResponse {
  active: AiQueueJob[];
  history: AiQueueJob[];
  unchecked: FlatListing[];
  stats: AiQueueStats;
  worker?: AiWorkerStatus;
}
