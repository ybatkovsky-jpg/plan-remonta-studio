ALTER TABLE board_requests ADD COLUMN updated TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE board_offers ADD COLUMN created TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE board_offers ADD COLUMN updated TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
UPDATE board_requests SET updated = created WHERE updated = '';
--> statement-breakpoint
UPDATE board_offers SET created = CURRENT_TIMESTAMP WHERE created = '';
--> statement-breakpoint
UPDATE board_offers SET updated = created WHERE updated = '';
--> statement-breakpoint
CREATE INDEX board_requests_owner ON board_requests(owner, created);
--> statement-breakpoint
CREATE INDEX board_requests_open ON board_requests(city, trade, status);
--> statement-breakpoint
CREATE INDEX board_offers_maker ON board_offers(maker);
--> statement-breakpoint
CREATE TABLE board_limits (
  account TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account, day, kind)
);
