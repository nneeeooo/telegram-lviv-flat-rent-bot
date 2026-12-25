import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { computeFlatScoreAfterAi } from "../ai-worker";
import {
  getPublicOrigin,
  isRequestHttps,
  sanitizeNextPath,
  verifyBearerToken,
} from "../auth";
import { parseFlatFiltersFromSearchParams } from "../filter-params";
import {
  extractCardsFromHtml,
  extractStreetFromText,
  sanitizeHttpUrl,
  sanitizeLunImageUrl,
  syncLunListings,
} from "../lun-sync";
import {
  cancelRecheck,
  enqueueBatchRecheck,
  getAiQueue,
  getAiQueuePendingCount,
  getFlatById,
  getStreetStats,
  markQueueSeen,
  queryFlats,
  requestRecheck,
  resetStreetOverrides,
  updateFlatState,
  upsertListing,
  upsertStreetOverride,
} from "../store";
import { inZone, shortStreetName } from "../streets";
import { GET as getFlatRoute, PATCH as patchFlatRoute } from "../../app/api/flats/[id]/route";
import { GET as getFlatsRoute } from "../../app/api/flats/route";
import { POST as postIngestRoute } from "../../app/api/ingest/route";
import { GET as getPhotoRoute } from "../../app/api/photos/[filename]/route";
import { proxy } from "../../proxy";

const storeGlobals = globalThis as Record<string, unknown>;

function resetMemoryStore() {
  storeGlobals.__flatMemoryStore = undefined;
  storeGlobals.__flatDbCache = undefined;
}

describe("streets helpers", () => {
  test("shortStreetName strips prefix or suffix", () => {
    expect(shortStreetName("вулиця Євгена Коновальця")).toBe("Євгена Коновальця");
    expect(shortStreetName("Глибока вулиця")).toBe("Глибока");
    expect(shortStreetName("площа Берестейської унії")).toBe("Берестейської унії");
  });

  test("inZone detects points inside and outside Frankivskyi hull", () => {
    expect(inZone(49.8295, 24.005)).toBe(true);
    expect(inZone(49.86, 24.05)).toBe(false);
  });
});

describe("parseFlatFiltersFromSearchParams", () => {
  test("parses multi-value streets, rooms, bounds, and defaults", () => {
    const sp = new URLSearchParams(
      "streets=Коновальця,Бандери&rooms=1,studio&currency=USD&maxPrice=550&bounds=23.99,49.82,24.02,49.84&hideScam=true"
    );
    const parsed = parseFlatFiltersFromSearchParams(sp, { hideHidden: true });
    expect(parsed.streets).toEqual(["Коновальця", "Бандери"]);
    expect(parsed.rooms).toEqual([1, 0]);
    expect(parsed.currency).toBe("USD");
    expect(parsed.maxPrice).toBe(550);
    expect(parsed.bounds).toEqual([23.99, 49.82, 24.02, 49.84]);
    expect(parsed.hideScam).toBe(true);
    expect(parsed.hideHidden).toBe(true);
    expect(parsed.sort).toBe("newest");
  });

  test("ignores invalid bounds", () => {
    const sp = new URLSearchParams("bounds=23.99,bad,24.02,49.84");
    const parsed = parseFlatFiltersFromSearchParams(sp);
    expect(parsed.bounds).toBeUndefined();
  });
});

