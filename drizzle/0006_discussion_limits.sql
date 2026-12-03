CREATE TRIGGER board_event_daily_limit AFTER INSERT ON board_events
BEGIN
  INSERT INTO board_limits(account,day,kind,count)
  VALUES (CASE WHEN NEW.from_owner=1 THEN (SELECT owner FROM board_requests WHERE id=NEW.request_id) ELSE NEW.peer END,date('now'),'message',1)
  ON CONFLICT(account,day,kind) DO UPDATE SET count=count+1;
  SELECT RAISE(ABORT,'discussion-message-limit')
  WHERE (SELECT count FROM board_limits
    WHERE account=CASE WHEN NEW.from_owner=1 THEN (SELECT owner FROM board_requests WHERE id=NEW.request_id) ELSE NEW.peer END
    AND day=date('now') AND kind='message')>20;
  INSERT INTO board_limits(account,day,kind,count)
  SELECT CASE WHEN NEW.from_owner=1 THEN (SELECT owner FROM board_requests WHERE id=NEW.request_id) ELSE NEW.peer END,date('now'),'attachment',1
  WHERE NEW.photo IS NOT NULL
  ON CONFLICT(account,day,kind) DO UPDATE SET count=count+1;
  SELECT RAISE(ABORT,'discussion-file-limit')
  WHERE NEW.photo IS NOT NULL AND (SELECT count FROM board_limits
    WHERE account=CASE WHEN NEW.from_owner=1 THEN (SELECT owner FROM board_requests WHERE id=NEW.request_id) ELSE NEW.peer END
    AND day=date('now') AND kind='attachment')>120;
END;
--> statement-breakpoint
CREATE TRIGGER board_attachment_daily_limit AFTER INSERT ON message_files
BEGIN
  INSERT INTO board_limits(account,day,kind,count)
  VALUES (NEW.owner,date('now'),'attachment',1)
  ON CONFLICT(account,day,kind) DO UPDATE SET count=count+1;
  SELECT RAISE(ABORT,'discussion-file-limit')
  WHERE (SELECT count FROM board_limits WHERE account=NEW.owner AND day=date('now') AND kind='attachment')>120;
END;
