import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  listingPhotos,
  listingPriceHistory,
  listings,
  recheckQueue,
  streetOverrides,
  userFlatStates,
} from "@/db/schema";
import { isGeminiChecked } from "@/components/flats/flat-utils";
import { MOCK_LISTINGS } from "@/lib/mock-data";
import { ALL_STREETS, STREETS_DATA, shortStreetName } from "@/lib/streets";
import type {
  AiQueueJob,
  AiQueueResponse,
  BathtubStatus,
  BedStatus,
  FlatFilters,
  FlatListing,
  FlatSource,
  FlatStatus,
  Heating,
  RecheckStatus,
  Remont,
  Seller,
  StreetStat,
  StreetTier,
  WashingMachineStatus,
} from "@/types/flat";

interface MemoryRecheckJob {
  id: number;
  listingId: string;
  status: Exclude<RecheckStatus, "idle">;
  requestedAt: string;
  processedAt: string | null;
}

interface StreetOverrideEntry {
  shortName: string;
  fullName: string;
  tier: StreetTier;
  isCustom: boolean;
}

interface MemoryStore {
  listings: FlatListing[];
  streetOverrides: Map<string, StreetOverrideEntry>;
  recheckJobs: MemoryRecheckJob[];
  nextRecheckId: number;
}

const DB_CACHE_TTL_MS = 10_000;

const globalForStore = globalThis as unknown as {
  __flatMemoryStore?: MemoryStore;
  __flatDbCache?: { items: FlatListing[]; expiresAt: number };
  __flatDbCacheGen?: number;
  __streetOverridesReady?: boolean;
  __priceHistoryReady?: boolean;
};

export function invalidateDbCache() {
  globalForStore.__flatDbCache = undefined;
  globalForStore.__flatDbCacheGen = (globalForStore.__flatDbCacheGen ?? 0) + 1;
}

function getPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== "object") return undefined;
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof e.code === "string") return e.code;
  if (e.cause && typeof e.cause.code === "string") return e.cause.code;
  return undefined;
}

function normalizeRecheckStatus(status: string | undefined): RecheckStatus {
  if (
    status === "pending" ||
    status === "processing" ||
    status === "done" ||
    status === "failed"
  ) {
    return status;
  }
  return "idle";
}

function getMemoryStore(): MemoryStore {
  if (!globalForStore.__flatMemoryStore) {
    globalForStore.__flatMemoryStore = {
      listings: MOCK_LISTINGS.map((item) => ({
        ...item,
        geminiNotes: [...item.geminiNotes],
        missingFields: [...item.missingFields],
        photos: [...item.photos],
      })),
      streetOverrides: new Map(),
      recheckJobs: [],
      nextRecheckId: 1,
    };
  }
  if (!globalForStore.__flatMemoryStore.streetOverrides) {
    globalForStore.__flatMemoryStore.streetOverrides = new Map();
  }
  if (!globalForStore.__flatMemoryStore.recheckJobs) {
    globalForStore.__flatMemoryStore.recheckJobs = [];
    globalForStore.__flatMemoryStore.nextRecheckId = 1;
  }
  return globalForStore.__flatMemoryStore;
}

async function ensurePriceHistoryTable(db: Database): Promise<boolean> {
  if (globalForStore.__priceHistoryReady) return true;
  try {
    await db.execute(sql`SELECT 1 FROM listing_price_history LIMIT 0`);
    globalForStore.__priceHistoryReady = true;
    return true;
  } catch (probeErr) {
    const code = getPgErrorCode(probeErr);
    if (code === "42501") {
      return false;
    }
    if (code && code !== "42P01") {
      throw probeErr;
    }
  }

  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS listing_price_history (
        id SERIAL PRIMARY KEY,
        listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
        price_uah INTEGER NOT NULL,
        price_usd INTEGER NOT NULL,
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    globalForStore.__priceHistoryReady = true;
    return true;
  } catch (ddlErr) {
    if (getPgErrorCode(ddlErr) === "42501") {
      try {
        await db.execute(sql`SELECT 1 FROM listing_price_history LIMIT 0`);
        globalForStore.__priceHistoryReady = true;
        return true;
      } catch {
        return false;
      }
    }
    throw ddlErr;
  }
}

