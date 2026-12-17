import { beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_PATH } from '../src/config/api';
import { adminHeaders, bearerHeaders, del, get, patch, post, resetDatabase } from './helpers';

const PURCHASES = `${API_BASE_PATH}/purchases`;

interface Purchase {
	id: string;
	title: string;
	url: string | null;
	bought_on: string | null;
	rating: number | null;
	worth_it: number | null;
	review: string | null;
	reviewed_at: string | null;
	deleted_at: string | null;
	[key: string]: unknown;
}

const DESK = { title: 'Standing desk', url: 'https://shop.example.com/desk', price_cents: 34900 };

async function createPurchase(body: Record<string, unknown> = {}): Promise<Purchase> {
	const response = await post(PURCHASES, { ...DESK, ...body }, adminHeaders());
	expect(response.status).toBe(201);
	return ((await response.json()) as { purchase: Purchase }).purchase;
}

async function change(id: string, body: Record<string, unknown>): Promise<Response> {
	return patch(`${PURCHASES}/${id}`, body, adminHeaders());
}

async function read(response: Response): Promise<Purchase> {
	return ((await response.json()) as { purchase: Purchase }).purchase;
}

async function listPurchases(): Promise<Purchase[]> {
	return ((await (await get(PURCHASES, adminHeaders())).json()) as { purchases: Purchase[] }).purchases;
}

describe('purchases API', () => {
	beforeEach(resetDatabase);

	it('needs the admin key: 401 with none, 403 for the read token', async () => {
		expect((await get(PURCHASES)).status).toBe(401);
		expect((await post(PURCHASES, DESK)).status).toBe(401);
		expect((await get(PURCHASES, bearerHeaders())).status).toBe(403);
	});

	it('creates a wanted item with no review', async () => {
		const purchase = await createPurchase();
		expect(purchase).toMatchObject({ ...DESK, image_url: null, bought_on: null, rating: null, reviewed_at: null, deleted_at: null });
		expect((await listPurchases()).map((row) => row.id)).toEqual([purchase.id]);
	});

	it('moves want -> bought -> reviewed, and stamps reviewed_at once', async () => {
		const purchase = await createPurchase();
		const bought = await read(await change(purchase.id, { bought_on: '2026-11-10', paid_cents: 31999 }));
		expect(bought).toMatchObject({ bought_on: '2026-11-10', paid_cents: 31999, reviewed_at: null });

		const reviewed = await read(await change(purchase.id, { rating: 4, worth_it: true, review: 'Solid, a bit wobbly at full height.' }));
		expect(reviewed).toMatchObject({ rating: 4, worth_it: 1, review: 'Solid, a bit wobbly at full height.' });
		expect(reviewed.reviewed_at).not.toBeNull();

		const edited = await read(await change(purchase.id, { rating: 3 }));
		expect(edited.reviewed_at).toBe(reviewed.reviewed_at);

		const unrated = await read(await change(purchase.id, { rating: null }));
		expect(unrated.reviewed_at).toBeNull();
	});

	it('refuses a review on an item that was never bought', async () => {
		const purchase = await createPurchase();
		for (const body of [{ rating: 5 }, { worth_it: false }, { review: 'Great' }]) {
			const response = await change(purchase.id, body);
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({ field: Object.keys(body)[0] });
		}
		expect((await post(PURCHASES, { ...DESK, rating: 4 }, adminHeaders())).status).toBe(400);
		// Bought and reviewed in one body is fine
		expect(await createPurchase({ bought_on: '2026-01-02', rating: 2, worth_it: false })).toMatchObject({ rating: 2, worth_it: 0 });
	});

	it('clearing bought_on sends the item back to want and drops its review', async () => {
		const purchase = await createPurchase({ bought_on: '2026-10-01', rating: 5, worth_it: true, review: 'Love it' });
		const back = await read(await change(purchase.id, { bought_on: null }));
		expect(back).toMatchObject({ bought_on: null, rating: null, worth_it: null, review: null, reviewed_at: null });
	});

	it('refuses a link that is not http or https, and bad fields', async () => {
		const bad: [Record<string, unknown>, string][] = [
			[{ url: 'javascript:alert(1)' }, 'url'],
			[{ url: 'ftp://example.com/file' }, 'url'],
			[{ url: 'not a link' }, 'url'],
			[{ rating: 6 }, 'rating'],
			[{ rating: 0 }, 'rating'],
			[{ price_cents: -1 }, 'price_cents'],
			[{ bought_on: '2026-02-30' }, 'bought_on'],
			[{ title: '' }, 'title'],
			[{ image_url: 'https://example.com/a.png' }, 'image_url'],
		];
		for (const [body, field] of bad) {
			const response = await post(PURCHASES, { ...DESK, ...body }, adminHeaders());
			expect(response.status, JSON.stringify(body)).toBe(400);
			expect(await response.json()).toMatchObject({ field });
		}
		expect(await createPurchase({ url: 'http://example.com/x' })).toMatchObject({ url: 'http://example.com/x' });
	});

	it('soft deletes, hides the item, and restores it for undo', async () => {
		const purchase = await createPurchase();
		expect((await del(`${PURCHASES}/${purchase.id}`, adminHeaders())).status).toBe(204);
		expect(await listPurchases()).toEqual([]);
		expect((await get(`${PURCHASES}/${purchase.id}`, adminHeaders())).status).toBe(404);
		expect((await change(purchase.id, { title: 'x' })).status).toBe(404);

		const restored = await post(`${PURCHASES}/${purchase.id}/restore`, {}, adminHeaders());
		expect(restored.status).toBe(200);
		expect((await read(restored)).deleted_at).toBeNull();
		expect((await post(`${PURCHASES}/${purchase.id}/restore`, {}, adminHeaders())).status).toBe(404);
	});
});

describe('purchase link pictures', () => {
	beforeEach(resetDatabase);

	it('a save with a link still answers 201 with image_url null while previews are off', async () => {
		const purchase = await createPurchase({ url: 'https://shop.example.com/fails' });
		expect(purchase.image_url).toBeNull();
	});

	it('changing the link clears the old picture', async () => {
		const purchase = await createPurchase();
		const { env } = await import('cloudflare:test');
		await env.DB.prepare('UPDATE purchases SET image_url = ? WHERE id = ?').bind('https://cdn.example.com/old.jpg', purchase.id).run();
		expect((await read(await change(purchase.id, { title: 'Desk, renamed' }))).image_url).toBe('https://cdn.example.com/old.jpg');
		expect((await read(await change(purchase.id, { url: 'https://other.example.com/desk' }))).image_url).toBeNull();
	});

	it('stores a category, trims it, and clears it with an empty string', async () => {
		const purchase = await createPurchase({ category: '  Gear ' });
		expect(purchase.category).toBe('Gear');
		expect((await read(await change(purchase.id, { category: 'Home' }))).category).toBe('Home');
		expect((await read(await change(purchase.id, { category: '' }))).category).toBeNull();
		expect((await change(purchase.id, { category: 'x'.repeat(41) })).status).toBe(400);
	});
});
