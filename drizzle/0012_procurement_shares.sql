CREATE TABLE procurement_shares (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  project TEXT NOT NULL,
  revision TEXT NOT NULL,
  spec TEXT NOT NULL,
  recipient TEXT,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1))
);
--> statement-breakpoint
CREATE INDEX procurement_shares_owner ON procurement_shares(owner, created);
