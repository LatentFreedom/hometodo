import { beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_PATH } from '../src/config/api';
import { buildCalendar, escapeText, foldLine, zonedToUtc, type FeedTodo } from '../src/lib/ical';
import { adminHeaders, createProject, createTodo, del, get, patch, post, resetDatabase } from './helpers';

const SETTINGS = `${API_BASE_PATH}/calendar-feed`;
const ZONE = 'America/Indiana/Indianapolis';

const BASE: FeedTodo = {
	id: 'todo-1',
	title: 'Call the roofer',
	project_name: 'Roof',
	due_date: '2026-12-01',
	due_time: null,
	remind_at: null,
	updated_at: '2026-11-20 10:00:00',
};

async function makeLink(): Promise<string> {
	const response = await post(SETTINGS, {}, adminHeaders());
	expect(response.status).toBe(201);
	return ((await response.json()) as { url: string }).url;
}

function pathOf(url: string): string {
	return new URL(url).pathname;
}

describe('iCalendar text', () => {
	it('writes an all-day event for a date', () => {
		const text = buildCalendar([BASE], ZONE);
		expect(text).toContain('UID:todo-1@home.imnotbot.com\r\n');
		expect(text).toContain('DTSTART;VALUE=DATE:20261201\r\n');
		expect(text).toContain('DTEND;VALUE=DATE:20261202\r\n');
		expect(text).toContain('DTSTAMP:20261120T100000Z\r\n');
		expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
		expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
	});

	it('writes a 30-minute event in UTC for a date with a time, across daylight saving', () => {
		// Indianapolis is UTC-5 in December and UTC-4 in July
		const winter = buildCalendar([{ ...BASE, due_time: '14:30' }], ZONE);
		expect(winter).toContain('DTSTART:20261201T193000Z\r\n');
		expect(winter).toContain('DTEND:20261201T200000Z\r\n');
		const summer = buildCalendar([{ ...BASE, due_date: '2026-07-04', due_time: '09:00' }], ZONE);
		expect(summer).toContain('DTSTART:20260704T130000Z\r\n');
		expect(zonedToUtc('2026-12-31', '23:45', ZONE).toISOString()).toBe('2027-01-01T04:45:00.000Z');
	});

	it('adds an alarm at remind_at', () => {
		const text = buildCalendar([{ ...BASE, remind_at: '2026-11-30T15:00:00Z' }], ZONE);
		expect(text).toContain('BEGIN:VALARM\r\nACTION:DISPLAY\r\n');
		expect(text).toContain('TRIGGER;VALUE=DATE-TIME:20261130T150000Z\r\n');
	});

	it('escapes text and folds long lines', () => {
		expect(escapeText('Paint, prime; then\nback\\up')).toBe('Paint\\, prime\; then\\nback\\\\up');
		const folded = foldLine(`SUMMARY:${'é'.repeat(60)}`);
		for (const line of folded.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
		expect(folded.split('\r\n').slice(1).every((line) => line.startsWith(' '))).toBe(true);
		expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'é'.repeat(60)}`);
	});
});

describe('calendar feed', () => {
	beforeEach(resetDatabase);

	it('the settings routes need the admin key', async () => {
		expect((await get(SETTINGS)).status).toBe(401);
		expect((await post(SETTINGS, {})).status).toBe(401);
	});

	it('returns 404 for a wrong key, and the feed for the right one', async () => {
		expect((await get(`/api/calendar/${'a'.repeat(43)}.ics`)).status).toBe(404);
		const url = await makeLink();
		expect((await get(`/api/calendar/${'a'.repeat(43)}.ics`)).status).toBe(404);
		expect((await get('/api/calendar/short.ics')).status).toBe(404);

		const response = await get(pathOf(url));
		expect(response.status).toBe(200);
		expect(response.headers.get('Content-Type')).toContain('text/calendar');
		expect(response.headers.get('Cache-Control')).toContain('max-age=900');
	});

	it('lists open and waiting dated todos only, with no notes', async () => {
		const project = await createProject({ name: 'House' });
		const open = await createTodo(project.id, { title: 'Clean gutters', due_date: '2026-12-05', notes: 'secret gate code 1234' });
		await createTodo(project.id, { title: 'Undated', notes: '' });
		const done = await createTodo(project.id, { title: 'Done already', due_date: '2026-12-06' });
		await patch(`${API_BASE_PATH}/todos/${done.id}`, { status: 'done' }, adminHeaders());
		const archived = await createProject({ name: 'Old' });
		await createTodo(archived.id, { title: 'In an archived project', due_date: '2026-12-07' });
		await patch(`${API_BASE_PATH}/projects/${archived.id}`, { archived: true }, adminHeaders());

		const text = await (await get(pathOf(await makeLink()))).text();
		expect(text).toContain(`UID:${open.id}@home.imnotbot.com`);
		expect(text).toContain('SUMMARY:Clean gutters');
		expect(text).toContain('CATEGORIES:House');
		expect(text).not.toContain('secret gate code');
		expect(text).not.toContain('Undated');
		expect(text).not.toContain('Done already');
		expect(text).not.toContain('In an archived project');
	});

	it('a new link stops the old one, and delete turns the feed off', async () => {
		const first = await makeLink();
		const second = await makeLink();
		expect(first).not.toBe(second);
		expect((await get(pathOf(first))).status).toBe(404);
		expect((await get(pathOf(second))).status).toBe(200);

		const status = (await (await get(SETTINGS, adminHeaders())).json()) as { feed: { created_at: string } | null };
		expect(status.feed?.created_at).toBeTruthy();
		expect(JSON.stringify(status)).not.toContain('.ics');

		expect((await del(SETTINGS, adminHeaders())).status).toBe(204);
		expect((await get(pathOf(second))).status).toBe(404);
	});
});
