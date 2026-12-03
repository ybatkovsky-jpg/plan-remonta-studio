CREATE TABLE board_profiles (
  account TEXT PRIMARY KEY NOT NULL, public_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, city TEXT NOT NULL, skills TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE board_requests (
  id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, project TEXT NOT NULL, job TEXT NOT NULL,
  city TEXT NOT NULL, trade INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, site_label TEXT NOT NULL,
  preferred TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', chosen TEXT,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE UNIQUE INDEX board_active_job ON board_requests(owner,project,job) WHERE status IN ('open','accepted');
--> statement-breakpoint
CREATE TABLE board_offers (
  id TEXT PRIMARY KEY NOT NULL, request_id TEXT NOT NULL REFERENCES board_requests(id), maker TEXT NOT NULL REFERENCES board_profiles(account),
  name TEXT NOT NULL, cents INTEGER NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, note TEXT NOT NULL,
  UNIQUE(request_id,maker)
);
