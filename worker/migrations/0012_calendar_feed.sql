-- The private calendar feed link. One row at most: "New link" replaces it, which stops
-- the old link. Only the SHA-256 hash of the key is kept, so a database copy cannot
-- be turned back into a working link; the owner copies the link when it is made.
CREATE TABLE calendar_feed (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	key_hash TEXT NOT NULL,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