describe("store filtering, sorting, and state updates (memory store)", () => {
  const prevDbUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    delete process.env.DATABASE_URL;
    resetMemoryStore();
  });

  afterEach(() => {
    resetMemoryStore();
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    else delete process.env.DATABASE_URL;
  });

  test("filters by price (UAH and USD), rooms, districts, streets, bounds, hideScam, hideHidden", async () => {
    const all = await queryFlats();
    expect(all.length).toBeGreaterThanOrEqual(10);

    const uahFiltered = await queryFlats({
      minPrice: 15000,
      maxPrice: 20000,
      currency: "UAH",
    });
    expect(uahFiltered.length).toBeGreaterThan(0);
    expect(
      uahFiltered.every((f) => f.priceUah >= 15000 && f.priceUah <= 20000)
    ).toBe(true);

    const usdFiltered = await queryFlats({
      minPrice: 500,
      maxPrice: 650,
      currency: "USD",
    });
    expect(usdFiltered.length).toBeGreaterThan(0);
    expect(
      usdFiltered.every((f) => f.priceUsd >= 500 && f.priceUsd <= 650)
    ).toBe(true);

    const studiosAndThreePlus = await queryFlats({ rooms: [0, 3] });
    expect(studiosAndThreePlus.length).toBeGreaterThanOrEqual(2);
    expect(
      studiosAndThreePlus.every(
        (f) => f.studio || f.rooms === 0 || (f.rooms !== null && f.rooms >= 3)
      )
    ).toBe(true);

    const byDistrict = await queryFlats({ districts: ["франківський"] });
    expect(byDistrict.length).toBe(all.length);
    const otherDistrict = await queryFlats({ districts: ["Сихівський"] });
    expect(otherDistrict.length).toBe(0);

    const byStreet = await queryFlats({ streets: ["Євгена Коновальця"] });
    expect(byStreet.length).toBeGreaterThanOrEqual(1);
    expect(byStreet.every((f) => f.street?.includes("Коновальця"))).toBe(true);

    const byBounds = await queryFlats({
      bounds: [24.005, 49.828, 24.01, 49.832],
    });
    expect(byBounds.length).toBeGreaterThan(0);
    expect(
      byBounds.every(
        (f) =>
          f.lon !== null &&
          f.lat !== null &&
          f.lon >= 24.005 &&
          f.lon <= 24.01 &&
          f.lat >= 49.828 &&
          f.lat <= 49.832
      )
    ).toBe(true);

    const noScam = await queryFlats({ hideScam: true });
    expect(noScam.length).toBeLessThan(all.length);
    expect(noScam.every((f) => !f.internetPhoto && !f.newAccount)).toBe(true);

    const noHidden = await queryFlats({ hideHidden: true });
    expect(noHidden.length).toBeLessThan(all.length);
    expect(noHidden.every((f) => f.status !== "hidden")).toBe(true);
  });

  test("sorts by price_asc, price_desc, score, and newest", async () => {
    const ascItems = await queryFlats({ sort: "price_asc" });
    for (let i = 1; i < ascItems.length; i++) {
      expect(ascItems[i].priceUah).toBeGreaterThanOrEqual(ascItems[i - 1].priceUah);
    }

    const descItems = await queryFlats({ sort: "price_desc" });
    for (let i = 1; i < descItems.length; i++) {
      expect(descItems[i].priceUah).toBeLessThanOrEqual(descItems[i - 1].priceUah);
    }

    const byScore = await queryFlats({ sort: "score" });
    for (let i = 1; i < byScore.length; i++) {
      const prev = byScore[i - 1];
      const cur = byScore[i];
      expect(cur.score).toBeLessThanOrEqual(prev.score);
      if (cur.score === prev.score) {
        expect(Date.parse(cur.publishedAt)).toBeLessThanOrEqual(
          Date.parse(prev.publishedAt)
        );
      }
    }

    const newest = await queryFlats({ sort: "newest" });
    for (let i = 1; i < newest.length; i++) {
      expect(Date.parse(newest[i].publishedAt)).toBeLessThanOrEqual(
        Date.parse(newest[i - 1].publishedAt)
      );
    }
  });

  test("updateFlatState applies partial patches and rejects empty/missing IDs", async () => {
    expect(await updateFlatState("", { status: "saved" })).toBeNull();
    expect(await updateFlatState("   ", { status: "saved" })).toBeNull();
    expect(await updateFlatState("nonexistent-flat", { status: "saved" })).toBeNull();

    const updated1 = await updateFlatState("flat-1", {
      userNote: "Call landlord at 18:00",
    });
    expect(updated1?.status).toBe("new");
    expect(updated1?.userNote).toBe("Call landlord at 18:00");

    const updated2 = await updateFlatState("flat-1", { status: "saved" });
    expect(updated2?.status).toBe("saved");
    expect(updated2?.userNote).toBe("Call landlord at 18:00");
  });

  test("markQueueSeen ignores empty/invalid IDs and only marks 'new' flats as 'viewed'", async () => {
    const newBefore = await queryFlats({ status: "new" });
    expect(newBefore.length).toBeGreaterThanOrEqual(2);

    // Explicit empty or blank arrays must not mark all flats seen
    expect(await markQueueSeen([])).toBe(0);
    expect(await markQueueSeen(["", "   "])).toBe(0);
    expect(await markQueueSeen(["missing-id"])).toBe(0);
    expect((await queryFlats({ status: "new" })).length).toBe(newBefore.length);

    // Passing a mix of new, saved, and unknown IDs only transitions 'new'
    const targetNew = newBefore[0];
    const savedFlat = (await queryFlats({ status: "saved" }))[0];
    expect(savedFlat).toBeDefined();

    const changed = await markQueueSeen([targetNew.id, savedFlat.id, "missing"]);
    expect(changed).toBe(1);
    expect((await getFlatById(targetNew.id))?.status).toBe("viewed");
    expect((await getFlatById(savedFlat.id))?.status).toBe("saved");

    // Calling without ids marks all remaining 'new' flats as seen
    const remaining = await markQueueSeen();
    expect(remaining).toBe(newBefore.length - 1);
    expect((await queryFlats({ status: "new" })).length).toBe(0);
  });

  test("upsertListing preserves publishedAt and tracks previousPriceUah on price update", async () => {
    const original = await getFlatById("flat-1");
    expect(original).not.toBeNull();
    if (!original) return;

    await updateFlatState("flat-1", { status: "saved", userNote: "Keep note" });

    const updated = await upsertListing({
      id: original.id,
      externalId: original.externalId,
      source: original.source,
      sourceLabel: original.sourceLabel,
      url: original.url,
      title: `${original.title} (updated)`,
      priceAmount: 18000,
      priceCurrency: "UAH",
      priceUah: 18000,
      priceUsd: 434,
      street: original.street,
      house: original.house,
      district: original.district,
      inZone: original.inZone,
      lat: original.lat,
      lon: original.lon,
      rooms: original.rooms,
      studio: original.studio,
      floor: original.floor,
      floorsTotal: original.floorsTotal,
      area: original.area,
      heating: original.heating,
      seller: original.seller,
      phone: original.phone,
      publishedAt: new Date("2030-01-01T00:00:00.000Z").toISOString(),
      score: original.score,
      internetPhoto: original.internetPhoto,
      newAccount: original.newAccount,
      remont: original.remont,
      doubleBed: original.doubleBed,
      bathtub: original.bathtub,
      washingMachine: original.washingMachine,
      roomsShown: original.roomsShown,
      hasKitchen: original.hasKitchen,
      hasBathroom: original.hasBathroom,
      hasBalcony: original.hasBalcony,
      geminiNotes: original.geminiNotes,
      missingFields: original.missingFields,
      rawText: original.rawText,
      photos: original.photos,
    });

    expect(updated.priceUah).toBe(18000);
    expect(updated.previousPriceUah).toBe(original.priceUah);
    expect(updated.publishedAt).toBe(original.publishedAt);
    expect(updated.createdAt).toBe(original.createdAt);
    expect(updated.status).toBe("saved");
    expect(updated.userNote).toBe("Keep note");
  });

  test("getStreetStats, upsertStreetOverride, and resetStreetOverrides", async () => {
    const initial = await getStreetStats();
    expect(initial.hull.length).toBeGreaterThan(2);
    expect(initial.streets.length).toBeGreaterThan(10);

    const konovaltsia = initial.streets.find(
      (s) => s.shortName === "Євгена Коновальця"
    );
    expect(konovaltsia).toBeDefined();
    expect(konovaltsia?.count).toBeGreaterThanOrEqual(1);
    expect(konovaltsia?.medianPriceUah).not.toBeNull();

    const afterOverride = await upsertStreetOverride({
      shortName: "вулиця Євгена Коновальця",
      tier: "excluded",
    });
    expect(
      afterOverride.streets.find((s) => s.shortName === "Євгена Коновальця")?.tier
    ).toBe("excluded");

    const afterCustom = await upsertStreetOverride({
      shortName: "вулиця Тестова",
      fullName: "вулиця Тестова",
      tier: "listed",
      isCustom: true,
    });
    const custom = afterCustom.streets.find((s) => s.shortName === "Тестова");
    expect(custom).toBeDefined();
    expect(custom?.isCustom).toBe(true);
    expect(custom?.tier).toBe("listed");

    const afterReset = await resetStreetOverrides();
    expect(afterReset.streets.find((s) => s.shortName === "Тестова")).toBeUndefined();
    expect(
      afterReset.streets.find((s) => s.shortName === "Євгена Коновальця")?.tier
    ).toBe(konovaltsia?.tier);
  });

  test("AI recheck queue enqueues, dedupes, ignores invalid IDs, and cancels pending jobs", async () => {
    const flats = await queryFlats();
    expect(flats.length).toBeGreaterThanOrEqual(2);
    const [first, second] = flats;

    expect(await requestRecheck("")).toBe(false);
    expect(await requestRecheck("missing-id")).toBe(false);
    expect(await requestRecheck(first.id)).toBe(true);
    expect(await requestRecheck(first.id)).toBe(true);
    expect(
      await enqueueBatchRecheck(["", "  ", first.id, second.id, second.id, "missing"])
    ).toBe(1);

    const queue = await getAiQueue();
    expect(queue.active.length).toBe(2);
    expect(queue.stats.pending).toBe(2);
    expect(await getAiQueuePendingCount()).toBe(2);

    expect(await cancelRecheck("")).toBe(false);
    expect(await cancelRecheck("missing-id")).toBe(false);
    expect(await cancelRecheck(first.id)).toBe(true);
    expect(await cancelRecheck(first.id)).toBe(false);
    expect(await cancelRecheck(second.id)).toBe(true);
    expect(await getAiQueuePendingCount()).toBe(0);
  });
});

