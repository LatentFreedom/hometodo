/**
 * The iCalendar text (RFC 5545) for the private calendar feed.
 * Timed events are written in UTC (a trailing Z) instead of with a TZID and a
 * VTIMEZONE block: every calendar app shows a UTC time in its own zone, and the
 * Worker would otherwise have to write the zone's daylight-saving rules by hand.
 */

export interface FeedTodo {
	id: string;
	title: string;
	project_name: string;
	due_date: string;
	due_time: string | null;
	remind_at: string | null;
	updated_at: string;
}

export const FEED_DOMAIN = 'home.imnotbot.com';
const TIMED_EVENT_MINUTES = 30;
const MAX_LINE_OCTETS = 75;

/** Escapes a TEXT value: backslash, semicolon, comma, and line breaks. */
export function escapeText(value: string): string {
	return value.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Folds a content line at 75 octets, never inside a UTF-8 character. */
export function foldLine(line: string): string {
	const encoder = new TextEncoder();
	const parts: string[] = [];
	let current = '';
	let size = 0;
	for (const char of line) {
		const charSize = encoder.encode(char).length;
		// Continuation lines start with a space, which counts toward their 75
		const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
		if (size + charSize > limit) {
			parts.push(current);
			current = '';
			size = 0;
		}
		current += char;
		size += charSize;
	}
	parts.push(current);
	return parts.join('\r\n ');
}

/** "2026-12-01" -> "20261201" */
function basicDate(day: string): string {
	return day.replace(/-/g, '');
}

/** A Date as "20261201T140000Z". */
function utcStamp(date: Date): string {
	return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** "2026-12-01 14:00:00" (SQLite, UTC) -> a Date. */
function sqliteUtc(value: string): Date {
	return new Date(`${value.replace(' ', 'T')}Z`);
}

/**
 * The UTC instant of a wall-clock time in a zone. It guesses with the zone's offset at
 * that time, then corrects once, which settles every time except one inside a
 * daylight-saving gap (that one lands an hour later, as most calendars do).
 */
export function zonedToUtc(day: string, time: string, timeZone: string): Date {
	const [year, month, date] = day.split('-').map(Number);
	const [hour, minute] = time.split(':').map(Number);
	const wall = Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1, hour ?? 0, minute ?? 0);
	const offsetAt = (instant: number): number => {
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone,
			hourCycle: 'h23',
			year: 'numeric',
			month: 'numeric',
			day: 'numeric',
			hour: 'numeric',
			minute: 'numeric',
		}).formatToParts(new Date(instant));
		const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
		return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - instant;
	};
	let guess = wall - offsetAt(wall);
	guess = wall - offsetAt(guess);
	return new Date(guess);
}

function nextDay(day: string): string {
	const [year, month, date] = day.split('-').map(Number);
	return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + 1)).toISOString().slice(0, 10);
}

function eventLines(todo: FeedTodo, timeZone: string): string[] {
	const lines = ['BEGIN:VEVENT', `UID:${todo.id}@${FEED_DOMAIN}`, `DTSTAMP:${utcStamp(sqliteUtc(todo.updated_at))}`];
	if (todo.due_time) {
		const start = zonedToUtc(todo.due_date, todo.due_time, timeZone);
		lines.push(`DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(new Date(start.getTime() + TIMED_EVENT_MINUTES * 60_000))}`);
	} else {
		lines.push(`DTSTART;VALUE=DATE:${basicDate(todo.due_date)}`, `DTEND;VALUE=DATE:${basicDate(nextDay(todo.due_date))}`);
	}
	// Notes stay out of the feed: a calendar app may sync it to other services
	lines.push(`SUMMARY:${escapeText(todo.title)}`, `CATEGORIES:${escapeText(todo.project_name)}`, 'TRANSP:TRANSPARENT');
	if (todo.remind_at) {
		const remind = new Date(todo.remind_at);
		if (!Number.isNaN(remind.getTime())) {
			lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(todo.title)}`, `TRIGGER;VALUE=DATE-TIME:${utcStamp(remind)}`, 'END:VALARM');
		}
	}
	lines.push('END:VEVENT');
	return lines;
}

/** The whole feed. Lines end in CRLF, as RFC 5545 requires. */
export function buildCalendar(todos: FeedTodo[], timeZone: string): string {
	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		`PRODID:-//${FEED_DOMAIN}//Home Todos//EN`,
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		'X-WR-CALNAME:Home Todos',
		`X-WR-TIMEZONE:${timeZone}`,
		...todos.flatMap((todo) => eventLines(todo, timeZone)),
		'END:VCALENDAR',
	];
	return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
