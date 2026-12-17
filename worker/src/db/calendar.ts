import type { FeedTodo } from '../lib/ical';

export interface CalendarFeedRow {
	key_hash: string;
	created_at: string;
}

export function getCalendarFeed(db: D1Database): Promise<CalendarFeedRow | null> {
	return db.prepare('SELECT key_hash, created_at FROM calendar_feed WHERE id = 1').first<CalendarFeedRow>();
}

/** Replaces the one feed row, which stops the old link at once. */
export async function replaceCalendarFeed(db: D1Database, keyHash: string): Promise<CalendarFeedRow> {
	const row = await db
		.prepare('INSERT INTO calendar_feed (id, key_hash, created_at) VALUES (1, ?, CURRENT_TIMESTAMP) ON CONFLICT (id) DO UPDATE SET key_hash = excluded.key_hash, created_at = excluded.created_at RETURNING key_hash, created_at')
		.bind(keyHash)
		.first<CalendarFeedRow>();
	if (!row) throw new Error('calendar feed insert returned no row');
	return row;
}

export async function deleteCalendarFeed(db: D1Database): Promise<void> {
	await db.prepare('DELETE FROM calendar_feed').run();
}

/** Open and waiting todos with a due date, outside deleted rows and archived projects. */
export async function listFeedTodos(db: D1Database): Promise<FeedTodo[]> {
	const result = await db
		.prepare(
			`SELECT t.id, t.title, p.name AS project_name, t.due_date, t.due_time, t.remind_at, t.updated_at
			 FROM todos t JOIN projects p ON p.id = t.project_id
			 WHERE t.status IN ('open', 'waiting') AND t.due_date IS NOT NULL AND t.deleted_at IS NULL AND p.archived_at IS NULL
			 ORDER BY t.due_date, t.due_time, t.id`,
		)
		.all<FeedTodo>();
	return result.results;
}