describe("auth helpers and proxy security", () => {
  const savedEnv = {
    AUTH_REDIRECT_URI: process.env.AUTH_REDIRECT_URI,
    AUTH_REQUIRED: process.env.AUTH_REQUIRED,
    AUTH_CLIENT_ID: process.env.AUTH_CLIENT_ID,
    AUTH_CLIENT_SECRET: process.env.AUTH_CLIENT_SECRET,
  };

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  test("getPublicOrigin and isRequestHttps handle Cloudflare Tunnel, localhost, and invalid headers", () => {
    const cfReq = new NextRequest("http://0.0.0.0:3000/queue", {
      headers: {
        "x-forwarded-host": "flats.nneeeooo.pp.ua, internal:8095",
        "x-forwarded-proto": "https, http",
      },
    });
    expect(getPublicOrigin(cfReq)).toBe("https://flats.nneeeooo.pp.ua");
    expect(isRequestHttps(cfReq)).toBe(true);

    const localReq = new NextRequest("http://localhost:3001/login", {
      headers: { host: "localhost:3001" },
    });
    expect(getPublicOrigin(localReq)).toBe("http://localhost:3001");
    expect(isRequestHttps(localReq)).toBe(false);

    process.env.AUTH_REDIRECT_URI = "https://flats.nneeeooo.pp.ua/auth/callback";
    const zeroHostReq = new NextRequest("http://0.0.0.0:3000/", {
      headers: { host: "0.0.0.0:3000" },
    });
    expect(getPublicOrigin(zeroHostReq)).toBe("https://flats.nneeeooo.pp.ua");

    const poisonedReq = new NextRequest("http://localhost:3001/", {
      headers: {
        "x-forwarded-host": "evil.com/path",
        "x-forwarded-proto": "javascript",
        host: "localhost:3001",
      },
    });
    expect(getPublicOrigin(poisonedReq)).toBe("http://localhost:3001");
  });

  test("verifyBearerToken enforces secret matching and rejects malformed headers", () => {
    const valid = new NextRequest("http://localhost:3001/api/ingest", {
      headers: { authorization: "Bearer super-secret-token" },
    });
    expect(verifyBearerToken(valid, "super-secret-token")).toBe(true);
    expect(verifyBearerToken(valid, "wrong-token")).toBe(false);
    expect(verifyBearerToken(valid, undefined)).toBe(false);
    expect(verifyBearerToken(valid, "   ")).toBe(false);

    const lowercaseScheme = new NextRequest("http://localhost:3001/api/ingest", {
      headers: { authorization: "bearer super-secret-token" },
    });
    expect(verifyBearerToken(lowercaseScheme, "super-secret-token")).toBe(true);

    const emptyBearer = new NextRequest("http://localhost:3001/api/ingest", {
      headers: { authorization: "Bearer " },
    });
    expect(verifyBearerToken(emptyBearer, "super-secret-token")).toBe(false);

    const basicAuth = new NextRequest("http://localhost:3001/api/ingest", {
      headers: { authorization: "Basic dXNlcjpwYXNz" },
    });
    expect(verifyBearerToken(basicAuth, "super-secret-token")).toBe(false);
  });

  test("sanitizeNextPath blocks open-redirect vectors and preserves safe relative paths", () => {
    expect(sanitizeNextPath("/queue?sort=score#top")).toBe("/queue?sort=score#top");
    expect(sanitizeNextPath("/flats/flat-1")).toBe("/flats/flat-1");
    expect(sanitizeNextPath(null)).toBe("/");
    expect(sanitizeNextPath("")).toBe("/");
    expect(sanitizeNextPath("https://evil.com")).toBe("/");
    expect(sanitizeNextPath("//evil.com")).toBe("/");
    expect(sanitizeNextPath("/\\evil.com")).toBe("/");
    expect(sanitizeNextPath("/\t/evil.com")).toBe("/");
    expect(sanitizeNextPath("javascript:alert(1)")).toBe("/");
  });

  test("proxy protects /api/sync/trigger, allows public assets, and sanitizes next redirects", async () => {
    process.env.AUTH_REQUIRED = "1";

    const workerRes = await proxy(
      new NextRequest("http://localhost:3001/maplibre-gl-worker.mjs")
    );
    expect(workerRes.status).toBe(200);

    const logoRes = await proxy(
      new NextRequest("http://localhost:3001/logos/olx.svg")
    );
    expect(logoRes.status).toBe(200);

    const lunSyncRes = await proxy(
      new NextRequest("http://localhost:3001/api/sync/lun", { method: "POST" })
    );
    expect(lunSyncRes.status).toBe(200);

    const triggerRes = await proxy(
      new NextRequest("http://localhost:3001/api/sync/trigger", { method: "POST" })
    );
    expect(triggerRes.status).toBe(401);

    const pageRes = await proxy(
      new NextRequest("http://0.0.0.0:3000/queue?sort=score", {
        headers: {
          "x-forwarded-host": "flats.nneeeooo.pp.ua",
          "x-forwarded-proto": "https",
        },
      })
    );
    expect(pageRes.status).toBe(307);
    expect(pageRes.headers.get("location")).toBe(
      "https://flats.nneeeooo.pp.ua/login?next=%2Fqueue%3Fsort%3Dscore"
    );

    const openRedirectRes = await proxy(
      new NextRequest("http://0.0.0.0:3000//evil.com", {
        headers: {
          "x-forwarded-host": "flats.nneeeooo.pp.ua",
          "x-forwarded-proto": "https",
        },
      })
    );
    expect(openRedirectRes.status).toBe(307);
    expect(openRedirectRes.headers.get("location")).toBe(
      "https://flats.nneeeooo.pp.ua/login"
    );
  });
});

