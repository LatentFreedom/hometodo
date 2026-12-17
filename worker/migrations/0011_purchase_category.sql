-- A free-text category (Home, Gear, Gift, ...) so the Purchases page can filter by it.
-- Free text, not an enum: the owner names their own groups, and the page offers the
-- categories already in use as suggestions.
ALTER TABLE purchases ADD COLUMN category TEXT;
