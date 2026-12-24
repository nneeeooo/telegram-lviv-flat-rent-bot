# Bot & Web Integration (`flats.nneeeooo.pp.ua`)

## 1. Shared `neo` Postgres Schema

Both the Rust Telegram bot (`telegram-lviv-flat-rent-bot`) and the Next.js web app (`web/`) share the same `neo` Postgres database:

- `listings` — normalized flat listings from OLX, LUN, DOM.RIA, and Viktor (`external_id`, `source`, `price_amount`, `price_currency`, `street`, `house`, `lat`, `lon`, `score`, `internet_photo`, `new_account`, `remont`, `double_bed`, `bathtub`, `washing_machine`, `gemini_notes`, `raw_text`, `published_at`, `created_at`).
- `listing_photos` — ordered photo metadata per listing (`listing_id`, `position`, `tg_file_id`, `local_path`, `source_url`, `cached_at`).
- `user_flat_states` — per-flat triage state controlled by the web UI (`listing_id`, `status`: `'new' | 'viewed' | 'saved' | 'contacted' | 'hidden'`, `user_note`, `updated_at`).
- `recheck_queue` — web-to-bot AI re-evaluation queue (`id`, `listing_id`, `requested_at`, `status`: `'pending' | 'processing' | 'done' | 'failed'`, `error`).
- `fx_rates` — cached UAH/USD/EUR exchange rates (`currency`, `rate_to_uah`, `fetched_at`) used to render consistent UAH/USD prices.

## 2. Sequential `agy-runner` Constraint

The Rust bot calls `agy-runner` (`AGY_RUNNER_URL`, bearer `AGY_RUNNER_TOKEN`) under a strict rate limit of **20 calls / 10 min** (`MAX_CALLS_PER_WINDOW = 20`, `RATE_WINDOW = 600s` in `src/agy.rs`) and reuses a single conversation session (`SESSION_TTL_SECS = 7 days`).

To prevent concurrent `agy-runner` calls or rate-limit exhaustion:

- The Next.js web app **never** calls `agy-runner` directly.
- Clicking **Recheck AI** in the web UI only inserts a `'pending'` row into `recheck_queue`.
- The Rust bot polls `recheck_queue` inside its **single sequential loop** alongside normal scraping/analysis, respecting the `20 calls / 10 min` budget, and updates `listings` + `recheck_queue` when complete.

## 3. Photo Caching Volume (Expiring Telegram `file_id`s)

Telegram Bot API `file_id`s and `getFile` download URLs expire over time, and external listing portals may remove photos after a flat is rented.

- Mount a shared persistent volume (e.g. `/data/photos`) to both the Rust bot and the `web` container.
- The Rust bot downloads listing photos to `/data/photos/<listing_id>/<pos>.jpg` and records `local_path` in `listing_photos`.
- The web app serves cached images from `/api/photos/...` backed by that volume, falling back to `source_url` only if no local file exists.

## 4. `nneeeooo-auth` OIDC BFF Integration

Authentication is handled via the internal `nneeeooo-auth` BFF service:

- **Internal URL:** `AUTH_INTERNAL_URL=http://auth-app:8090`
- **Session Cookie:** `flats_session` (HTTP-only, validated against `AUTH_INTERNAL_URL` on protected API routes and SSR/middleware requests).
- Unauthenticated requests are redirected to the OIDC login flow; the `web` container itself stores no user passwords or OIDC client secrets beyond the BFF session verification config.