describe("lun-sync sanitization and resilient partial sync", () => {
  const originalFetch = globalThis.fetch;
  const prevDbUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    delete process.env.DATABASE_URL;
    resetMemoryStore();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetMemoryStore();
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    else delete process.env.DATABASE_URL;
  });

  test("sanitizes listing and photo URLs strictly to http/https", () => {
    expect(sanitizeHttpUrl("https://lun.ua/rent/lviv/1")).toBe(
      "https://lun.ua/rent/lviv/1"
    );
    expect(sanitizeHttpUrl("/rent/lviv/1", "https://lun.ua")).toBe(
      "https://lun.ua/rent/lviv/1"
    );
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeHttpUrl("//evil.com/x", "https://lun.ua")).toBeNull();

    expect(sanitizeLunImageUrl({ imageId: "offers/12345" })).toBe(
      "https://market-images.lunstatic.net/lun-ua/1200/1200/images/offers/12345.jpg"
    );
    expect(sanitizeLunImageUrl({ imageId: 98765 })).toBe(
      "https://market-images.lunstatic.net/lun-ua/1200/1200/images/98765.jpg"
    );
    expect(sanitizeLunImageUrl({ imageId: "../secret" })).toBeNull();
    expect(sanitizeLunImageUrl({ url: "javascript:alert(1)" })).toBeNull();
    expect(sanitizeLunImageUrl({ url: "https://cdn.example.com/a.jpg" })).toBe(
      "https://cdn.example.com/a.jpg"
    );
  });

  test("continues syncing remaining districts on timeout/HTTP errors and dedupes cards", async () => {
    const makeHtml = (cards: unknown[]) => {
      const payload = `"realties":{"cards":${JSON.stringify(cards)}}`;
      return `<script>self.__next_f.push([1,${JSON.stringify(payload)}])</script>`;
    };

    const sharedCard = {
      id: 777001,
      urlRaw: "https://lun.ua/rent/lviv/777001",
      price: 18500,
      currency: "UAH",
      roomCount: 1,
      header: "1к на Коновальця",
      geo: "вул. Євгена Коновальця, 10, Франківський",
      images: [
        { imageId: "offers/111" },
        { imageId: "../evil" },
        { url: "javascript:alert(1)" },
        { imageId: "offers/111" },
      ],
    };

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("frankivskyi")) {
        return new Response(makeHtml([sharedCard]), { status: 200 });
      }
      if (url.includes("halytskyi")) {
        // Duplicate of sharedCard + one unique card
        return new Response(
          makeHtml([
            sharedCard,
            {
              id: 777002,
              urlRaw: "javascript:alert(1)",
              price: 500,
              currency: "USD",
              roomCount: 2,
              header: "2к центр",
              geo: "Галицький",
              images: [{ imageId: 222 }],
            },
          ]),
          { status: 200 }
        );
      }
      if (url.includes("lychakivskyi")) {
        return new Response("upstream down", { status: 503 });
      }
      throw new Error("timeout");
    }) as typeof fetch;

    const result = await syncLunListings();
    expect(result.fetched).toBe(2);
    expect(result.synced).toBe(2);
    expect(result.errors?.length).toBe(4);

    const synced1 = await getFlatById("lun-777001");
    expect(synced1?.photos).toEqual([
      "https://market-images.lunstatic.net/lun-ua/1200/1200/images/offers/111.jpg",
    ]);

    const synced2 = await getFlatById("lun-777002");
    expect(synced2?.url).toBe("https://lun.ua/rent/lviv/flats");
    expect(synced2?.photos).toEqual([
      "https://market-images.lunstatic.net/lun-ua/1200/1200/images/222.jpg",
    ]);
  });
});

