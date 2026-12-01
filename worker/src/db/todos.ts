import type { CursorPosition } from '../lib/cursor';
import type { PlaceTrigger, RepeatMode, RepeatUnit, TodoSource, TodoStatus, Value } from '../lib/validate';
import { assign, updateRow, type Assignment } from './update';

export interface TodoRow {
	id: string;
	project_id: string;
	title: string;
	notes: string | null;
	status: TodoStatus;
	due_date: string | null;
	// "HH:MM" in the owner's local time; null means a date-only todo
	due_time: string | null;
	cost_cents: number | null;
	contact_id: string | null;
	source: TodoSource;
	external_id: string | null;
	completed_at: string | null;
	created_at: string;
	updated_at: string;
	deleted_at: string | null;
	repeat_mode: RepeatMode | null;
	repeat_every: number | null;
	repeat_unit: RepeatUnit | null;
	recurs_from_id: string | null;
	// UTC ISO date-time; null means the reminder falls back to due_date
	remind_at: string | null;
	// A saved place to remind at, on arrival or departure; both null together
	place_id: string | null;
	place_trigger: PlaceTrigger | null;
}

export interface TodoInsert {
	// A replica may bring its own UUID so both sides share one id from the first sync
	id?: string;
	project_id: string;
	title: string;
	notes: string | null;
	status: TodoStatus;
	due_date: string | null;
	cost_cents: number | null;
	contact_id: string | null;
	source: TodoSource;
	external_id: string | null;
	repeat_mode: RepeatMode | null;
	repeat_every: number | null;
	repeat_unit: RepeatUnit | null;
	recurs_from_id?: string | null;
	remind_at?: string | null;
	due_time?: string | null;
	place_id?: string | null;
	place_trigger?: PlaceTrigger | null;
}

export interface TodoFilter {
	projectId: string | null;
	status: TodoStatus | null;
	contactId: string | null;
	// Text to find in the title or notes, matched case-insensitively
	search: string | null;
	includeArchived: boolean;
	// Deleted rows and an updated_at floor exist for the sync pull; normal reads use neither
	includeDeleted: boolean;
	updatedSince: string | null;
	after: CursorPosition | null;
	limit: number;
}

// Fields a PATCH may change. source and external_id are provenance from an import and
// are fixed at create time, which also keeps their uniqueness a create-only check.
export const TODO_UPDATE_COLUMNS = [
	'project_id',
	'title',
	'notes',
	'status',
	'due_date',
	'due_time',
	'cost_cents',
	'contact_id',
	'repeat_mode',
	'repeat_every',
	'repeat_unit',
	'remind_at',
	'place_id',
	'place_trigger',
] as const;

