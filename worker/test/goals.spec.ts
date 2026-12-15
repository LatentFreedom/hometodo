import { beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_PATH } from '../src/config/api';
import { adminHeaders, bearerHeaders, del, get, patch, post, resetDatabase } from './helpers';

const GOALS = `${API_BASE_PATH}/goals`;

interface Goal {
	id: string;
	year: number;
	category: string;
	title: string;
	notes: string | null;
	done: number;
	done_at: string | null;
	[key: string]: unknown;
}

interface GoalList {
	year: number;
	years: number[];
	goals: Goal[];
}

const RUN = { year: 2026, category: 'Health & Fitness', title: 'Run a half marathon' };

async function createGoal(body: Record<string, unknown> = {}): Promise<Goal> {
	const response = await post(GOALS, { ...RUN, ...body }, adminHeaders());
	expect(response.status).toBe(201);
	return ((await response.json()) as { goal: Goal }).goal;
}

async function list(query = ''): Promise<GoalList> {
	const response = await get(`${GOALS}${query}`, adminHeaders());
	expect(response.status).toBe(200);
	return (await response.json()) as GoalList;
}

async function change(id: string, body: Record<string, unknown>): Promise<Goal> {
	const response = await patch(`${GOALS}/${id}`, body, adminHeaders());
	expect(response.status).toBe(200);
	return ((await response.json()) as { goal: Goal }).goal;
}

describe('goals API', () => {
	beforeEach(resetDatabase);

	it('needs the admin key: 401 with none, 403 for the read token', async () => {
		expect((await get(GOALS)).status).toBe(401);
		expect((await post(GOALS, RUN)).status).toBe(401);
		expect((await get(GOALS, bearerHeaders())).status).toBe(403);
	});

	it('lists one year grouped by category, with every year that has goals', async () => {
		const cook = await createGoal({ category: 'Cooking', title: 'Bake bread' });
		const run = await createGoal();
		await createGoal({ year: 2025, title: 'Old goal' });
		const body = await list('?year=2026');
		expect(body.year).toBe(2026);
		expect(body.years).toEqual([2026, 2025]);
		expect(body.goals.map((goal) => goal.id)).toEqual([cook.id, run.id]);
	});

	it('refuses a goal without a year, category, or title', async () => {
		for (const field of ['year', 'category', 'title']) {
			const body: Record<string, unknown> = { ...RUN };
			delete body[field];
			const response = await post(GOALS, body, adminHeaders());
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({ field });
		}
		expect((await get(`${GOALS}?year=1999`, adminHeaders())).status).toBe(400);
	});

	it('stamps done_at when a goal is done and clears it when reopened', async () => {
		const goal = await createGoal();
		expect(goal).toMatchObject({ done: 0, done_at: null });
		const done = await change(goal.id, { done: true });
		expect(done.done).toBe(1);
		expect(done.done_at).not.toBeNull();
		expect((await change(goal.id, { notes: 'Signed up' })).done_at).toBe(done.done_at);
		expect(await change(goal.id, { done: false })).toMatchObject({ done: 0, done_at: null });
	});

	it('deletes softly and restores for the undo', async () => {
		const goal = await createGoal();
		expect((await del(`${GOALS}/${goal.id}`, adminHeaders())).status).toBe(204);
		expect((await list('?year=2026')).goals).toEqual([]);
		expect((await post(`${GOALS}/${goal.id}/restore`, {}, adminHeaders())).status).toBe(200);
		expect((await list('?year=2026')).goals.map((row) => row.id)).toEqual([goal.id]);
		expect((await del(`${GOALS}/missing`, adminHeaders())).status).toBe(404);
	});
});
