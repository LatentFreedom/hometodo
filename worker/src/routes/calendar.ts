import { Hono } from 'hono';
import { deleteCalendarFeed, getCalendarFeed, listFeedTodos, replaceCalendarFeed } from '../db/calendar';
import { buildCalendar } from '../lib/ical';
import type { Env } from '../types/env';

/**
 * The private calendar feed. The feed itself sits outside the admin gate, at
 * /api/calendar/<key>.ics, because a calendar app cannot send a header; the key in
 * the address is the credential and opens this feed and nothing else.
 */

export const CALENDAR_FEED_PATH = '/api/calendar';
const KEY_BYTES = 32;
const KEY_PATTERN = /^([A-Za-z0-9_-]{43})\.ics$/;
// Apple and Google decide how often they read; this only stops a burst of reads
const FEED_MAX_AGE_SECONDS = 900;

async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function newKey(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function feedUrl(requestUrl: string, key: string): string {
	return `${new URL(requestUrl).origin}${CALENDAR_FEED_PATH}/${key}.ics`;
}

// The same 404 as any unknown path, so a guess cannot tell that a feed exists
const notFound = { error: 'NOT_FOUND', message: 'Endpoint not found' } as const;

export const calendarFeedRoutes = new Hono<{ Bindings: Env }>();

calendarFeedRoutes.get('/:file', async (c) => {
	const match = KEY_PATTERN.exec(c.req.param('file'));
	if (!match?.[1]) return c.json(notFound, 404);
	const feed = await getCalendarFeed(c.env.DB);
	// Both sides are fixed-length hashes, so comparing them leaks nothing about the key
	if (!feed || feed.key_hash !== (await sha256Hex(match[1]))) return c.json(notFound, 404);
	const body = buildCalendar(await listFeedTodos(c.env.DB), c.env.HOME_TZ);
	return c.body(body, 200, {
		'Content-Type': 'text/calendar; charset=utf-8',
		'Cache-Control': `private, max-age=${FEED_MAX_AGE_SECONDS}`,
	});
});

/** Admin routes, behind the gate: whether a link exists, make a new one, turn it off. */
export const calendarSettingsRoutes = new Hono<{ Bindings: Env }>();

calendarSettingsRoutes.get('/', async (c) => {
	const feed = await getCalendarFeed(c.env.DB);
	return c.json({ feed: feed ? { created_at: feed.created_at } : null });
});

// The link is shown only here, once: only its hash is stored
calendarSettingsRoutes.post('/', async (c) => {
	const key = newKey();
	const feed = await replaceCalendarFeed(c.env.DB, await sha256Hex(key));
	return c.json({ feed: { created_at: feed.created_at }, url: feedUrl(c.req.url, key) }, 201);
});

calendarSettingsRoutes.delete('/', async (c) => {
	await deleteCalendarFeed(c.env.DB);
	return c.body(null, 204);
});
