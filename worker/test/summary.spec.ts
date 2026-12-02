import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_PATH } from '../src/config/api';
import { yearIn } from '../src/db/summary';
import { todayIn } from '../src/lib/repeat';
import { adminHeaders, bearerHeaders, createContact, createProject, createTodo, del, get, resetDatabase } from './helpers';

const SUMMARY = `${API_BASE_PATH}/summary`;

interface SummaryProject {
	id: string;
	name: string;
	kind: string;
	open_count: number;
	waiting_count: number;
	done_count: number;
	spent_year_cents: number;
	overdue_count: number;
	soonest_due: Array<{ id: string; title: string; status: string; due_date: string }>;
}

/** A calendar day offset from today in the worker's own time zone, the rule the server counts overdue by. */
function dayFromToday(offset: number): string {
	const [y, m, d] = todayIn(env.HOME_TZ).split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}

/** Every key at any depth of a JSON value. */
function allKeys(value: unknown): string[] {
	if (Array.isArray(value)) return value.flatMap(allKeys);
	if (value !== null && typeof value === 'object') {
		return Object.entries(value).flatMap(([key, inner]) => [key, ...allKeys(inner)]);
	}
	return [];
}

async function readSummary(headers: HeadersInit = bearerHeaders()): Promise<{ text: string; projects: SummaryProject[] }> {
	const response = await get(SUMMARY, headers);
	expect(response.status).toBe(200);
	const text = await response.text();
	return { text, projects: (JSON.parse(text) as { projects: SummaryProject[] }).projects };
}

