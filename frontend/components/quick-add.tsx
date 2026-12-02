'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, createTodo, type Todo } from '../lib/api';
import Link from 'next/link';
import { Icon } from './icons';
import { SuggestionChips, useProjectSuggestions } from './project-suggestions';
import { useSummary } from './summary-context';
import { BUTTON_PRIMARY, CARD, INPUT, LABEL } from './ui';

/** Fired after the dialog makes a todo, so an open project page can show it without a reload. */
export const TODO_CREATED_EVENT = 'hometodo:todo-created';

/**
 * "New todo" from anywhere: one native modal dialog that asks only for what the list
 * needs (project, title, due date). Everything else is set on the todo's own page.
 * Outside a project page the project follows the title's best suggestion until it is
 * picked by hand.
 */
export function QuickAddDialog({ open, defaultProjectId, onClose }: { open: boolean; defaultProjectId: string | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { projects, refresh } = useSummary();
  const [pickedId, setPickedId] = useState('');
  const [picked, setPicked] = useState(false);
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suggestions = useProjectSuggestions(title, open);
  const projectId = picked || (defaultProjectId && projects?.some((project) => project.id === defaultProjectId)) ? pickedId : (suggestions[0]?.id ?? pickedId);
  const pick = (id: string) => {
    setPickedId(id);
    setPicked(true);
  };

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      // The page's project may be archived, so it is missing from the summary: fall back to a visible one
      const visibleDefault = projects?.some((project) => project.id === defaultProjectId) ? defaultProjectId : null;
      setPickedId(visibleDefault ?? projects?.[0]?.id ?? '');
      setPicked(false);
      setTitle('');
      setDueDate('');
      setError(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, defaultProjectId, projects]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || !projectId) return;
    setBusy(true);
    setError(null);
    try {
      const { todo } = await createTodo({ project_id: projectId, title: trimmed, due_date: dueDate || null, status: 'open' });
      window.dispatchEvent(new CustomEvent<Todo>(TODO_CREATED_EVENT, { detail: todo }));
      refresh();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the todo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog element itself
        if (event.target === ref.current) onClose();
      }}
      className="w-[min(92vw,30rem)] rounded-3xl border border-border bg-card p-0 text-card-foreground shadow-2xl backdrop:bg-foreground/30 backdrop:backdrop-blur-sm"
    >
      <form className="flex flex-col gap-5 p-6 sm:p-8" onSubmit={onSubmit}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-3xl font-medium">New todo</h2>
          <button type="button" aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:text-foreground" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <label className="flex flex-col gap-2">
          <span className={LABEL}>What needs doing</span>
          <input className={INPUT} value={title} onChange={(event) => setTitle(event.target.value)} required autoFocus />
        </label>

        <SuggestionChips suggestions={suggestions} selectedId={projectId} onPick={pick} />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-2">
            <span className={LABEL}>Project</span>
            <select className={INPUT} value={projectId} onChange={(event) => pick(event.target.value)} required>
              {(projects ?? []).map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className={LABEL}>Due</span>
            <input type="date" className={INPUT} value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          </label>
        </div>

        {projects !== null && projects.length === 0 ? <p className="text-sm text-muted-foreground">Create a project first.</p> : null}
        {error ? <p className="text-sm text-danger">{error}</p> : null}

        <button type="submit" className={BUTTON_PRIMARY} disabled={busy || !projectId}>
          {busy ? 'Adding...' : 'Add todo'}
        </button>
      </form>
    </dialog>
  );
}

/**
 * The overview's own add field: type, check the suggested project, press Enter. The
 * project follows the best suggestion until one is picked by hand, and resets after
 * each add so the next todo gets a fresh guess.
 */
export function QuickAddBar() {
  const { projects, refresh } = useSummary();
  const [title, setTitle] = useState('');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Todo | null>(null);
  const suggestions = useProjectSuggestions(title, focused);
  const projectId = pickedId ?? suggestions[0]?.id ?? projects?.[0]?.id ?? '';
  const project = projects?.find((candidate) => candidate.id === projectId) ?? null;
  const addedProject = added ? projects?.find((candidate) => candidate.id === added.project_id) : null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || !projectId) return;
    setBusy(true);
    setError(null);
    try {
      const { todo } = await createTodo({ project_id: projectId, title: trimmed, status: 'open' });
      window.dispatchEvent(new CustomEvent<Todo>(TODO_CREATED_EVENT, { detail: todo }));
      setAdded(todo);
      setTitle('');
      setPickedId(null);
      refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the todo.');
    } finally {
      setBusy(false);
    }
  }

  if (projects !== null && projects.length === 0) return null;

  return (
    <form onSubmit={onSubmit} className={`${CARD} flex flex-col gap-3 p-3 sm:p-4`}>
      <div className="flex items-center gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">New todo</span>
          <input
            className="w-full bg-transparent px-2 py-2 text-[17px] placeholder:text-muted-foreground/70 focus:outline-none"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setAdded(null);
            }}
            onFocus={() => setFocused(true)}
            placeholder="Add a todo..."
            maxLength={500}
          />
        </label>
        <button type="submit" className={BUTTON_PRIMARY} disabled={busy || !title.trim() || !projectId}>
          <Icon name="plus" size={16} strokeWidth={1.75} />
          <span className="hidden sm:inline">{busy ? 'Adding...' : 'Add'}</span>
        </button>
      </div>
      {title.trim() ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-divider px-2 pt-3">
          <SuggestionChips suggestions={suggestions} selectedId={projectId} onPick={setPickedId} />
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            {suggestions.length > 0 ? 'or' : 'Project'}
            <select
              className="rounded-lg border border-border bg-input px-2 py-1.5 text-[13px] text-foreground focus:border-accent"
              value={projectId}
              onChange={(event) => setPickedId(event.target.value)}
              aria-label="Project"
            >
              {(projects ?? []).map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </select>
          </label>
          {project && !suggestions.some((candidate) => candidate.id === project.id) && pickedId === null ? (
            <span className="text-[13px] text-muted-foreground">No match yet, so it goes to {project.name}.</span>
          ) : null}
        </div>
      ) : null}
      {added && addedProject ? (
        <p className="px-2 text-[13px] text-muted-foreground">
          Added to {addedProject.name}.{' '}
          <Link href={`/todo/?id=${encodeURIComponent(added.id)}`} className="font-medium text-accent hover:underline">
            Add a due date or notes
          </Link>
        </p>
      ) : null}
      {error ? <p className="px-2 text-sm text-danger">{error}</p> : null}
    </form>
  );
}
