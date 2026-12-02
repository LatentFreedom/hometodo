import { todayIn } from '../lib/repeat';
import type { ProjectKind, TodoStatus } from '../lib/validate';

/**
 * Everything the read token can see comes from these two queries. Each names its
 * columns rather than selecting *, so a contact's phone or email, or any column added
 * later, cannot reach the summary without someone editing this file on purpose.
 * Archived projects, and therefore their todos, are excluded in both, as are deleted todos.
 */

export interface SummaryCountRow {
	id: string;
	name: string;
	kind: ProjectKind;
	open_count: number;
	waiting_count: number;
	done_count: number;
	spent_year_cents: number;
	overdue_count: number;
}

export interface SummaryTodoRow {
	id: string;
	project_id: string;
	title: string;
	status: TodoStatus;
	due_date: string;
}

export const SOONEST_DUE_PER_PROJECT = 5;

/** The calendar year a completed_at stamp (UTC, as SQLite writes it) falls in, in the owner's zone. */
export function yearIn(timeZone: string, completedAt: string): number | null {
	const instant = new Date(`${completedAt.replace(' ', 'T')}Z`);
	if (Number.isNaN(instant.getTime())) return null;
	return Number(todayIn(timeZone, instant).slice(0, 4));
}

export async function readSummary(
	db: D1Database,
	timeZone: string,
): Promise<{ counts: SummaryCountRow[]; soonest: SummaryTodoRow[] }> {
	const today = todayIn(timeZone);
	const [counts, soonest, costed] = await db.batch([
		db.prepare(
			`SELECT p.id, p.name, p.kind,
			        COALESCE(SUM(t.status = 'open'), 0) AS open_count,
			        COALESCE(SUM(t.status = 'waiting'), 0) AS waiting_count,
			        COALESCE(SUM(t.status = 'done'), 0) AS done_count,
			        COALESCE(SUM(t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date < ?), 0) AS overdue_count
			 FROM projects p
			 LEFT JOIN todos t ON t.project_id = p.id AND t.deleted_at IS NULL
			 WHERE p.archived_at IS NULL
			 GROUP BY p.id
			 ORDER BY p.name COLLATE NOCASE, p.id`,
		).bind(today),
		// Soonest due means unfinished work with a due date; a done todo is not due.
		db
			.prepare(
				`SELECT id, project_id, title, status, due_date FROM (
				   SELECT t.id, t.project_id, t.title, t.status, t.due_date,
				          ROW_NUMBER() OVER (PARTITION BY t.project_id ORDER BY t.due_date, t.created_at, t.id) AS position
				   FROM todos t
				   JOIN projects p ON p.id = t.project_id
				   WHERE p.archived_at IS NULL AND t.deleted_at IS NULL AND t.status != 'done' AND t.due_date IS NOT NULL
				 )
				 WHERE position <= ?
				 ORDER BY project_id, position`,
			)
			.bind(SOONEST_DUE_PER_PROJECT),
		// The year is read in the owner's zone, which SQLite cannot do, so the filter runs below.
		db.prepare(
			`SELECT t.project_id, t.cost_cents, t.completed_at
			 FROM todos t
			 JOIN projects p ON p.id = t.project_id
			 WHERE p.archived_at IS NULL AND t.deleted_at IS NULL AND t.status = 'done'
			   AND t.cost_cents IS NOT NULL AND t.completed_at IS NOT NULL`,
		),
	]);
	const thisYear = Number(todayIn(timeZone).slice(0, 4));
	const spent = new Map<string, number>();
	for (const row of (costed?.results ?? []) as Array<{ project_id: string; cost_cents: number; completed_at: string }>) {
		if (yearIn(timeZone, row.completed_at) !== thisYear) continue;
		spent.set(row.project_id, (spent.get(row.project_id) ?? 0) + row.cost_cents);
	}
	return {
		counts: ((counts?.results ?? []) as Array<Omit<SummaryCountRow, 'spent_year_cents'>>).map((row) => ({
			...row,
			spent_year_cents: spent.get(row.id) ?? 0,
		})),
		soonest: (soonest?.results ?? []) as SummaryTodoRow[],
	};
}
