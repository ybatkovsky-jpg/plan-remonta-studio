CREATE TABLE workspace_records (owner TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, blob TEXT, PRIMARY KEY(owner,id));
--> statement-breakpoint
ALTER TABLE board_requests ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE invitations (request_id TEXT NOT NULL REFERENCES board_requests(id), maker TEXT NOT NULL, PRIMARY KEY(request_id,maker));
--> statement-breakpoint
CREATE TABLE purchases (id TEXT PRIMARY KEY, owner TEXT NOT NULL, tier INTEGER NOT NULL, provider TEXT UNIQUE, applied INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE subscriptions (owner TEXT PRIMARY KEY, tier INTEGER NOT NULL, until TEXT NOT NULL);
--> statement-breakpoint
CREATE TRIGGER activate_purchase AFTER UPDATE OF applied ON purchases WHEN NEW.applied=1 AND OLD.applied=0 BEGIN
 INSERT INTO subscriptions(owner,tier,until) VALUES(NEW.owner,NEW.tier,datetime('now','+30 days'))
 ON CONFLICT(owner) DO UPDATE SET until=datetime(CASE WHEN subscriptions.tier=NEW.tier AND subscriptions.until>CURRENT_TIMESTAMP THEN subscriptions.until ELSE CURRENT_TIMESTAMP END,'+30 days'),tier=NEW.tier;
END;
--> statement-breakpoint
CREATE TABLE request_plans (request_id TEXT PRIMARY KEY REFERENCES board_requests(id), blob TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE professional_cards (owner TEXT PRIMARY KEY, details TEXT NOT NULL, album TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE message_files (id TEXT PRIMARY KEY, owner TEXT NOT NULL, request_id TEXT NOT NULL REFERENCES board_requests(id), peer TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, event TEXT);
