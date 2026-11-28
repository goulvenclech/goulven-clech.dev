-- Catalogue tables as in production Turso. Nothing applies this file: update
-- it by hand after any change to the database. body_log is provisioned by
-- src/bodyLog.ts, the indexes by scripts/turso-indexes.mjs.

CREATE TABLE "emotions" (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`emoji` text NOT NULL,
	`name` text NOT NULL, is_deleted BOOLEAN NOT NULL DEFAULT 0);

CREATE TABLE "reviews" (
	`id` integer PRIMARY KEY AUTOINCREMENT UNIQUE,
	`source` text,
	`source_id` text,
	`source_link` text,
	`source_img` text,
	`rating` integer,
	`emotions` text,
	`comment` text,
	`inserted_at` text,
	`source_name` text
, `meta` text, `source_img_focus_y` integer);

CREATE INDEX reviews_inserted_at_id ON reviews (inserted_at, id);
CREATE INDEX reviews_rating_inserted_at_id ON reviews (rating, inserted_at, id);
CREATE INDEX reviews_source_inserted_at_id ON reviews (source, inserted_at, id);
