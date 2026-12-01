'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ApiError, searchTodos, type Todo } from '../../lib/api';
import { Icon, KindIcon } from '../../components/icons';
import { useSummary } from '../../components/summary-context';
import { CARD, DISPLAY_H1, INPUT } from '../../components/ui';
import { isOverdue, relativeDue } from '../../lib/todo-format';

// Wait for a pause in typing so each keystroke does not cost a request
const TYPING_PAUSE_MS = 250;
const STATUS_ORDER = { open: 0, waiting: 1, done: 2 } as const;

/** The words of the query, marked inside a title so the match is easy to see. */
function Highlight({ text, query }: { text: string; query: string }) {
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (query === '' || index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded-sm bg-accent-soft text-foreground">{text.slice(index, index + query.length)}</mark>
      {text.slice(index + query.length)}
    </>
  );
}

/** A short piece of the notes around the match, for a hit that is only in the notes. */
function notesSnippet(notes: string | null, query: string): string | null {
  if (!notes) return null;
  const index = notes.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return null;
  const start = Math.max(0, index - 40);
  const end = Math.min(notes.length, index + query.length + 60);
  return `${start > 0 ? '...' : ''}${notes.slice(start, end).replace(/\s+/g, ' ')}${end < notes.length ? '...' : ''}`;
}

export function SearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { projects } = useSummary();
  const [text, setText] = useState(searchParams.get('q') ?? '');
  const [results, setResults] = useState<Todo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = text.trim();

  useEffect(() => {
    if (query === '') {
      /* eslint-disable-next-line react-hooks/set-state-in-effect -- an empty box clears the list */
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      // Kept in the URL so the back button returns to the same results
      router.replace(`/search/?q=${encodeURIComponent(query)}`, { scroll: false });
      searchTodos(query)
        .then(({ todos }) => {
          if (cancelled) return;
          setResults(todos);
          setError(null);
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof ApiError ? err.message : 'Could not search.');
        });
    }, TYPING_PAUSE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, router]);

  // Unfinished work first, then the soonest due, so the likely target is near the top
  const sorted = useMemo(
    () =>
      [...(results ?? [])].sort(
        (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'),
      ),
    [results],
  );
  const projectById = useMemo(() => new Map((projects ?? []).map((project) => [project.id, project])), [projects]);

  return (
    <main className="px-4 pb-16 pt-10 sm:px-8 lg:px-16 lg:pt-12">
      <div className="mx-auto flex max-w-3xl flex-col gap-8">
        <h1 className={DISPLAY_H1}>Search</h1>

        <label className="relative block">
          <span className="sr-only">Search all todos</span>
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            className={`${INPUT} pl-10`}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Find text in any todo or its notes"
            maxLength={200}
            autoFocus
          />
        </label>

        {error ? <p className="text-sm text-danger">{error}</p> : null}

        {results !== null && sorted.length === 0 ? <p className="text-sm text-muted-foreground">No todos match &ldquo;{query}&rdquo;.</p> : null}

        {sorted.length > 0 ? (
          <section className="flex flex-col gap-3">
            <p className="text-[13px] text-muted-foreground">
              {sorted.length === 200 ? 'First 200 matches' : `${sorted.length} ${sorted.length === 1 ? 'match' : 'matches'}`}
            </p>
            <ul className={CARD}>
              {sorted.map((todo) => {
                const project = projectById.get(todo.project_id);
                const done = todo.status === 'done';
                const overdue = isOverdue(todo);
                const snippet = todo.title.toLowerCase().includes(query.toLowerCase()) ? null : notesSnippet(todo.notes, query);
                return (
                  <li key={todo.id} className="border-b border-divider last:border-b-0">
                    <Link href={`/todo/?id=${encodeURIComponent(todo.id)}`} className="flex items-start gap-4 px-4 py-3.5 hover:bg-muted/50 sm:px-5">
                      <Icon name={todo.status} size={20} className={`mt-0.5 shrink-0 ${done || todo.status === 'waiting' ? 'text-accent' : 'text-subtle'}`} />
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className={`break-words font-medium ${done ? 'text-muted-foreground line-through decoration-subtle' : ''}`}>
                          <Highlight text={todo.title} query={query} />
                        </span>
                        {snippet ? (
                          <span className="text-[13px] text-muted-foreground">
                            <Highlight text={snippet} query={query} />
                          </span>
                        ) : null}
                        {project ? (
                          <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                            <KindIcon kind={project.kind} size={14} />
                            {project.name}
                          </span>
                        ) : null}
                      </span>
                      <span className={`shrink-0 text-[13px] ${overdue ? 'font-medium text-danger' : 'text-foreground/75'}`}>
                        {todo.due_date && !done ? relativeDue(todo.due_date) : done ? 'Done' : ''}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </main>
  );
}
