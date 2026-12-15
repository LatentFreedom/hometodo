// One-time import of goals from a JSON list into D1, as SQL on stdout.
// Usage: node scripts/goals-import.mjs goals.json > goals.sql
//        npx wrangler d1 execute hometodo-db --remote --file goals.sql   (from worker/)
// Each item: { year, category, title, notes?, done?, sort_order?, done_at? }.
// Written as SQL rather than API calls because the admin key stays with the owner.
// Every insert skips a goal whose year, category and title already exist, so a
// second run adds nothing.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const file = process.argv[2];
if (!file) {
	console.error('usage: node scripts/goals-import.mjs <goals.json>');
	process.exit(2);
}

const quote = (value) => (value === null || value === undefined || value === '' ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`);
const items = JSON.parse(readFileSync(file, 'utf8'));

for (const item of items) {
	const year = Number(item.year);
	if (!Number.isInteger(year) || !item.category || !item.title) throw new Error(`bad item: ${JSON.stringify(item)}`);
	const done = item.done ? 1 : 0;
	const doneAt = done ? quote(item.done_at) : 'NULL';
	console.log(
		`INSERT INTO goals (id, year, category, title, notes, done, done_at, sort_order) SELECT ${quote(randomUUID())}, ${year}, ${quote(item.category)}, ${quote(item.title)}, ${quote(item.notes)}, ${done}, ${doneAt}, ${Number(item.sort_order) || 0} WHERE NOT EXISTS (SELECT 1 FROM goals WHERE year = ${year} AND category = ${quote(item.category)} AND title = ${quote(item.title)} AND deleted_at IS NULL);`,
	);
}