async function loadAllFromDb(db: Database): Promise<FlatListing[]> {
  const cached = globalForStore.__flatDbCache;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items;
  }

  const cacheGen = globalForStore.__flatDbCacheGen ?? 0;
  const hasPriceHistory = await ensurePriceHistoryTable(db);

  const [rows, stateRows, photoRows, recheckRows, priceHistoryRows] =
    await Promise.all([
      db.select().from(listings),
      db.select().from(userFlatStates),
      db.select().from(listingPhotos).orderBy(asc(listingPhotos.sortOrder)),
      db
        .select()
        .from(recheckQueue)
        .where(inArray(recheckQueue.status, ["pending", "processing"]))
        .orderBy(desc(recheckQueue.requestedAt), desc(recheckQueue.id)),
      hasPriceHistory
        ? db
            .select()
            .from(listingPriceHistory)
            .orderBy(
              desc(listingPriceHistory.recordedAt),
              desc(listingPriceHistory.id)
            )
        : Promise.resolve([]),
    ]);

  const stateById = new Map(stateRows.map((s) => [s.listingId, s]));
  const photosById = new Map<string, string[]>();
  for (const p of photoRows) {
    const arr = photosById.get(p.listingId);
    if (arr) arr.push(p.url);
    else photosById.set(p.listingId, [p.url]);
  }
  const recheckById = new Map<string, { status: RecheckStatus; requestedAt: string }>();
  for (const r of recheckRows) {
    const st = normalizeRecheckStatus(r.status);
    const existing = recheckById.get(r.listingId);
    if (!existing || (existing.status !== "processing" && st === "processing")) {
      recheckById.set(r.listingId, {
        status: st,
        requestedAt: r.requestedAt.toISOString(),
      });
    }
  }
  const prevPriceById = new Map<string, number>();
  for (const h of priceHistoryRows) {
    if (!prevPriceById.has(h.listingId)) {
      prevPriceById.set(h.listingId, h.priceUah);
    }
  }

  const result = rows.map((row) => {
    const st = stateById.get(row.id);
    const prevPrice = prevPriceById.get(row.id);
    return {
      id: row.id,
      externalId: row.externalId,
      source: row.source as FlatSource,
      sourceLabel: row.sourceLabel,
      url: row.url,
      title: row.title,
      priceAmount: row.priceAmount,
      priceCurrency: row.priceCurrency as "UAH" | "USD" | "EUR",
      priceUah: row.priceUah,
      priceUsd: row.priceUsd,
      previousPriceUah:
        prevPrice !== undefined && prevPrice !== row.priceUah ? prevPrice : null,
      street: row.street,
      house: row.house,
      district: row.district,
      inZone: row.inZone,
      lat: row.lat,
      lon: row.lon,
      rooms: row.rooms,
      studio: row.studio,
      floor: row.floor,
      floorsTotal: row.floorsTotal,
      area: row.area,
      heating: row.heating as Heating,
      seller: row.seller as Seller,
      phone: row.phone,
      publishedAt: row.publishedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      score: row.score,
      internetPhoto: row.internetPhoto,
      newAccount: row.newAccount,
      remont: row.remont as Remont,
      doubleBed: row.doubleBed as BedStatus,
      bathtub: row.bathtub as BathtubStatus,
      washingMachine: row.washingMachine as WashingMachineStatus,
      roomsShown: row.roomsShown,
      hasKitchen: row.hasKitchen,
      hasBathroom: row.hasBathroom,
      hasBalcony: row.hasBalcony,
      geminiNotes: row.geminiNotes ?? [],
      missingFields: row.missingFields ?? [],
      rawText: row.rawText,
      photos: photosById.get(row.id) ?? [],
      status: (st?.status ?? "new") as FlatStatus,
      userNote: st?.userNote ?? "",
      recheckRequested: recheckById.has(row.id),
      recheckStatus: recheckById.get(row.id)?.status ?? "idle",
      recheckRequestedAt: recheckById.get(row.id)?.requestedAt ?? null,
    };
  });

  if ((globalForStore.__flatDbCacheGen ?? 0) === cacheGen) {
    globalForStore.__flatDbCache = {
      items: result,
      expiresAt: Date.now() + DB_CACHE_TTL_MS,
    };
  }
  return result;
}

function matchesRooms(flat: FlatListing, rooms: number[]): boolean {
  return rooms.some((r) => {
    if (r === 0) return flat.studio || flat.rooms === 0;
    if (r >= 3) return flat.rooms !== null && flat.rooms >= 3;
    return flat.rooms === r;
  });
}

