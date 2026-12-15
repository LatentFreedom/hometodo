import { Hono } from 'hono';
import { deleteGoal, getGoal, insertGoal, listGoalYears, listGoals, restoreGoal, updateGoal } from '../db/goals';
import { badRequest, notFound, readJsonObject } from '../lib/http';
import { parseInput, type Field } from '../lib/validate';
import type { Env } from '../types/env';

export const goalRoutes = new Hono<{ Bindings: Env }>();

const FIELDS: Record<string, Field> = {
	year: { type: 'range', min: 2000, max: 2100, integer: true, required: true },
	category: { type: 'text', max: 60, required: true },
	title: { type: 'text', max: 200, required: true },
	notes: { type: 'text', max: 4000 },
	done: { type: 'boolean' },
	sort_order: { type: 'range', min: 0, max: 100000, integer: true },
};

/** ?year= picks the year; without it the page opens on the current year. */
function readYear(raw: string | undefined): number {
	if (raw === undefined || raw === '') return new Date().getUTCFullYear();
	const year = Number(raw);
	if (!Number.isInteger(year) || year < 2000 || year > 2100) throw badRequest('year must be a whole number from 2000 to 2100', 'year');
	return year;
}

goalRoutes.get('/', async (c) => {
	const year = readYear(c.req.query('year'));
	const [goals, years] = await Promise.all([listGoals(c.env.DB, year), listGoalYears(c.env.DB)]);
	return c.json({ year, years, goals });
});

goalRoutes.post('/', async (c) => {
	const input = parseInput(await readJsonObject(c), FIELDS, 'create');
	return c.json({ goal: await insertGoal(c.env.DB, input) }, 201);
});

goalRoutes.patch('/:id', async (c) => {
	const changes = parseInput(await readJsonObject(c), FIELDS, 'update');
	const current = await getGoal(c.env.DB, c.req.param('id'));
	if (!current) throw notFound('Goal');
	const goal = await updateGoal(c.env.DB, current, changes);
	if (!goal) throw notFound('Goal');
	return c.json({ goal });
});

/** Soft delete, so the page can offer an undo. */
goalRoutes.delete('/:id', async (c) => {
	if (!(await deleteGoal(c.env.DB, c.req.param('id')))) throw notFound('Goal');
	return c.body(null, 204);
});

goalRoutes.post('/:id/restore', async (c) => {
	const goal = await restoreGoal(c.env.DB, c.req.param('id'));
	if (!goal) throw notFound('Deleted goal');
	return c.json({ goal });
});
