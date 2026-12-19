ALTER TABLE board_rates ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
UPDATE board_rates SET rates = (
  SELECT json_group_object(key, value)
  FROM (SELECT key, value FROM json_each(board_rates.rates) ORDER BY key)
);
