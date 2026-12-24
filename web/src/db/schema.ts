import {
  pgTable,
  text,
  integer,
  doublePrecision,
  boolean,
  timestamp,
  serial,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const listings = pgTable(
  "listings",
  {
    id: text("id").primaryKey(),
    externalId: text("external_id").notNull(),
    source: text("source").notNull(), // olx | lun | domria | viktor
    sourceLabel: text("source_label").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    priceAmount: integer("price_amount").notNull(),
    priceCurrency: text("price_currency").notNull(), // UAH | USD | EUR
    priceUah: integer("price_uah").notNull(),
    priceUsd: integer("price_usd").notNull(),
    street: text("street"),
    house: text("house"),
    district: text("district").notNull().default("Франківський"),
    inZone: boolean("in_zone").notNull().default(true),
    lat: doublePrecision("lat"),
    lon: doublePrecision("lon"),
    rooms: integer("rooms"),
    studio: boolean("studio").notNull().default(false),
    floor: integer("floor"),
    floorsTotal: integer("floors_total"),
    area: doublePrecision("area"),
    heating: text("heating").notNull().default("unknown"), // individual | central | unknown
    seller: text("seller").notNull().default("unknown"), // owner | agency | unknown
    phone: text("phone"),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    score: integer("score").notNull().default(3),
    internetPhoto: boolean("internet_photo").notNull().default(false),
    newAccount: boolean("new_account").notNull().default(false),
    remont: text("remont").notNull().default("unknown"), // novobudova | norm | babkin | vsratyi | unknown
    doubleBed: text("double_bed").notNull().default("unknown"), // yes | no | unknown
    bathtub: text("bathtub").notNull().default("unknown"), // bathtub | shower | unknown
    washingMachine: text("washing_machine").notNull().default("unknown"), // front_load | top_load | none | unknown
    roomsShown: integer("rooms_shown").notNull().default(0),
    hasKitchen: boolean("has_kitchen").notNull().default(false),
    hasBathroom: boolean("has_bathroom").notNull().default(false),
    hasBalcony: boolean("has_balcony").notNull().default(false),
    geminiNotes: jsonb("gemini_notes").$type<string[]>().notNull().default([]),
    missingFields: jsonb("missing_fields").$type<string[]>().notNull().default([]),
    rawText: text("raw_text").notNull().default(""),
  },
  (table) => [
    uniqueIndex("listings_source_external_id_idx").on(table.source, table.externalId),
    index("listings_published_at_idx").on(table.publishedAt),
    index("listings_score_idx").on(table.score),
    index("listings_price_uah_idx").on(table.priceUah),
  ]
);

export const listingPhotos = pgTable(
  "listing_photos",
  {
    id: serial("id").primaryKey(),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [index("listing_photos_listing_id_idx").on(table.listingId)]
);

export const userFlatStates = pgTable("user_flat_states", {
  listingId: text("listing_id")
    .primaryKey()
    .references(() => listings.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("new"), // new | viewed | saved | contacted | hidden
  userNote: text("user_note").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const recheckQueue = pgTable(
  "recheck_queue",
  {
    id: serial("id").primaryKey(),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"), // pending | processing | done | failed
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [index("recheck_queue_listing_id_idx").on(table.listingId)]
);

export const fxRates = pgTable("fx_rates", {
  currency: text("currency").primaryKey(), // UAH | USD | EUR
  rateToUah: doublePrecision("rate_to_uah").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const streetOverrides = pgTable("street_overrides", {
  shortName: text("short_name").primaryKey(),
  fullName: text("full_name").notNull(),
  tier: text("tier").notNull(), // listed | adjacent | excluded
  isCustom: boolean("is_custom").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const listingPriceHistory = pgTable(
  "listing_price_history",
  {
    id: serial("id").primaryKey(),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    priceUah: integer("price_uah").notNull(),
    priceUsd: integer("price_usd").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("listing_price_history_listing_id_idx").on(table.listingId),
  ]
);