function applyFiltersAndSort(items: FlatListing[], filters: FlatFilters): FlatListing[] {
  const query = filters.q?.trim().toLowerCase() ?? "";
  const districtSet =
    filters.districts && filters.districts.length > 0
      ? new Set(filters.districts.map((d) => d.toLowerCase()))
      : null;
  const streetSet =
    filters.streets && filters.streets.length > 0
      ? new Set(filters.streets.map((s) => shortStreetName(s).toLowerCase()))
      : null;
  const currency = filters.currency ?? "UAH";

  const filtered = items.filter((flat) => {
    if (filters.hideHidden && flat.status === "hidden") return false;
    if (filters.hideScam && (flat.internetPhoto || flat.newAccount)) return false;

    if (filters.status && filters.status !== "all" && flat.status !== filters.status) {
      return false;
    }

    if (query) {
      const hay = [
        flat.title,
        flat.street ?? "",
        flat.house ?? "",
        flat.rawText,
        flat.userNote,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }

    if (districtSet) {
      if (!districtSet.has(flat.district.toLowerCase())) return false;
    }

    if (streetSet) {
      if (!flat.street) return false;
      const flatShort = shortStreetName(flat.street).toLowerCase();
      if (!streetSet.has(flatShort)) return false;
    }

    const price = currency === "USD" ? flat.priceUsd : flat.priceUah;
    if (filters.minPrice !== undefined && price < filters.minPrice) return false;
    if (filters.maxPrice !== undefined && price > filters.maxPrice) return false;

    if (filters.rooms && filters.rooms.length > 0 && !matchesRooms(flat, filters.rooms)) {
      return false;
    }

    if (filters.sources && filters.sources.length > 0 && !filters.sources.includes(flat.source)) {
      return false;
    }

    if (filters.remonts && filters.remonts.length > 0 && !filters.remonts.includes(flat.remont)) {
      return false;
    }

    if (filters.minScore !== undefined && flat.score < filters.minScore) {
      return false;
    }

    if (filters.heating && filters.heating !== "any" && flat.heating !== filters.heating) {
      return false;
    }

    if (filters.seller && filters.seller !== "any" && flat.seller !== filters.seller) {
      return false;
    }

    if (filters.onlyDoubleBed && flat.doubleBed !== "yes") return false;
    if (filters.onlyBathtub && flat.bathtub !== "bathtub") return false;
    if (filters.onlyInZone && !flat.inZone) return false;

    if (filters.bounds) {
      const [west, south, east, north] = filters.bounds;
      if (flat.lat === null || flat.lon === null) return false;
      if (flat.lon < west || flat.lon > east || flat.lat < south || flat.lat > north) {
        return false;
      }
    }

    return true;
  });

  const sort = filters.sort ?? "newest";
  filtered.sort((a, b) => {
    switch (sort) {
      case "score":
        if (b.score !== a.score) return b.score - a.score;
        return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
      case "price_asc":
        return a.priceUah - b.priceUah;
      case "price_desc":
        return b.priceUah - a.priceUah;
      case "newest":
      default:
        return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    }
  });

  return filtered;
}

export async function queryFlats(filters: FlatFilters = {}): Promise<FlatListing[]> {
  const db = getDb();
  const all = db ? await loadAllFromDb(db) : getMemoryStore().listings;
  return applyFiltersAndSort(all, filters);
}

export async function getFlatById(id: string): Promise<FlatListing | null> {
  const normalizedId = id.trim();
  if (!normalizedId) return null;

  const db = getDb();
  if (!db) {
    return getMemoryStore().listings.find((item) => item.id === normalizedId) ?? null;
  }

  const [row] = await db
    .select()
    .from(listings)
    .where(eq(listings.id, normalizedId))
    .limit(1);
  if (!row) return null;

  const hasPriceHistory = await ensurePriceHistoryTable(db);

  const [stRows, photoRows, recheckRows, priceHistoryRows] = await Promise.all([
    db
      .select()
      .from(userFlatStates)
      .where(eq(userFlatStates.listingId, normalizedId))
      .limit(1),
    db
      .select()
      .from(listingPhotos)
      .where(eq(listingPhotos.listingId, normalizedId))
      .orderBy(asc(listingPhotos.sortOrder)),
    db
      .select()
      .from(recheckQueue)
      .where(eq(recheckQueue.listingId, normalizedId))
      .orderBy(desc(recheckQueue.requestedAt), desc(recheckQueue.id))
      .limit(10),
    hasPriceHistory
      ? db
          .select({ priceUah: listingPriceHistory.priceUah })
          .from(listingPriceHistory)
          .where(eq(listingPriceHistory.listingId, normalizedId))
          .orderBy(
            desc(listingPriceHistory.recordedAt),
            desc(listingPriceHistory.id)
          )
          .limit(1)
      : Promise.resolve([]),
  ]);

  const st = stRows[0];
  const latestRecheck =
    recheckRows.find((r) => r.status === "processing") ??
    recheckRows.find((r) => r.status === "pending") ??
    recheckRows[0];
  const prevPrice = priceHistoryRows[0]?.priceUah;

  return {
    id: row.id,
    externalId: row.externalId,
    source: row.source as FlatSource,
    sourceLabel: row.sourceLabel,
    url: row.url,
    title: row.title,
    priceAmount: row.priceAmount,
    priceCurrency: row.priceCurrency as "UAH" | "USD" | "EUR",
    priceUah: row.priceUah,
    priceUsd: row.priceUsd,
    previousPriceUah:
      prevPrice !== undefined && prevPrice !== row.priceUah ? prevPrice : null,
    street: row.street,
    house: row.house,
    district: row.district,
    inZone: row.inZone,
    lat: row.lat,
    lon: row.lon,
    rooms: row.rooms,
    studio: row.studio,
    floor: row.floor,
    floorsTotal: row.floorsTotal,
    area: row.area,
    heating: row.heating as Heating,
    seller: row.seller as Seller,
    phone: row.phone,
    publishedAt: row.publishedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    score: row.score,
    internetPhoto: row.internetPhoto,
    newAccount: row.newAccount,
    remont: row.remont as Remont,
    doubleBed: row.doubleBed as BedStatus,
    bathtub: row.bathtub as BathtubStatus,
    washingMachine: row.washingMachine as WashingMachineStatus,
    roomsShown: row.roomsShown,
    hasKitchen: row.hasKitchen,
    hasBathroom: row.hasBathroom,
    hasBalcony: row.hasBalcony,
    geminiNotes: row.geminiNotes ?? [],
    missingFields: row.missingFields ?? [],
    rawText: row.rawText,
    photos: photoRows.map((p) => p.url),
    status: (st?.status ?? "new") as FlatStatus,
    userNote: st?.userNote ?? "",
    recheckRequested:
      latestRecheck?.status === "pending" || latestRecheck?.status === "processing",
    recheckStatus: normalizeRecheckStatus(latestRecheck?.status),
    recheckRequestedAt: latestRecheck?.requestedAt.toISOString() ?? null,
  };
}

export async function updateFlatState(
  id: string,
  patch: { status?: FlatStatus; userNote?: string }
): Promise<FlatListing | null> {
  const normalizedId = id.trim();
  if (!normalizedId) return null;

  const db = getDb();
  if (!db) {
    const store = getMemoryStore();
    const target = store.listings.find((item) => item.id === normalizedId);
    if (!target) return null;
    if (patch.status !== undefined) target.status = patch.status;
    if (patch.userNote !== undefined) target.userNote = patch.userNote;
    return target;
  }

  const [exists] = await db
    .select({ id: listings.id })
    .from(listings)
    .where(eq(listings.id, normalizedId))
    .limit(1);
  if (!exists) return null;

  if (patch.status === undefined && patch.userNote === undefined) {
    return getFlatById(normalizedId);
  }

  const now = new Date();
  const conflictSet: Partial<typeof userFlatStates.$inferInsert> = {
    updatedAt: now,
  };
  if (patch.status !== undefined) conflictSet.status = patch.status;
  if (patch.userNote !== undefined) conflictSet.userNote = patch.userNote;

  try {
    await db
      .insert(userFlatStates)
      .values({
        listingId: normalizedId,
        status: patch.status ?? "new",
        userNote: patch.userNote ?? "",
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userFlatStates.listingId,
        set: conflictSet,
      });
  } catch (err) {
    if (getPgErrorCode(err) === "23503") {
      return null;
    }
    throw err;
  }

  invalidateDbCache();
  return getFlatById(normalizedId);
}

export async function requestRecheck(id: string): Promise<boolean> {
  const normalizedId = id.trim();
  if (!normalizedId) return false;

  const db = getDb();
  if (!db) {
    const store = getMemoryStore();
    const target = store.listings.find((item) => item.id === normalizedId);
    if (!target) return false;
    const existingActive = store.recheckJobs.find(
      (j) =>
        j.listingId === normalizedId &&
        (j.status === "pending" || j.status === "processing")
    );
    if (!existingActive) {
      const now = new Date().toISOString();
      store.recheckJobs.push({
        id: store.nextRecheckId++,
        listingId: normalizedId,
        status: "pending",
        requestedAt: now,
        processedAt: null,
      });
      target.recheckRequested = true;
      target.recheckStatus = "pending";
      target.recheckRequestedAt = now;
    }
    return true;
  }

  const [row] = await db
    .select({ id: listings.id })
    .from(listings)
    .where(eq(listings.id, normalizedId))
    .limit(1);
  if (!row) return false;

  const existingActive = await db
    .select({ id: recheckQueue.id })
    .from(recheckQueue)
    .where(
      and(
        eq(recheckQueue.listingId, normalizedId),
        inArray(recheckQueue.status, ["pending", "processing"])
      )
    )
    .limit(1);

  if (existingActive.length === 0) {
    await db.insert(recheckQueue).values({
      listingId: normalizedId,
      status: "pending",
      requestedAt: new Date(),
    });
    invalidateDbCache();
  }
  return true;
}

export async function enqueueBatchRecheck(ids: string[]): Promise<number> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean))
  ).slice(0, 20);
  if (uniqueIds.length === 0) return 0;

  const db = getDb();
  if (!db) {
    const store = getMemoryStore();
    let queued = 0;
    for (const id of uniqueIds) {
      const target = store.listings.find((item) => item.id === id);
      if (!target) continue;
      const alreadyActive = store.recheckJobs.some(
        (j) =>
          j.listingId === id &&
          (j.status === "pending" || j.status === "processing")
      );
      if (alreadyActive) continue;
      const now = new Date().toISOString();
      store.recheckJobs.push({
        id: store.nextRecheckId++,
        listingId: id,
        status: "pending",
        requestedAt: now,
        processedAt: null,
      });
      target.recheckRequested = true;
      target.recheckStatus = "pending";
      target.recheckRequestedAt = now;
      queued += 1;
    }
    return queued;
  }

  const [existingListings, activeRows] = await Promise.all([
    db
      .select({ id: listings.id })
      .from(listings)
      .where(inArray(listings.id, uniqueIds)),
    db
      .select({ listingId: recheckQueue.listingId })
      .from(recheckQueue)
      .where(
        and(
          inArray(recheckQueue.listingId, uniqueIds),
          inArray(recheckQueue.status, ["pending", "processing"])
        )
      ),
  ]);

  const validSet = new Set(existingListings.map((r) => r.id));
  const activeSet = new Set(activeRows.map((r) => r.listingId));
  const toInsert = uniqueIds.filter((id) => validSet.has(id) && !activeSet.has(id));

  if (toInsert.length === 0) return 0;

  const now = new Date();
  await db.insert(recheckQueue).values(
    toInsert.map((listingId) => ({
      listingId,
      status: "pending",
      requestedAt: now,
    }))
  );
  invalidateDbCache();
  return toInsert.length;
}