describe("API routes validation and photo path safety", () => {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevPhotosDir = process.env.PHOTOS_DIR;

  beforeEach(() => {
    delete process.env.DATABASE_URL;
    resetMemoryStore();
  });

  afterEach(() => {
    resetMemoryStore();
    if (prevDbUrl !== undefined) process.env.DATABASE_URL = prevDbUrl;
    else delete process.env.DATABASE_URL;
    if (prevPhotosDir !== undefined) process.env.PHOTOS_DIR = prevPhotosDir;
    else delete process.env.PHOTOS_DIR;
  });

  test("GET /api/flats and GET/PATCH /api/flats/[id] enforce validation and Cache-Control: no-store", async () => {
    const listRes = await getFlatsRoute(
      new NextRequest("http://localhost:3001/api/flats?hideHidden=true")
    );
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get("cache-control")).toBe("no-store");

    const badJsonRes = await patchFlatRoute(
      new NextRequest("http://localhost:3001/api/flats/flat-1", {
        method: "PATCH",
        body: "{bad json",
      }),
      { params: Promise.resolve({ id: "flat-1" }) }
    );
    expect(badJsonRes.status).toBe(400);

    const badStatusRes = await patchFlatRoute(
      new NextRequest("http://localhost:3001/api/flats/flat-1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "invalid" }),
      }),
      { params: Promise.resolve({ id: "flat-1" }) }
    );
    expect(badStatusRes.status).toBe(400);

    const tooLongNoteRes = await patchFlatRoute(
      new NextRequest("http://localhost:3001/api/flats/flat-1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userNote: "a".repeat(4001) }),
      }),
      { params: Promise.resolve({ id: "flat-1" }) }
    );
    expect(tooLongNoteRes.status).toBe(400);

    const missingRes = await patchFlatRoute(
      new NextRequest("http://localhost:3001/api/flats/missing", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "saved" }),
      }),
      { params: Promise.resolve({ id: "missing" }) }
    );
    expect(missingRes.status).toBe(404);

    const okPatch = await patchFlatRoute(
      new NextRequest("http://localhost:3001/api/flats/flat-1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "saved", userNote: "Nice" }),
      }),
      { params: Promise.resolve({ id: "flat-1" }) }
    );
    expect(okPatch.status).toBe(200);
    expect(okPatch.headers.get("cache-control")).toBe("no-store");
    const okJson = (await okPatch.json()) as { item: { status: string; userNote: string } };
    expect(okJson.item.status).toBe("saved");
    expect(okJson.item.userNote).toBe("Nice");

    const getRes = await getFlatRoute(
      new NextRequest("http://localhost:3001/api/flats/flat-1"),
      { params: Promise.resolve({ id: "flat-1" }) }
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("cache-control")).toBe("no-store");
  });

  test("GET /api/photos/[filename] blocks path traversal and serves valid images safely", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "flats-photos-"));
    process.env.PHOTOS_DIR = tmpDir;
    try {
      await writeFile(path.join(tmpDir, "sample.jpg"), Buffer.from([0xff, 0xd8, 0xff]));

      for (const badName of ["../etc/passwd", "..\\secret.jpg", ".env", "a/b.jpg"]) {
        const res = await getPhotoRoute(
          new NextRequest("http://localhost:3001/api/photos/bad"),
          { params: Promise.resolve({ filename: badName }) }
        );
        expect(res.status).toBe(400);
      }

      const missingRes = await getPhotoRoute(
        new NextRequest("http://localhost:3001/api/photos/missing.jpg"),
        { params: Promise.resolve({ filename: "missing.jpg" }) }
      );
      expect(missingRes.status).toBe(404);

      const okRes = await getPhotoRoute(
        new NextRequest("http://localhost:3001/api/photos/sample.jpg"),
        { params: Promise.resolve({ filename: "sample.jpg" }) }
      );
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("content-type")).toBe("image/jpeg");
      expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
      expect(okRes.headers.get("cache-control")).toBe(
        "public, max-age=604800, immutable"
      );
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  test("POST /api/ingest requires bearer auth, validates payload, and sanitizes photos", async () => {
    const prevToken = process.env.INGEST_TOKEN;
    process.env.INGEST_TOKEN = "ingest-secret-123";
    try {
      const unauthRes = await postIngestRoute(
        new NextRequest("http://localhost:3001/api/ingest", {
          method: "POST",
          body: "{}",
        })
      );
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.headers.get("cache-control")).toBe("no-store");

      const badUrlRes = await postIngestRoute(
        new NextRequest("http://localhost:3001/api/ingest", {
          method: "POST",
          headers: {
            authorization: "Bearer ingest-secret-123",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            id: "test-ingest-1",
            externalId: "ext-1",
            source: "olx",
            sourceLabel: "OLX",
            url: "javascript:alert(1)",
            title: "Test flat",
            priceAmount: 15000,
            priceCurrency: "UAH",
            priceUah: 15000,
            priceUsd: 361,
            street: null,
            house: null,
            lat: null,
            lon: null,
            rooms: 1,
            floor: 2,
            floorsTotal: 5,
            area: 40,
            phone: null,
            publishedAt: new Date().toISOString(),
          }),
        })
      );
      expect(badUrlRes.status).toBe(400);

      const okRes = await postIngestRoute(
        new NextRequest("http://localhost:3001/api/ingest", {
          method: "POST",
          headers: {
            authorization: "Bearer ingest-secret-123",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            id: "test-ingest-1",
            externalId: "ext-1",
            source: "olx",
            sourceLabel: "OLX",
            url: "https://www.olx.ua/d/test-1",
            title: "Test flat",
            priceAmount: 15000,
            priceCurrency: "UAH",
            priceUah: 15000,
            priceUsd: 361,
            street: "вулиця Євгена Коновальця",
            house: "1",
            lat: 49.8295,
            lon: 24.005,
            rooms: 1,
            floor: 2,
            floorsTotal: 5,
            area: 40,
            phone: null,
            publishedAt: new Date().toISOString(),
            photos: [
              "https://cdn.example.com/1.jpg",
              "javascript:alert(1)",
              "/api/photos/local.jpg",
            ],
          }),
        })
      );
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get("cache-control")).toBe("no-store");
      const saved = await getFlatById("test-ingest-1");
      expect(saved?.photos).toEqual([
        "https://cdn.example.com/1.jpg",
        "/api/photos/local.jpg",
      ]);
    } finally {
      if (prevToken !== undefined) process.env.INGEST_TOKEN = prevToken;
      else delete process.env.INGEST_TOKEN;
    }
  });

  test("computeFlatScoreAfterAi scores features on 1..5 scale and clamps internet_photo scams", () => {
    const greatScore = computeFlatScoreAfterAi(
      {
        priceUah: 18000,
        heating: "individual",
        seller: "owner",
        rooms: 2,
        newAccount: false,
      },
      {
        internet_photo: false,
        remont: "novobudova",
        double_bed: "yes",
        bathtub: "bathtub",
        washing_machine: "front_load",
        rooms: { rooms_shown: 2, bathroom: true, kitchen: true, balcony: true },
        notes: ["світла"],
      }
    );
    expect(greatScore).toBe(5);

    const scamScore = computeFlatScoreAfterAi(
      {
        priceUah: 15000,
        heating: "individual",
        seller: "owner",
        rooms: 2,
        newAccount: false,
      },
      {
        internet_photo: true,
        remont: "novobudova",
        double_bed: "yes",
        bathtub: "bathtub",
        washing_machine: "front_load",
        rooms: { rooms_shown: 2, bathroom: true, kitchen: true, balcony: true },
        notes: ["рендер"],
      }
    );
    expect(scamScore).toBe(1);
  });

  test("proxy allows INGEST_TOKEN bearer on AI queue worker control routes", async () => {
    const prevToken = process.env.INGEST_TOKEN;
    const prevAuthRequired = process.env.AUTH_REQUIRED;
    process.env.INGEST_TOKEN = "worker-token-abc";
    process.env.AUTH_REQUIRED = "1";

    try {
      for (const pathname of [
        "/api/ai-queue/reset-chat?init=1",
        "/api/ai-queue/process",
      ]) {
        const unauthRes = await proxy(
          new NextRequest(`http://localhost:3001${pathname}`, {
            method: "POST",
          })
        );
        expect(unauthRes.status).toBe(401);

        const wrongRes = await proxy(
          new NextRequest(`http://localhost:3001${pathname}`, {
            method: "POST",
            headers: { authorization: "Bearer wrong-token" },
          })
        );
        expect(wrongRes.status).toBe(401);

        const okRes = await proxy(
          new NextRequest(`http://localhost:3001${pathname}`, {
            method: "POST",
            headers: { authorization: "Bearer worker-token-abc" },
          })
        );
        expect(okRes.status).toBe(200);
      }
    } finally {
      if (prevToken !== undefined) process.env.INGEST_TOKEN = prevToken;
      else delete process.env.INGEST_TOKEN;
      if (prevAuthRequired !== undefined)
        process.env.AUTH_REQUIRED = prevAuthRequired;
      else delete process.env.AUTH_REQUIRED;
    }
  });

  test("upsertListing preserves existing Gemini AI fields on non-AI sync updates", async () => {
    resetMemoryStore();
    const base = {
      id: "lun:preserve-ai-1",
      externalId: "preserve-ai-1",
      source: "lun" as const,
      sourceLabel: "LUN",
      url: "https://lun.ua/rent/preserve-ai-1",
      title: "2-кімнатна квартира",
      priceAmount: 20000,
      priceCurrency: "UAH" as const,
      priceUah: 20000,
      priceUsd: 482,
      street: "вулиця Євгена Коновальця",
      house: "10",
      district: "Франківський",
      inZone: true,
      lat: 49.8295,
      lon: 24.005,
      rooms: 2,
      studio: false,
      floor: 3,
      floorsTotal: 5,
      area: 54,
      heating: "individual" as const,
      seller: "owner" as const,
      phone: "+380671112233",
      publishedAt: new Date().toISOString(),
      internetPhoto: false,
      newAccount: false,
      missingFields: [] as string[],
      rawText: "Чудова квартира",
      photos: ["https://cdn.example.com/flat-1.jpg"],
    };

    await upsertListing({
      ...base,
      score: 5,
      remont: "novobudova",
      doubleBed: "yes",
      bathtub: "bathtub",
      washingMachine: "front_load",
      roomsShown: 2,
      hasKitchen: true,
      hasBathroom: true,
      hasBalcony: true,
      geminiNotes: ["світла квартира", "велика ванна"],
    });

    // Simulate 15m LUN sync payload without Gemini fields
    await upsertListing({
      ...base,
      priceAmount: 19500,
      priceUah: 19500,
      heating: "unknown",
      seller: "unknown",
      score: 3,
      remont: "unknown",
      doubleBed: "unknown",
      bathtub: "unknown",
      washingMachine: "unknown",
      roomsShown: 0,
      hasKitchen: false,
      hasBathroom: false,
      hasBalcony: false,
      geminiNotes: [],
    });

    const saved = await getFlatById("lun:preserve-ai-1");
    expect(saved?.priceUah).toBe(19500);
    expect(saved?.remont).toBe("novobudova");
    expect(saved?.doubleBed).toBe("yes");
    expect(saved?.bathtub).toBe("bathtub");
    expect(saved?.washingMachine).toBe("front_load");
    expect(saved?.geminiNotes).toEqual(["світла квартира", "велика ванна"]);
    expect(saved?.score).toBe(5);
    expect(saved?.heating).toBe("individual");
    expect(saved?.seller).toBe("owner");
  });

  test("extractStreetFromText handles Ukrainian declensions, initials, and districts", () => {
    expect(extractStreetFromText("Оренда 1 кім. квартири по вул. І. Пулюя")).toBe(
      "Пулюя"
    );
    expect(extractStreetFromText("Оренда квартири по вулиці Глібова")).toBe(
      "Глібова"
    );
    expect(extractStreetFromText("Оренда 2 кім квартири вул Пулюя 8")).toBe(
      "Пулюя"
    );
    expect(extractStreetFromText("Здам 1-кімнатну квартиру, район Пасічної")).toBe(
      "Пасічної"
    );
  });

  test("extractCardsFromHtml resolves Next.js RSC Flight text chunks instead of $hex tokens", () => {
    const desc = "Світла 2-кімнатна квартира, індивідуальне опалення, без тварин.";
    const byteLenHex = Buffer.byteLength(desc, "utf8").toString(16);
    const chunk1 = `6a:T${byteLenHex},${desc}\n`;
    const chunk2 = `1:{"realties":{"cards":[{"id":999,"price":18000,"currency":"UAH","header":"Оренда вул. І. Пулюя","text":"$6a"}]}}`;
    const html = `<script>self.__next_f.push([1,${JSON.stringify(chunk1)}])</script><script>self.__next_f.push([1,${JSON.stringify(chunk2)}])</script>`;
    const cards = extractCardsFromHtml(html);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.text).toBe(desc);
  });
});
