ALTER TABLE request_plans ADD COLUMN shared_offer TEXT;
--> statement-breakpoint
ALTER TABLE request_plans ADD COLUMN access_version INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE request_plans SET shared_offer=(SELECT chosen FROM board_requests WHERE id=request_plans.request_id);
--> statement-breakpoint
CREATE TRIGGER revoke_plan_on_reassignment AFTER UPDATE OF chosen ON board_requests
WHEN OLD.chosen IS NOT NEW.chosen
BEGIN
  UPDATE request_plans SET shared_offer=NULL,access_version=access_version+1 WHERE request_id=NEW.id;
END;