export async function cancelRecheck(listingId: string): Promise<boolean> {
  const normalizedId = listingId.trim();
  if (!normalizedId) return false;

  const db = getDb();
  if (!db) {
    const store = getMemoryStore();
    const before = store.recheckJobs.length;
    store.recheckJobs = store.recheckJobs.filter(
      (j) => !(j.listingId === normalizedId && j.status === "pending")
    );
    const target = store.listings.find((item) => item.id === normalizedId);
    if (target && target.recheckStatus === "pending") {
      target.recheckRequested = false;
      target.recheckStatus = "idle";
      target.recheckRequestedAt = null;
    }
    return store.recheckJobs.length < before;
  }

  const deleted = await db
    .delete(recheckQueue)
    .where(
      and(
        eq(recheckQueue.listingId, normalizedId),
        eq(recheckQueue.status, "pending")
      )
    )
    .returning({ id: recheckQueue.id });

  if (deleted.length > 0) {
    invalidateDbCache();
    return true;
  }
  return false;
}

function normalizeQueueStatus(
  status: string
): Exclude<RecheckStatus, "idle"> {
  if (
    status === "pending" ||
    status === "processing" ||
    status === "done" ||
    status === "failed"
  ) {
    return status;
  }
  return "pending";
}

export async function getAiQueuePendingCount(): Promise<number> {
  const db = getDb();
  if (!db) {
    return getMemoryStore().recheckJobs.filter(
      (j) => j.status === "pending" || j.status === "processing"
    ).length;
  }

  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(recheckQueue)
    .where(inArray(recheckQueue.status, ["pending", "processing"]));

  return row?.count ?? 0;
}

