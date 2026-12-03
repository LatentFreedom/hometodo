-- Purchases: things the owner wants to buy, then a look back after buying.
-- The stage is derived, never stored, so it cannot disagree with the data:
--   no bought_on                  -> want
--   bought_on, no reviewed_at     -> bought
--   reviewed_at                   -> reviewed
-- A review needs a bought_on; the Worker enforces it so the caller gets a 400 that
-- names the field, and the CHECK below is the last line of defence.
CREATE TABLE purchases (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	url TEXT,
	-- Filled by the link preview, never by the caller; null until then.
	image_url TEXT,
	-- Whole cents, the same as todos.cost_cents. price is what it costs on the shelf,
	-- paid is what the owner actually spent.
	price_cents INTEGER CHECK (price_cents >= 0),
	paid_cents INTEGER CHECK (paid_cents >= 0),
	bought_on TEXT,
	rating INTEGER CHECK (rating BETWEEN 1 AND 5),
	worth_it INTEGER CHECK (worth_it IN (0, 1)),
	review TEXT,
	reviewed_at DATETIME,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	deleted_at DATETIME,
	CHECK (bought_on IS NOT NULL OR (rating IS NULL AND worth_it IS NULL AND review IS NULL AND reviewed_at IS NULL))
);

CREATE INDEX idx_purchases_updated_at ON purchases (updated_at);
