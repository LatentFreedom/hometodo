import { Hono, type Context } from 'hono';
import { deletePurchase, getPurchase, insertPurchase, listPurchases, restorePurchase, setPurchaseImage, updatePurchase, type PurchaseRow } from '../db/purchases';
import { fetchPreviewImage } from '../lib/link-preview';
import { badRequest, notFound, readJsonObject } from '../lib/http';
import { parseInput, type Field, type Value } from '../lib/validate';
import type { Env } from '../types/env';

export const purchaseRoutes = new Hono<{ Bindings: Env }>();

const FIELDS: Record<string, Field> = {
	title: { type: 'text', max: 200, required: true },
	url: { type: 'text', max: 2000 },
	category: { type: 'text', max: 40 },
	price_cents: { type: 'cents' },
	paid_cents: { type: 'cents' },
	bought_on: { type: 'date' },
	rating: { type: 'range', min: 1, max: 5, integer: true },
	worth_it: { type: 'boolean', nullable: true },
	review: { type: 'text', max: 4000 },
};

const REVIEW_FIELDS = ['rating', 'worth_it', 'review'] as const;

/**
 * A link is opened from the page, so only http and https pass: a javascript: or data:
 * address would run in the owner's browser on a click.
 */
function checkUrl(input: Record<string, Value>): void {
	const raw = input.url;
	if (typeof raw !== 'string') return;
	let protocol = '';
	try {
		protocol = new URL(raw).protocol;
	} catch {
		// Not a URL at all; refused below
	}
	if (protocol !== 'http:' && protocol !== 'https:') throw badRequest('url must start with http:// or https://', 'url');
}

/**
 * Takes a body that is already valid field by field and applies the rules that span
 * fields, against the row as it will be after the change:
 * clearing bought_on sends the item back to "want", so its review goes with it;
 * a review on an item that was never bought is refused.
 */
function applyStageRules(changes: Record<string, Value>, current: Partial<PurchaseRow>): Record<string, Value> {
	const merged = { ...changes };
	const boughtOn = 'bought_on' in merged ? merged.bought_on : (current.bought_on ?? null);
	if (boughtOn === null) {
		const reviewSent = REVIEW_FIELDS.find((field) => merged[field] !== undefined && merged[field] !== null);
		if (reviewSent) throw badRequest(`Set bought_on before ${reviewSent}: only a bought item can be reviewed`, reviewSent);
		if ('bought_on' in merged) for (const field of REVIEW_FIELDS) merged[field] = null;
	}
	return merged;
}

/** Looks up the link's picture after the reply goes out, so a slow shop never slows a save. */
function previewLater(c: Context<{ Bindings: Env }>, purchase: PurchaseRow): void {
	const url = purchase.url;
	if (!url || c.env.LINK_PREVIEW === 'off') return;
	c.executionCtx.waitUntil(
		fetchPreviewImage(url)
			.then((imageUrl) => setPurchaseImage(c.env.DB, purchase.id, url, imageUrl))
			.catch((error: unknown) => console.error('[purchases] link preview failed', error)),
	);
}

purchaseRoutes.get('/', async (c) => c.json({ purchases: await listPurchases(c.env.DB) }));

purchaseRoutes.post('/', async (c) => {
	const input = parseInput(await readJsonObject(c), FIELDS, 'create');
	checkUrl(input);
	const purchase = await insertPurchase(c.env.DB, applyStageRules(input, {}));
	previewLater(c, purchase);
	return c.json({ purchase }, 201);
});

purchaseRoutes.get('/:id', async (c) => {
	const purchase = await getPurchase(c.env.DB, c.req.param('id'));
	if (!purchase) throw notFound('Purchase');
	return c.json({ purchase });
});

purchaseRoutes.patch('/:id', async (c) => {
	const changes = parseInput(await readJsonObject(c), FIELDS, 'update');
	checkUrl(changes);
	const current = await getPurchase(c.env.DB, c.req.param('id'));
	if (!current) throw notFound('Purchase');
	const purchase = await updatePurchase(c.env.DB, current, applyStageRules(changes, current));
	if (!purchase) throw notFound('Purchase');
	if ('url' in changes && changes.url !== current.url) previewLater(c, purchase);
	return c.json({ purchase });
});

/** Soft delete, so the page can offer an undo. */
purchaseRoutes.delete('/:id', async (c) => {
	if (!(await deletePurchase(c.env.DB, c.req.param('id')))) throw notFound('Purchase');
	return c.body(null, 204);
});

purchaseRoutes.post('/:id/restore', async (c) => {
	const purchase = await restorePurchase(c.env.DB, c.req.param('id'));
	if (!purchase) throw notFound('Deleted purchase');
	return c.json({ purchase });
});
