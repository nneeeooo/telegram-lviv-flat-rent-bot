-- Initial schema for Lviv Flat Rent Web App

CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  external_id TEXT NOT NULL,
  source TEXT NOT NULL,
  source_label TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  price_amount INTEGER NOT NULL,
  price_currency TEXT NOT NULL,
  price_uah INTEGER NOT NULL,
  price_usd INTEGER NOT NULL,
  street TEXT,
  house TEXT,
  district TEXT NOT NULL DEFAULT 'Франківський',
  in_zone BOOLEAN NOT NULL DEFAULT TRUE,
  lat DOUBLE PRECISION,
  lon DOUBLE PRECISION,
  rooms INTEGER,
  studio BOOLEAN NOT NULL DEFAULT FALSE,
  floor INTEGER,
  floors_total INTEGER,
  area DOUBLE PRECISION,
  heating TEXT NOT NULL DEFAULT 'unknown',
  seller TEXT NOT NULL DEFAULT 'unknown',
  phone TEXT,
  published_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  score INTEGER NOT NULL DEFAULT 3,
  internet_photo BOOLEAN NOT NULL DEFAULT FALSE,
  new_account BOOLEAN NOT NULL DEFAULT FALSE,
  remont TEXT NOT NULL DEFAULT 'unknown',
  double_bed TEXT NOT NULL DEFAULT 'unknown',
  bathtub TEXT NOT NULL DEFAULT 'unknown',
  washing_machine TEXT NOT NULL DEFAULT 'unknown',
  rooms_shown INTEGER NOT NULL DEFAULT 0,
  has_kitchen BOOLEAN NOT NULL DEFAULT FALSE,
  has_bathroom BOOLEAN NOT NULL DEFAULT FALSE,
  has_balcony BOOLEAN NOT NULL DEFAULT FALSE,
  gemini_notes JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_text TEXT NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS listings_source_external_id_idx
  ON listings (source, external_id);
CREATE INDEX IF NOT EXISTS listings_published_at_idx ON listings (published_at DESC);
CREATE INDEX IF NOT EXISTS listings_score_idx ON listings (score DESC);
CREATE INDEX IF NOT EXISTS listings_price_uah_idx ON listings (price_uah);

CREATE TABLE IF NOT EXISTS listing_photos (
  id SERIAL PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings (id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS listing_photos_listing_id_idx ON listing_photos (listing_id);

CREATE TABLE IF NOT EXISTS user_flat_states (
  listing_id TEXT PRIMARY KEY REFERENCES listings (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'new',
  user_note TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recheck_queue (
  id SERIAL PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS recheck_queue_listing_id_idx ON recheck_queue (listing_id);

CREATE TABLE IF NOT EXISTS fx_rates (
  currency TEXT PRIMARY KEY,
  rate_to_uah DOUBLE PRECISION NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO fx_rates (currency, rate_to_uah)
VALUES
  ('UAH', 1.0),
  ('USD', 41.5),
  ('EUR', 45.0)
ON CONFLICT (currency) DO NOTHING;

CREATE TABLE IF NOT EXISTS street_overrides (
  short_name TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  tier TEXT NOT NULL,
  is_custom BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS listing_price_history (
  id SERIAL PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  price_uah INTEGER NOT NULL,
  price_usd INTEGER NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS listing_price_history_listing_id_idx ON listing_price_history(listing_id);
