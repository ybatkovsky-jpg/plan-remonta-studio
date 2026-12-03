CREATE TABLE board_messages (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL REFERENCES board_requests(id),
  author TEXT NOT NULL,
  thread TEXT,
  kind TEXT NOT NULL DEFAULT 'message',
  price_cents INTEGER,
  price_max_cents INTEGER,
  text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX board_messages_request ON board_messages(request_id, created);
--> statement-breakpoint
CREATE INDEX board_messages_author ON board_messages(author, created);
--> statement-breakpoint
CREATE TABLE board_files (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL REFERENCES board_requests(id),
  message_id TEXT REFERENCES board_messages(id),
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  key TEXT NOT NULL,
  created TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX board_files_owner ON board_files(owner, created);
--> statement-breakpoint
CREATE TABLE board_reads (
  account TEXT NOT NULL,
  request_id TEXT NOT NULL REFERENCES board_requests(id),
  seen TEXT NOT NULL,
  PRIMARY KEY (account, request_id)
);
--> statement-breakpoint
CREATE TABLE board_offer_marks (
  offer_id TEXT PRIMARY KEY NOT NULL REFERENCES board_offers(id),
  request_id TEXT NOT NULL,
  created TEXT NOT NULL,
  viewed TEXT
);