/** Rows in a stable order, one more than asked for, so the caller can tell if a next page exists. */
export async function listTodos(db: D1Database, filter: TodoFilter): Promise<TodoRow[]> {
	const conditions: string[] = [];
	const values: Value[] = [];
	if (filter.projectId !== null) {
		conditions.push('t.project_id = ?');
		values.push(filter.projectId);
	}
	if (filter.status !== null) {
		conditions.push('t.status = ?');
		values.push(filter.status);
	}
	if (filter.contactId !== null) {
		conditions.push('t.contact_id = ?');
		values.push(filter.contactId);
	}
	if (filter.search !== null) {
		// The text is a literal, so % and _ typed by the user must not act as wildcards
		const pattern = `%${filter.search.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
		conditions.push("(t.title LIKE ? ESCAPE '\\' OR t.notes LIKE ? ESCAPE '\\')");
		values.push(pattern, pattern);
	}
	if (!filter.includeArchived) conditions.push('p.archived_at IS NULL');
	if (!filter.includeDeleted) conditions.push('t.deleted_at IS NULL');
	// Inclusive, because updated_at has one-second precision: a row changed in the same
	// second as the caller's floor must not be skipped. Callers upsert, so a repeat is harmless.
	if (filter.updatedSince !== null) {
		conditions.push('t.updated_at >= ?');
		values.push(filter.updatedSince);
	}
	if (filter.after !== null) {
		conditions.push('(t.created_at > ? OR (t.created_at = ? AND t.id > ?))');
		values.push(filter.after.createdAt, filter.after.createdAt, filter.after.id);
	}

	const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
	const result = await db
		.prepare(`SELECT t.* FROM todos t JOIN projects p ON p.id = t.project_id ${where} ORDER BY t.created_at, t.id LIMIT ?`)
		.bind(...values, filter.limit + 1)
		.all<TodoRow>();
	return result.results;
}

/** A deleted todo reads as absent unless the caller asks for it. */
export function getTodo(db: D1Database, id: string, includeDeleted = false): Promise<TodoRow | null> {
	const deleted = includeDeleted ? '' : ' AND deleted_at IS NULL';
	return db.prepare(`SELECT * FROM todos WHERE id = ?${deleted}`).bind(id).first<TodoRow>();
}

export async function todoIdTaken(db: D1Database, id: string): Promise<boolean> {
	const row = await db.prepare('SELECT 1 AS hit FROM todos WHERE id = ?').bind(id).first<{ hit: number }>();
	return row !== null;
}

export async function externalIdTaken(db: D1Database, source: TodoSource, externalId: string): Promise<boolean> {
	const row = await db
		.prepare('SELECT 1 AS hit FROM todos WHERE source = ? AND external_id = ?')
		.bind(source, externalId)
		.first<{ hit: number }>();
	return row !== null;
}

/** A todo created as done is stamped at once, the same as one moved to done later. */
export async function insertTodo(db: D1Database, input: TodoInsert): Promise<TodoRow> {
	const row = await db
		.prepare(
			`INSERT INTO todos (id, project_id, title, notes, status, due_date, cost_cents, contact_id, source, external_id,
			   repeat_mode, repeat_every, repeat_unit, recurs_from_id, remind_at, due_time, place_id, place_trigger, completed_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'done' THEN CURRENT_TIMESTAMP END)
			 RETURNING *`,
		)
		.bind(
			input.id ?? crypto.randomUUID(),
			input.project_id,
			input.title,
			input.notes,
			input.status,
			input.due_date,
			input.cost_cents,
			input.contact_id,
			input.source,
			input.external_id,
			input.repeat_mode,
			input.repeat_every,
			input.repeat_unit,
			input.recurs_from_id ?? null,
			input.remind_at ?? null,
			input.due_time ?? null,
			input.place_id ?? null,
			input.place_trigger ?? null,
			input.status,
		)
		.first<TodoRow>();
	if (!row) throw new Error('todo insert returned no row');
	return row;
}

/**
 * The open todo that follows a finished repeating one. INSERT OR IGNORE against the
 * unique recurs_from_id index means a todo gets at most one successor, so finishing it a
 * second time (or two clients finishing it at once) returns null instead of a duplicate.
 * remind_at is not copied: a time picked for one occurrence means nothing for the next,
 * so the new todo's reminder falls back to its own due date. due_time is copied, because
 * an hour such as "bins out by 07:00" belongs to the rule, not to one occurrence; the
 * same holds for a place reminder.
 */
export async function insertNextOccurrence(db: D1Database, finished: TodoRow, dueDate: string): Promise<TodoRow | null> {
	return db
		.prepare(
			`INSERT OR IGNORE INTO todos (id, project_id, title, notes, status, due_date, due_time, cost_cents, contact_id, source,
			   repeat_mode, repeat_every, repeat_unit, recurs_from_id, place_id, place_trigger)
			 VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?, 'manual', ?, ?, ?, ?, ?, ?)
			 RETURNING *`,
		)
		.bind(
			crypto.randomUUID(),
			finished.project_id,
			finished.title,
			finished.notes,
			dueDate,
			finished.due_time,
			finished.cost_cents,
			finished.contact_id,
			finished.repeat_mode,
			finished.repeat_every,
			finished.repeat_unit,
			finished.id,
			finished.place_id,
			finished.place_trigger,
		)
		.first<TodoRow>();
}

/**
 * Status moves freely between open, waiting, and done. Moving to done stamps
 * completed_at, and a todo that is already done keeps its first stamp; moving away
 * from done clears it, so completed_at is never set on unfinished work.
 */
export function updateTodo(db: D1Database, id: string, changes: Record<string, Value>): Promise<TodoRow | null> {
	const assignments: Assignment[] = TODO_UPDATE_COLUMNS.filter((column) => column in changes).map((column) =>
		assign(column, changes[column]),
	);
	if ('status' in changes) {
		assignments.push({
			sql: "completed_at = CASE WHEN ? = 'done' THEN COALESCE(completed_at, CURRENT_TIMESTAMP) END",
			values: [changes.status],
		});
	}
	return updateRow<TodoRow>(db, 'todos', id, assignments);
}

/**
 * Soft delete: the row stays, stamped, so a replica sees the delete on its next pull.
 * recurs_from_id is released, because the unique index would otherwise let a deleted
 * successor block the next one: undoing a "done" deletes the successor it made, and
 * finishing the todo again must make a fresh one.
 */
export async function deleteTodo(db: D1Database, id: string): Promise<boolean> {
	const result = await db
		.prepare(
			'UPDATE todos SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP, recurs_from_id = NULL WHERE id = ? AND deleted_at IS NULL',
		)
		.bind(id)
		.run();
	return result.meta.changes > 0;
}
