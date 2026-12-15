-- Goals: what the owner means to do this year, grouped by an area of life.
-- Moved here from the live.imnotbot yearly intentions page on 2026-12-15 because they
-- are personal, not portfolio work. A category is plain text: the page groups by it,
-- and a new one appears the first time a goal uses it, so there is no category table.
CREATE TABLE goals (
	id TEXT PRIMARY KEY,
	year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2100),
	category TEXT NOT NULL,
	title TEXT NOT NULL,
	notes TEXT,
	done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
	done_at DATETIME,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	deleted_at DATETIME
);

CREATE INDEX idx_goals_year ON goals (year, category, sort_order);