export async function getAiQueue(): Promise<AiQueueResponse> {
  const db = getDb();
  const allListings = db ? await loadAllFromDb(db) : getMemoryStore().listings;
  const listingById = new Map(allListings.map((item) => [item.id, item]));

  const rawJobs: MemoryRecheckJob[] = db
    ? (
        await db
          .select()
          .from(recheckQueue)
          .orderBy(desc(recheckQueue.requestedAt))
          .limit(200)
      ).map((r) => ({
        id: r.id,
        listingId: r.listingId,
        status: normalizeQueueStatus(r.status),
        requestedAt: r.requestedAt.toISOString(),
        processedAt: r.processedAt ? r.processedAt.toISOString() : null,
      }))
    : [...getMemoryStore().recheckJobs];

  const active: AiQueueJob[] = [];
  const history: AiQueueJob[] = [];
  let pendingCount = 0;
  let processingCount = 0;
  let doneCount = 0;
  let failedCount = 0;

  for (const job of rawJobs) {
    const listing = listingById.get(job.listingId);
    if (!listing) continue;
    const entry: AiQueueJob = {
      id: job.id,
      listingId: job.listingId,
      status: job.status,
      requestedAt: job.requestedAt,
      processedAt: job.processedAt,
      listing,
    };
    if (job.status === "pending" || job.status === "processing") {
      if (job.status === "pending") pendingCount += 1;
      else processingCount += 1;
      active.push(entry);
    } else {
      if (job.status === "done") doneCount += 1;
      else failedCount += 1;
      history.push(entry);
    }
  }

  active.sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === "processing" ? -1 : 1;
    }
    return Date.parse(a.requestedAt) - Date.parse(b.requestedAt);
  });

  history.sort((a, b) => {
    const ta = Date.parse(a.processedAt ?? a.requestedAt);
    const tb = Date.parse(b.processedAt ?? b.requestedAt);
    return tb - ta;
  });

  const activeListingIds = new Set(active.map((j) => j.listingId));
  const visibleListings = allListings.filter((item) => item.status !== "hidden");
  let checkedListings = 0;
  const uncheckedCandidates: FlatListing[] = [];

  for (const flat of visibleListings) {
    if (isGeminiChecked(flat)) {
      checkedListings += 1;
    } else if (!activeListingIds.has(flat.id)) {
      uncheckedCandidates.push(flat);
    }
  }

  uncheckedCandidates.sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
  );

  return {
    active,
    history: history.slice(0, 30),
    unchecked: uncheckedCandidates.slice(0, 60),
    stats: {
      pending: pendingCount,
      processing: processingCount,
      done: doneCount,
      failed: failedCount,
      checkedListings,
      uncheckedListings: visibleListings.length - checkedListings,
      totalListings: visibleListings.length,
    },
  };
}

export async function getQueue(): Promise<{ items: FlatListing[]; unreadCount: number }> {
  const items = await queryFlats({ status: "new", sort: "newest" });
  return {
    items,
    unreadCount: items.length,
  };
}

export async function getQueueUnreadCount(): Promise<number> {
  const items = await queryFlats({ status: "new" });
  return items.length;
}

export async function markQueueSeen(ids?: string[]): Promise<number> {
  const hasExplicitIds = ids !== undefined;
  const normalizedIds = hasExplicitIds
    ? Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)))
    : null;

  if (hasExplicitIds && (!normalizedIds || normalizedIds.length === 0)) {
    return 0;
  }

  const db = getDb();
  if (!db) {
    const store = getMemoryStore();
    const idSet = normalizedIds ? new Set(normalizedIds) : null;
    let updated = 0;
    for (const item of store.listings) {
      if (item.status === "new" && (!idSet || idSet.has(item.id))) {
        item.status = "viewed";
        updated += 1;
      }
    }
    return updated;
  }

  const rows = await db
    .select({ id: listings.id })
    .from(listings)
    .leftJoin(userFlatStates, eq(listings.id, userFlatStates.listingId))
    .where(
      normalizedIds
        ? and(
            inArray(listings.id, normalizedIds),
            or(isNull(userFlatStates.status), eq(userFlatStates.status, "new"))
          )
        : or(isNull(userFlatStates.status), eq(userFlatStates.status, "new"))
    );

  const targetIds = rows.map((r) => r.id);
  if (targetIds.length === 0) return 0;

  const now = new Date();
  const updatedRows = await db
    .insert(userFlatStates)
    .values(
      targetIds.map((listingId) => ({
        listingId,
        status: "viewed",
        userNote: "",
        updatedAt: now,
      }))
    )
    .onConflictDoUpdate({
      target: userFlatStates.listingId,
      set: {
        status: "viewed",
        updatedAt: now,
      },
      setWhere: eq(userFlatStates.status, "new"),
    })
    .returning({ listingId: userFlatStates.listingId });

  if (updatedRows.length > 0) {
    invalidateDbCache();
  }
  return updatedRows.length;
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

