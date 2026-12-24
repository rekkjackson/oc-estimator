-- Only keyed digests and counters. No contacts, codes, bearer tickets or card data.
CREATE TABLE IF NOT EXISTS card_email_challenge (
  ticket TEXT PRIMARY KEY,
  binding TEXT NOT NULL,
  recipient TEXT NOT NULL,
  source TEXT NOT NULL,
  answer TEXT NOT NULL,
  issued INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  claimed INTEGER NOT NULL DEFAULT 0 CHECK (claimed IN (0,1)),
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0,1))
);
CREATE INDEX IF NOT EXISTS card_email_issued ON card_email_challenge(issued);
CREATE INDEX IF NOT EXISTS card_email_binding ON card_email_challenge(binding,issued);
