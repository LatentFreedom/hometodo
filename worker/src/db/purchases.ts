import type { Value } from '../lib/validate';
import { assign, updateRow } from './update';

export interface PurchaseRow {
	id: string;
	title: string;
	url: string | null;
	category: string | null;
	image_url: string | null;
	price_cents: number | null;
	paid_cents: number | null;
	bought_on: string | null;
	rating: number | null;
	worth_it: number | null;
	review: string | null;
	reviewed_at: string | null;
	created_at: string;
	updated_at: string;
	deleted_at: string | null;
}

/** Columns a caller may set. image_url and reviewed_at are the Worker's to fill. */
export const PURCHASE_COLUMNS = ['title', 'url', 'category', 'price_cents', 'paid_cents', 'bought_on', 'rating', 'worth_it', 'review'] as const;

/** One page: a wish list stays small. Newest first, so a fresh idea is at the top. */
export async function listPurchases(db: D1Database): Promise<PurchaseRow[]> {
	const result = await db.prepare('SELECT * FROM purchases WHERE deleted_at IS NULL ORDER BY created_at DESC, id').all<PurchaseRow>();
	return result.results;
}

export function getPurchase(db: D1Database, id: string, includeDeleted = false): Promise<PurchaseRow | null> {
	const deleted = includeDeleted ? '' : ' AND deleted_at IS NULL';
	return db.prepare(`SELECT * FROM purchases WHERE id = ?${deleted}`).bind(id).first<PurchaseRow>();
}

export async function insertPurchase(db: D1Database, input: Record<string, Value>): Promise<PurchaseRow> {
	const columns = PURCHASE_COLUMNS.filter((column) => column in input);
	const reviewed = input.rating !== undefined && input.rating !== null;
	const names = ['id', ...columns, ...(reviewed ? ['reviewed_at'] : [])];
	const marks = names.map((name) => (name === 'reviewed_at' ? 'CURRENT_TIMESTAMP' : '?'));
	const row = await db
		.prepare(`INSERT INTO purchases (${names.join(', ')}) VALUES (${marks.join(', ')}) RETURNING *`)
		.bind(crypto.randomUUID(), ...columns.map((column) => toColumn(input[column] as Value)))
		.first<PurchaseRow>();
	if (!row) throw new Error('purchase insert returned no row');
	return row;
}

/**
 * Applies already-merged changes. reviewed_at follows rating: it is stamped the first
 * time a rating lands and cleared when the rating goes, so "reviewed" means rated.
 */
export async function updatePurchase(db: D1Database, current: PurchaseRow, changes: Record<string, Value>): Promise<PurchaseRow | null> {
	const assignments = PURCHASE_COLUMNS.filter((column) => column in changes).map((column) => assign(column, toColumn(changes[column] as Value)));
	// A new or cleared link makes the old picture wrong; the route fetches the new one
	if ('url' in changes && changes.url !== current.url) assignments.push({ sql: 'image_url = NULL', values: [] });
	if ('rating' in changes) {
		if (changes.rating === null) assignments.push({ sql: 'reviewed_at = NULL', values: [] });
		else if (current.reviewed_at === null) assignments.push({ sql: 'reviewed_at = CURRENT_TIMESTAMP', values: [] });
	}
	return updateRow<PurchaseRow>(db, 'purchases', current.id, assignments);
}

export async function deletePurchase(db: D1Database, id: string): Promise<boolean> {
	const result = await db
		.prepare('UPDATE purchases SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL')
		.bind(id)
		.run();
	return result.meta.changes > 0;
}

/** Brings back a soft-deleted purchase, for the undo after a delete. */
export function restorePurchase(db: D1Database, id: string): Promise<PurchaseRow | null> {
	return db
		.prepare('UPDATE purchases SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NOT NULL RETURNING *')
		.bind(id)
		.first<PurchaseRow>();
}

// D1 has no boolean column; worth_it is stored as 0 or 1
function toColumn(value: Value): Value {
	return typeof value === 'boolean' ? (value ? 1 : 0) : value;
}

/**
 * Stores a preview image found after the save. The url guard drops a late answer for a
 * link the owner has since changed, so a slow fetch never puts the wrong picture back.
 */
export async function setPurchaseImage(db: D1Database, id: string, url: string, imageUrl: string | null): Promise<void> {
	await db
		.prepare('UPDATE purchases SET image_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND url = ? AND image_url IS NOT ?')
		.bind(imageUrl, id, url, imageUrl)
		.run();
}
