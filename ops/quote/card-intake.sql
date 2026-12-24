-- Short-lived HMACs for matching read-only intake records. No contact data.
CREATE TABLE IF NOT EXISTS card_intake_cache (
  id TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL
);
