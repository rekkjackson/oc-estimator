-- Dedicated Cloudflare D1 binding: HW_AUTH_DB. No customer data, no plaintext tokens.
-- Apply once in the production database before authorizing Homeworks. Never export rows.
CREATE TABLE IF NOT EXISTS card_auth_connection (
  id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('connected','refreshing','hold')),
  client_id TEXT NOT NULL, access_until INTEGER NOT NULL, refresh_until INTEGER NOT NULL,
  sealed TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS card_auth_pending (
  id INTEGER PRIMARY KEY CHECK(id=1), state_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','exchanging','done','hold')),
  sealed TEXT NOT NULL, expires_at INTEGER NOT NULL, base_revision INTEGER NOT NULL
);
