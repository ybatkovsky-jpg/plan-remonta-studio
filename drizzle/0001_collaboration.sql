ALTER TABLE board_requests ADD COLUMN quantities TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE board_offers ADD COLUMN estimate TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE board_offers ADD COLUMN viewed INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE board_offers ADD COLUMN original_cents INTEGER;
--> statement-breakpoint
ALTER TABLE board_offers ADD COLUMN original_end TEXT;
--> statement-breakpoint
CREATE TABLE board_events(
 id TEXT PRIMARY KEY NOT NULL,request_id TEXT NOT NULL REFERENCES board_requests(id),peer TEXT NOT NULL,
 from_owner INTEGER NOT NULL,kind TEXT NOT NULL,note TEXT NOT NULL,extra TEXT NOT NULL,
 photo TEXT,seen INTEGER NOT NULL DEFAULT 0,state TEXT NOT NULL DEFAULT 'open',created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX events_request_peer ON board_events(request_id,peer);
--> statement-breakpoint
CREATE TABLE board_rates(account TEXT PRIMARY KEY NOT NULL,rates TEXT NOT NULL);
--> statement-breakpoint
CREATE TRIGGER apply_board_change AFTER UPDATE OF state ON board_events
WHEN NEW.kind='change' AND NEW.state='approved' AND OLD.state='open'
BEGIN
 UPDATE board_offers SET original_cents=coalesce(original_cents,cents),original_end=coalesce(original_end,end),
 cents=cents+json_extract(NEW.extra,'$.delta'),end=json_extract(NEW.extra,'$.end')
 WHERE id=(SELECT chosen FROM board_requests WHERE id=NEW.request_id);
END;

--> statement-breakpoint
ALTER TABLE board_requests ADD COLUMN duration INTEGER;
--> statement-breakpoint
ALTER TABLE board_requests ADD COLUMN district TEXT NOT NULL DEFAULT '';
