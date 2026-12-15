import type { Value } from '../lib/validate';
import { assign, updateRow } from './update';

export interface GoalRow {
	id: string;
	year: number;
	category: string;
	title: string;
	notes: string | null;
	done: number;
	done_at: string | null;
	sort_order: number;
	created_at: string;
	updated_at: string;
	deleted_at: string | null;
}

/** Columns a caller may set. done_at is the Worker's to fill, from done. */
export const GOAL_COLUMNS = ['year', 'category', 'title', 'notes', 'done', 'sort_order'] as const;

/** One year is a few dozen goals, so the page gets them all, already in display order. */
export async function listGoals(db: D1Database, year: number): Promise<GoalRow[]> {
	const result = await db
		.prepare('SELECT * FROM goals WHERE year = ? AND deleted_at IS NULL ORDER BY category COLLATE NOCASE, sort_order, created_at, id')
		.bind(year)
		.all<GoalRow>();
	return result.results;
}

/** Every year that has a goal, newest first, for the year picker. */
export async function listGoalYears(db: D1Database): Promise<number[]> {
	const result = await db.prepare('SELECT DISTINCT year FROM goals WHERE deleted_at IS NULL ORDER BY year DESC').all<{ year: number }>();
	return result.results.map((row) => row.year);
}

export function getGoal(db: D1Database, id: string): Promise<GoalRow | null> {
	return db.prepare('SELECT * FROM goals WHERE id = ? AND deleted_at IS NULL').bind(id).first<GoalRow>();
}

export async function insertGoal(db: D1Database, input: Record<string, Value>): Promise<GoalRow> {
	const columns = GOAL_COLUMNS.filter((column) => column in input);
	const done = input.done === true;
	const names = ['id', ...columns, ...(done ? ['done_at'] : [])];
	const marks = names.map((name) => (name === 'done_at' ? 'CURRENT_TIMESTAMP' : '?'));
	const row = await db
		.prepare(`INSERT INTO goals (${names.join(', ')}) VALUES (${marks.join(', ')}) RETURNING *`)
		.bind(crypto.randomUUID(), ...columns.map((column) => toColumn(input[column] as Value)))
		.first<GoalRow>();
	if (!row) throw new Error('goal insert returned no row');
	return row;
}

/** done_at follows done: stamped when a goal is first marked done, cleared when it is reopened. */
export function updateGoal(db: D1Database, current: GoalRow, changes: Record<string, Value>): Promise<GoalRow | null> {
	const assignments = GOAL_COLUMNS.filter((column) => column in changes).map((column) => assign(column, toColumn(changes[column] as Value)));
	if ('done' in changes) {
		if (changes.done !== true) assignments.push({ sql: 'done_at = NULL', values: [] });
		else if (current.done_at === null) assignments.push({ sql: 'done_at = CURRENT_TIMESTAMP', values: [] });
	}
	return updateRow<GoalRow>(db, 'goals', current.id, assignments);
}

export async function deleteGoal(db: D1Database, id: string): Promise<boolean> {
	const result = await db
		.prepare('UPDATE goals SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL')
		.bind(id)
		.run();
	return result.meta.changes > 0;
}

/** Brings back a soft-deleted goal, for the undo after a delete. */
export function restoreGoal(db: D1Database, id: string): Promise<GoalRow | null> {
	return db
		.prepare('UPDATE goals SET deleted_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NOT NULL RETURNING *')
		.bind(id)
		.first<GoalRow>();
}

// D1 has no boolean column; done is stored as 0 or 1
function toColumn(value: Value): Value {
	return typeof value === 'boolean' ? (value ? 1 : 0) : value;
}