async function ensureStreetOverridesTable(db: Database): Promise<boolean> {
  if (globalForStore.__streetOverridesReady) return true;
  try {
    await db.execute(sql`SELECT 1 FROM street_overrides LIMIT 0`);
    globalForStore.__streetOverridesReady = true;
    return true;
  } catch (probeErr) {
    const code = getPgErrorCode(probeErr);
    if (code === "42501") {
      return false;
    }
    if (code && code !== "42P01") {
      throw probeErr;
    }
  }

  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS street_overrides (
        short_name TEXT PRIMARY KEY,
        full_name TEXT NOT NULL,
        tier TEXT NOT NULL,
        is_custom BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    globalForStore.__streetOverridesReady = true;
    return true;
  } catch (ddlErr) {
    if (getPgErrorCode(ddlErr) === "42501") {
      try {
        await db.execute(sql`SELECT 1 FROM street_overrides LIMIT 0`);
        globalForStore.__streetOverridesReady = true;
        return true;
      } catch {
        return false;
      }
    }
    throw ddlErr;
  }
}

async function loadStreetOverrides(
  db: Database | null
): Promise<Map<string, StreetOverrideEntry>> {
  if (!db) {
    return getMemoryStore().streetOverrides;
  }
  const ready = await ensureStreetOverridesTable(db);
  if (!ready) {
    return new Map();
  }
  const rows = await db.select().from(streetOverrides);
  const map = new Map<string, StreetOverrideEntry>();
  for (const r of rows) {
    const tier: StreetTier =
      r.tier === "listed" || r.tier === "adjacent" || r.tier === "excluded"
        ? r.tier
        : "adjacent";
    map.set(r.shortName.toLowerCase(), {
      shortName: r.shortName,
      fullName: r.fullName,
      tier,
      isCustom: r.isCustom,
    });
  }
  return map;
}

export async function getStreetStats(): Promise<{
  hull: [number, number][];
  streets: StreetStat[];
}> {
  const db = getDb();
  const [allFlats, overrides] = await Promise.all([
    queryFlats({ hideHidden: true }),
    loadStreetOverrides(db),
  ]);
  const byStreet = new Map<string, FlatListing[]>();

  for (const flat of allFlats) {
    if (!flat.street) continue;
    const key = shortStreetName(flat.street).toLowerCase();
    const group = byStreet.get(key);
    if (group) group.push(flat);
    else byStreet.set(key, [flat]);
  }

  const knownKeys = new Set<string>();
  const streets: StreetStat[] = ALL_STREETS.map((entry) => {
    const key = entry.shortName.toLowerCase();
    knownKeys.add(key);
    const ov = overrides.get(key);
    const matches = byStreet.get(key) ?? [];
    const prices = matches.map((m) => m.priceUah);
    const avgScore =
      matches.length > 0
        ? Math.round(
            (matches.reduce((sum, m) => sum + m.score, 0) / matches.length) *
              10
          ) / 10
        : null;

    return {
      name: ov?.fullName ?? entry.name,
      shortName: entry.shortName,
      tier: ov?.tier ?? entry.tier,
      isCustom: false,
      count: matches.length,
      medianPriceUah: median(prices),
      avgScore,
    };
  });

  for (const [key, ov] of overrides.entries()) {
    if (knownKeys.has(key)) continue;
    const matches = byStreet.get(key) ?? [];
    const prices = matches.map((m) => m.priceUah);
    const avgScore =
      matches.length > 0
        ? Math.round(
            (matches.reduce((sum, m) => sum + m.score, 0) / matches.length) *
              10
          ) / 10
        : null;
    streets.push({
      name: ov.fullName,
      shortName: ov.shortName,
      tier: ov.tier,
      isCustom: true,
      count: matches.length,
      medianPriceUah: median(prices),
      avgScore,
    });
  }

  return {
    hull: STREETS_DATA.hull,
    streets,
  };
}

export async function upsertStreetOverride(params: {
  shortName: string;
  fullName?: string;
  tier: StreetTier;
  isCustom?: boolean;
}): Promise<{ hull: [number, number][]; streets: StreetStat[] }> {
  const shortName = shortStreetName(params.shortName);
  if (!shortName) return getStreetStats();
  const fullName = (params.fullName?.trim() || params.shortName).trim();
  const isCustom = params.isCustom ?? false;
  const db = getDb();

  if (!db) {
    getMemoryStore().streetOverrides.set(shortName.toLowerCase(), {
      shortName,
      fullName,
      tier: params.tier,
      isCustom,
    });
    return getStreetStats();
  }

  const ready = await ensureStreetOverridesTable(db);
  if (!ready) {
    return getStreetStats();
  }
  await db
    .insert(streetOverrides)
    .values({
      shortName,
      fullName,
      tier: params.tier,
      isCustom,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: streetOverrides.shortName,
      set: {
        fullName,
        tier: params.tier,
        updatedAt: new Date(),
      },
    });

  return getStreetStats();
}

