ALTER TABLE request_plans ADD COLUMN revision_title TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE request_plan_history (
  id INTEGER PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES board_requests(id),
  blob TEXT NOT NULL UNIQUE,
  revision_title TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX request_plan_history_order ON request_plan_history(request_id,id);
--> statement-breakpoint
CREATE TRIGGER archive_request_plan AFTER UPDATE OF blob ON request_plans
WHEN OLD.blob <> NEW.blob
BEGIN
  INSERT INTO request_plan_history(request_id,blob,revision_title)
  VALUES (OLD.request_id,OLD.blob,OLD.revision_title);
END;
