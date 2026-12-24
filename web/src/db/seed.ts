import { eq } from "drizzle-orm";
import { getDb } from "./index";
import { fxRates, listingPhotos, listings, userFlatStates } from "./schema";
import { MOCK_LISTINGS } from "../lib/mock-data";

async function seed() {
  const db = getDb();
  if (!db) {
    console.error("DATABASE_URL is not set. Aborting seed.");
    process.exit(1);
  }

  await db
    .insert(fxRates)
    .values([
      { currency: "UAH", rateToUah: 1.0 },
      { currency: "USD", rateToUah: 41.5 },
      { currency: "EUR", rateToUah: 45.0 },
    ])
    .onConflictDoNothing();

  for (const item of MOCK_LISTINGS) {
    await db
      .insert(listings)
      .values({
        id: item.id,
        externalId: item.externalId,
        source: item.source,
        sourceLabel: item.sourceLabel,
        url: item.url,
        title: item.title,
        priceAmount: item.priceAmount,
        priceCurrency: item.priceCurrency,
        priceUah: item.priceUah,
        priceUsd: item.priceUsd,
        street: item.street,
        house: item.house,
        district: item.district,
        inZone: item.inZone,
        lat: item.lat,
        lon: item.lon,
        rooms: item.rooms,
        studio: item.studio,
        floor: item.floor,
        floorsTotal: item.floorsTotal,
        area: item.area,
        heating: item.heating,
        seller: item.seller,
        phone: item.phone,
        publishedAt: new Date(item.publishedAt),
        createdAt: new Date(item.createdAt),
        score: item.score,
        internetPhoto: item.internetPhoto,
        newAccount: item.newAccount,
        remont: item.remont,
        doubleBed: item.doubleBed,
        bathtub: item.bathtub,
        washingMachine: item.washingMachine,
        roomsShown: item.roomsShown,
        hasKitchen: item.hasKitchen,
        hasBathroom: item.hasBathroom,
        hasBalcony: item.hasBalcony,
        geminiNotes: item.geminiNotes,
        missingFields: item.missingFields,
        rawText: item.rawText,
      })
      .onConflictDoNothing();

    await db.delete(listingPhotos).where(eq(listingPhotos.listingId, item.id));
    if (item.photos.length > 0) {
      await db.insert(listingPhotos).values(
        item.photos.map((url, idx) => ({
          listingId: item.id,
          url,
          sortOrder: idx,
        }))
      );
    }

    await db
      .insert(userFlatStates)
      .values({
        listingId: item.id,
        status: item.status,
        userNote: item.userNote,
      })
      .onConflictDoNothing();
  }

  console.log(`Seeded ${MOCK_LISTINGS.length} listings.`);
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
