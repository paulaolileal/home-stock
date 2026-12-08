# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed

- Migrated login from `lealtek-api`'s own Code+PKCE flow to Supabase Auth
  (GoTrue), the identity provider shared with the rest of the LealTEK
  ecosystem. Google Drive access (reading/writing the user's spreadsheet)
  is now a separate concern: the Drive `refresh_token`/`access_token` is
  persisted and renewed by `lealtek-api`'s new `/api/auth/drive-token` and
  `/api/auth/drive-access-token` routes, keyed by the Supabase user's uuid.
  `home-stock` is the pilot app for this migration. `spreadsheetStore` now
  keys by the Supabase user id (`byUserId`), falling back to the legacy
  per-email map (`byEmail`) for accounts linked before the migration.

### Added

- Inventory (`/`) and shopping list (`/compras`) now group products into
  collapsible sections by category, alphabetically sorted (pt-BR) both
  across sections and within each one; the collapsed/expanded state of each
  section is remembered across visits.
- "Concluir todos" button next to the shopping list's "No carrinho" section
  moves every remaining item into the cart at once (respecting each item's
  chosen purchase quantity), instead of confirming them one by one.
  Backed by a new bulk `InventoryRepository.updateProducts()` that writes
  all changed rows in a single Sheets `values:batchUpdate` request.

## [2026-08-19]

### Changed

- Migrated Google authentication from Google Identity Services' implicit
  OAuth2 flow to the shared `lealtek-api` backend (Authorization Code +
  PKCE). Silent renewal now calls `POST /api/auth/refresh` on
  `api.lealtek.com` instead of `requestAccessToken({ prompt: 'none' })`,
  which depended on Google's own third-party session cookie and broke under
  cookie partitioning / installed PWAs. Interactive sign-in is now a
  full-page redirect to `lealtek-api`'s login endpoint instead of a GIS
  popup; `clearAccessToken()` is renamed `signOut()` since it now also
  revokes the session server-side.

### Added

- In-app-browser detection (`src/services/inAppBrowser.ts`) shows an "open
  in your browser" prompt instead of the sign-in button when the app is
  opened inside Instagram/Facebook/LinkedIn/etc. — Google rejects OAuth
  inside these webviews regardless of backend architecture, so this is a
  client-side mirror of the same check `lealtek-api` enforces authoritatively
  server-side.

### Removed

- `VITE_GOOGLE_CLIENT_ID` — no longer needed client-side; the OAuth Client
  ID now only lives server-side in `lealtek-api`. Replaced by
  `VITE_LEALTEK_API_URL`.