describe('GET /api/v1/summary', () => {
	beforeEach(resetDatabase);

	it('returns 200 for the read token with no phone or email keys anywhere', async () => {
		const project = await createProject({ name: 'Example house' });
		const contact = await createContact({ phone: '555-0199', email: 'contractor@example.com' });
		await createTodo(project.id, { contact_id: contact.id, due_date: '2026-12-01' });

		const { text, projects } = await readSummary();
		const keys = allKeys(JSON.parse(text));
		expect(keys).not.toContain('phone');
		expect(keys).not.toContain('email');
		expect(keys.some((key) => /phone|email|contact/i.test(key))).toBe(false);
		expect(text).not.toContain('555-0199');
		expect(text).not.toContain('contractor@example.com');
		expect(projects).toHaveLength(1);
	});

	it('ignores deleted todos in counts and soonest due', async () => {
		const project = await createProject({ name: 'Example house' });
		const kept = await createTodo(project.id, { due_date: '2026-12-05' });
		const gone = await createTodo(project.id, { due_date: '2026-12-01' });
		await del(`${API_BASE_PATH}/todos/${gone.id}`, adminHeaders());

		const { projects } = await readSummary();
		expect(projects[0]).toMatchObject({ open_count: 1 });
		expect(projects[0].soonest_due.map((todo) => todo.id)).toEqual([kept.id]);
	});

	it('counts open, waiting, and done per project', async () => {
		const house = await createProject({ name: 'Example house', kind: 'house' });
		const car = await createProject({ name: 'Example car', kind: 'car' });
		const empty = await createProject({ name: 'Example empty', kind: 'admin' });
		for (const status of ['open', 'open', 'waiting', 'done', 'done', 'done']) await createTodo(house.id, { status });
		await createTodo(car.id, { status: 'waiting' });

		const { projects } = await readSummary();
		const byId = new Map(projects.map((project) => [project.id, project]));
		expect(byId.get(house.id)).toMatchObject({ kind: 'house', open_count: 2, waiting_count: 1, done_count: 3 });
		expect(byId.get(car.id)).toMatchObject({ open_count: 0, waiting_count: 1, done_count: 0 });
		expect(byId.get(empty.id)).toMatchObject({ open_count: 0, waiting_count: 0, done_count: 0, soonest_due: [] });
	});

	it('lists the five soonest-due unfinished todos per project, soonest first', async () => {
		const project = await createProject();
		const dates = ['2026-12-20', '2026-12-05', '2026-12-30', '2026-12-01', '2026-12-10', '2026-12-15', '2026-12-25'];
		for (const due_date of dates) await createTodo(project.id, { title: `Example due ${due_date}`, due_date });
		await createTodo(project.id, { title: 'Example done early', due_date: '2026-11-01', status: 'done' });
		await createTodo(project.id, { title: 'Example no date' });
		await createTodo(project.id, { title: 'Example waiting', due_date: '2026-12-02', status: 'waiting' });

		const { projects } = await readSummary();
		expect(projects[0].soonest_due.map((todo) => todo.due_date)).toEqual([
			'2026-12-01',
			'2026-12-02',
			'2026-12-05',
			'2026-12-10',
			'2026-12-15',
		]);
		expect(Object.keys(projects[0].soonest_due[0]).sort()).toEqual(['due_date', 'id', 'status', 'title']);
	});

	it('counts every overdue todo, not only the five in soonest_due', async () => {
		const project = await createProject();
		for (let i = 1; i <= 7; i++) await createTodo(project.id, { due_date: dayFromToday(-i) });

		const { projects } = await readSummary();
		expect(projects[0].soonest_due).toHaveLength(5);
		expect(projects[0].overdue_count).toBe(7);
	});

	it('does not count a todo due today, a future todo, a done todo, a deleted todo, or one with no date', async () => {
		const project = await createProject();
		await createTodo(project.id, { due_date: dayFromToday(-2) });
		await createTodo(project.id, { status: 'waiting', due_date: dayFromToday(-1) });
		await createTodo(project.id, { due_date: dayFromToday(0) });
		await createTodo(project.id, { due_date: dayFromToday(3) });
		await createTodo(project.id, { due_date: dayFromToday(-5), status: 'done' });
		await createTodo(project.id, {});
		const gone = await createTodo(project.id, { due_date: dayFromToday(-4) });
		await del(`${API_BASE_PATH}/todos/${gone.id}`, adminHeaders());

		const { projects } = await readSummary();
		expect(projects[0].overdue_count).toBe(2);
	});

	it('reports overdue_count 0 for a project with no todos', async () => {
		await createProject();
		expect((await readSummary()).projects[0].overdue_count).toBe(0);
	});

	it('hides archived projects and their todos', async () => {
		const active = await createProject({ name: 'Example active' });
		const archived = await createProject({ name: 'Example archived' });
		await createTodo(active.id, { due_date: '2026-12-01' });
		const hidden = await createTodo(archived.id, { title: 'Example hidden todo', due_date: '2026-11-01' });
		await del(`${API_BASE_PATH}/projects/${archived.id}`, adminHeaders());

		const { text, projects } = await readSummary();
		expect(projects.map((project) => project.id)).toEqual([active.id]);
		expect(text).not.toContain(archived.id);
		expect(text).not.toContain(hidden.id);
		expect(text).not.toContain('Example hidden todo');
	});

	it('carries no notes and no cost', async () => {
		const project = await createProject({ notes: 'Example private project note' });
		await createTodo(project.id, { notes: 'Example private todo note', cost_cents: 99_999, due_date: '2026-12-01' });

		const { text } = await readSummary();
		expect(text).not.toContain('Example private');
		expect(allKeys(JSON.parse(text))).not.toContain('cost_cents');
	});

	it('gives the admin key the same body as the read token', async () => {
		const project = await createProject();
		await createTodo(project.id, { due_date: '2026-12-01' });
		const viaToken = await readSummary();
		const viaAdmin = await readSummary(adminHeaders());
		expect(viaAdmin.text).toBe(viaToken.text);
	});

	it('returns an empty list when there are no projects', async () => {
		const row = await env.DB.prepare('SELECT COUNT(*) AS total FROM projects').first<{ total: number }>();
		expect(row?.total).toBe(0);
		expect((await readSummary()).projects).toEqual([]);
	});

	describe('spent_year_cents', () => {
		const year = Number(todayIn(env.HOME_TZ).slice(0, 4));

		async function finish(id: string, completedAt: string): Promise<void> {
			await env.DB.prepare('UPDATE todos SET completed_at = ? WHERE id = ?').bind(completedAt, id).run();
		}

		it('sums done todos with a cost completed this year and ignores the rest', async () => {
			const project = await createProject();
			const a = await createTodo(project.id, { status: 'done', cost_cents: 1000 });
			const b = await createTodo(project.id, { status: 'done', cost_cents: 2500 });
			const old = await createTodo(project.id, { status: 'done', cost_cents: 7000 });
			const free = await createTodo(project.id, { status: 'done' });
			await createTodo(project.id, { status: 'open', cost_cents: 400 });
			await finish(a.id, `${year}-03-01 12:00:00`);
			await finish(b.id, `${year}-06-15 12:00:00`);
			await finish(old.id, `${year - 1}-06-15 12:00:00`);
			await finish(free.id, `${year}-06-15 12:00:00`);

			const { projects } = await readSummary();
			expect(projects[0].spent_year_cents).toBe(3500);
		});

		it('reads the year boundary in the owner zone, not UTC', () => {
			// 03:00 UTC on 1 Jan 2026 is still 31 Dec 2025 in New York, and already 2026 in Tokyo
			expect(yearIn('America/New_York', '2026-01-01 03:00:00')).toBe(2025);
			expect(yearIn('Asia/Tokyo', '2026-01-01 03:00:00')).toBe(2026);
			expect(yearIn('Asia/Tokyo', '2025-12-31 14:59:59')).toBe(2025);
			expect(yearIn('UTC', 'not a date')).toBeNull();
		});

		it('is zero for a project with no costed done todos', async () => {
			await createProject();
			expect((await readSummary()).projects[0].spent_year_cents).toBe(0);
		});
	});
});