export async function resetStreetOverrides(): Promise<{
  hull: [number, number][];
  streets: StreetStat[];
}> {
  const db = getDb();
  if (!db) {
    getMemoryStore().streetOverrides.clear();
    return getStreetStats();
  }
  const ready = await ensureStreetOverridesTable(db);
  if (!ready) {
    return getStreetStats();
  }
  await db.delete(streetOverrides);
  return getStreetStats();
}

export type UpsertListingInput = Omit<
  FlatListing,
  "status" | "userNote" | "recheckRequested" | "createdAt"
> & {
  createdAt?: string;
};

export async function upsertListing(input: UpsertListingInput): Promise<FlatListing> {
  const db = getDb();
  const parsedCreatedAt = input.createdAt ? new Date(input.createdAt) : new Date();
  const createdAt = Number.isNaN(parsedCreatedAt.getTime())
    ? new Date()
    : parsedCreatedAt;
  const parsedPublishedAt = new Date(input.publishedAt);
  const publishedAt = Number.isNaN(parsedPublishedAt.getTime())
    ? new Date()
    : parsedPublishedAt;

  if (!db) {
    const store = getMemoryStore();
    const idx = store.listings.findIndex(
      (item) =>
        item.id === input.id ||
        (item.source === input.source && item.externalId === input.externalId)
    );
    const existing = idx >= 0 ? store.listings[idx] : null;
    const previousPriceUah =
      existing && existing.priceUah !== input.priceUah
        ? existing.priceUah
        : existing?.previousPriceUah ?? null;
    const keepExistingAi = Boolean(
      existing && isGeminiChecked(existing) && !isGeminiChecked(input)
    );
    const merged: FlatListing = {
      ...input,
      id: existing?.id ?? input.id,
      previousPriceUah,
      street: input.street ?? existing?.street ?? null,
      house: input.house ?? existing?.house ?? null,
      lat: input.lat ?? existing?.lat ?? null,
      lon: input.lon ?? existing?.lon ?? null,
      rooms: input.rooms ?? existing?.rooms ?? null,
      floor: input.floor ?? existing?.floor ?? null,
      floorsTotal: input.floorsTotal ?? existing?.floorsTotal ?? null,
      area: input.area ?? existing?.area ?? null,
      heating:
        input.heating !== "unknown"
          ? input.heating
          : existing?.heating ?? input.heating,
      seller:
        input.seller !== "unknown"
          ? input.seller
          : existing?.seller ?? input.seller,
      phone: input.phone ?? existing?.phone ?? null,
      score: keepExistingAi && existing ? existing.score : input.score,
      internetPhoto:
        keepExistingAi && existing
          ? existing.internetPhoto
          : input.internetPhoto,
      remont: keepExistingAi && existing ? existing.remont : input.remont,
      doubleBed:
        keepExistingAi && existing ? existing.doubleBed : input.doubleBed,
      bathtub: keepExistingAi && existing ? existing.bathtub : input.bathtub,
      washingMachine:
        keepExistingAi && existing
          ? existing.washingMachine
          : input.washingMachine,
      roomsShown:
        keepExistingAi && existing ? existing.roomsShown : input.roomsShown,
      hasKitchen:
        keepExistingAi && existing ? existing.hasKitchen : input.hasKitchen,
      hasBathroom:
        keepExistingAi && existing ? existing.hasBathroom : input.hasBathroom,
      hasBalcony:
        keepExistingAi && existing ? existing.hasBalcony : input.hasBalcony,
      geminiNotes:
        keepExistingAi && existing ? existing.geminiNotes : input.geminiNotes,
      missingFields:
        keepExistingAi && existing
          ? existing.missingFields
          : input.missingFields,
      rawText: input.rawText || existing?.rawText || "",
      publishedAt: existing?.publishedAt ?? publishedAt.toISOString(),
      createdAt: existing?.createdAt ?? createdAt.toISOString(),
      status: existing?.status ?? "new",
      userNote: existing?.userNote ?? "",
      recheckRequested: existing?.recheckRequested ?? false,
      recheckStatus: existing?.recheckStatus ?? "idle",
      recheckRequestedAt: existing?.recheckRequestedAt ?? null,
    };
    if (idx >= 0) store.listings[idx] = merged;
    else store.listings.unshift(merged);
    return merged;
  }

  const hasPriceHistory = await ensurePriceHistoryTable(db);
  let targetId = input.id;

  await db.transaction(async (tx) => {
    const [existingById] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, input.id))
      .limit(1);

    const existingRow =
      existingById ??
      (
        await tx
          .select()
          .from(listings)
          .where(
            and(
              eq(listings.source, input.source),
              eq(listings.externalId, input.externalId)
            )
          )
          .limit(1)
      )[0];

    targetId = existingRow?.id ?? input.id;

    if (
      hasPriceHistory &&
      existingRow &&
      existingRow.priceUah !== input.priceUah
    ) {
      await tx.insert(listingPriceHistory).values({
        listingId: targetId,
        priceUah: existingRow.priceUah,
        priceUsd: existingRow.priceUsd,
        recordedAt: new Date(),
      });
    }

    const existingHasAi = Boolean(
      existingRow &&
        isGeminiChecked({
          remont: existingRow.remont as Remont,
          doubleBed: existingRow.doubleBed as BedStatus,
          bathtub: existingRow.bathtub as BathtubStatus,
          washingMachine: existingRow.washingMachine as WashingMachineStatus,
          geminiNotes: existingRow.geminiNotes ?? [],
          internetPhoto: existingRow.internetPhoto,
        })
    );
    const keepExistingAi = existingHasAi && !isGeminiChecked(input);

    const mergedHeating =
      input.heating !== "unknown"
        ? input.heating
        : existingRow?.heating ?? input.heating;
    const mergedSeller =
      input.seller !== "unknown"
        ? input.seller
        : existingRow?.seller ?? input.seller;
    const mergedArea = input.area ?? existingRow?.area ?? null;
    const mergedFloorsTotal =
      input.floorsTotal ?? existingRow?.floorsTotal ?? null;
    const mergedPhone = input.phone ?? existingRow?.phone ?? null;

    await tx
      .insert(listings)
      .values({
        id: targetId,
        externalId: input.externalId,
        source: input.source,
        sourceLabel: input.sourceLabel,
        url: input.url,
        title: input.title,
        priceAmount: input.priceAmount,
        priceCurrency: input.priceCurrency,
        priceUah: input.priceUah,
        priceUsd: input.priceUsd,
        street: input.street,
        house: input.house,
        district: input.district,
        inZone: input.inZone,
        lat: input.lat,
        lon: input.lon,
        rooms: input.rooms,
        studio: input.studio,
        floor: input.floor,
        floorsTotal: mergedFloorsTotal,
        area: mergedArea,
        heating: mergedHeating,
        seller: mergedSeller,
        phone: mergedPhone,
        publishedAt,
        createdAt,
        score: input.score,
        internetPhoto: input.internetPhoto,
        newAccount: input.newAccount,
        remont: input.remont,
        doubleBed: input.doubleBed,
        bathtub: input.bathtub,
        washingMachine: input.washingMachine,
        roomsShown: input.roomsShown,
        hasKitchen: input.hasKitchen,
        hasBathroom: input.hasBathroom,
        hasBalcony: input.hasBalcony,
        geminiNotes: input.geminiNotes,
        missingFields: input.missingFields,
        rawText: input.rawText,
      })
      .onConflictDoUpdate({
        target: listings.id,
        set: {
          source: input.source,
          sourceLabel: input.sourceLabel,
          url: input.url,
          title: input.title,
          priceAmount: input.priceAmount,
          priceCurrency: input.priceCurrency,
          priceUah: input.priceUah,
          priceUsd: input.priceUsd,
          street: input.street ?? existingRow?.street ?? null,
          house: input.house ?? existingRow?.house ?? null,
          district: input.district,
          inZone: input.inZone,
          lat: input.lat ?? existingRow?.lat ?? null,
          lon: input.lon ?? existingRow?.lon ?? null,
          rooms: input.rooms ?? existingRow?.rooms ?? null,
          studio: input.studio,
          floor: input.floor ?? existingRow?.floor ?? null,
          floorsTotal: mergedFloorsTotal,
          area: mergedArea,
          heating: mergedHeating,
          seller: mergedSeller,
          phone: mergedPhone,
          score: keepExistingAi && existingRow ? existingRow.score : input.score,
          internetPhoto:
            keepExistingAi && existingRow
              ? existingRow.internetPhoto
              : input.internetPhoto,
          newAccount: input.newAccount,
          remont:
            keepExistingAi && existingRow ? existingRow.remont : input.remont,
          doubleBed:
            keepExistingAi && existingRow
              ? existingRow.doubleBed
              : input.doubleBed,
          bathtub:
            keepExistingAi && existingRow ? existingRow.bathtub : input.bathtub,
          washingMachine:
            keepExistingAi && existingRow
              ? existingRow.washingMachine
              : input.washingMachine,
          roomsShown:
            keepExistingAi && existingRow
              ? existingRow.roomsShown
              : input.roomsShown,
          hasKitchen:
            keepExistingAi && existingRow
              ? existingRow.hasKitchen
              : input.hasKitchen,
          hasBathroom:
            keepExistingAi && existingRow
              ? existingRow.hasBathroom
              : input.hasBathroom,
          hasBalcony:
            keepExistingAi && existingRow
              ? existingRow.hasBalcony
              : input.hasBalcony,
          geminiNotes:
            keepExistingAi && existingRow
              ? existingRow.geminiNotes
              : input.geminiNotes,
          missingFields:
            keepExistingAi && existingRow
              ? existingRow.missingFields
              : input.missingFields,
          rawText: input.rawText || existingRow?.rawText || "",
        },
      });

    await tx.delete(listingPhotos).where(eq(listingPhotos.listingId, targetId));
    if (input.photos.length > 0) {
      await tx.insert(listingPhotos).values(
        input.photos.map((url, idx) => ({
          listingId: targetId,
          url,
          sortOrder: idx,
        }))
      );
    }

    await tx
      .insert(userFlatStates)
      .values({
        listingId: targetId,
        status: "new",
        userNote: "",
        updatedAt: new Date(),
      })
      .onConflictDoNothing();
  });

  invalidateDbCache();
  const fresh = await getFlatById(targetId);
  if (!fresh) {
    throw new Error(`Failed to reload upserted listing ${targetId}`);
  }
  return fresh;
}
