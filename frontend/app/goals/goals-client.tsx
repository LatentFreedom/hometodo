'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiError, createGoal, deleteGoal, fetchGoals, restoreGoal, updateGoal, type Goal } from '../../lib/api';
import { Icon } from '../../components/icons';
import { LinkedText } from '../../components/linked-text';
import { useUndo } from '../../components/undo-toast';
import { BUTTON_PRIMARY, BUTTON_QUIET, BUTTON_SECONDARY, CARD, DISPLAY_H1, INPUT, LABEL } from '../../components/ui';

function GoalRow({ goal, onSaved, onDelete }: { goal: Goal; onSaved: (goal: Goal) => void; onDelete: (goal: Goal) => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(goal.title);
  const [notes, setNotes] = useState(goal.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = goal.done === 1;

  async function save(changes: Parameters<typeof updateGoal>[1]) {
    setBusy(true);
    setError(null);
    try {
      const { goal: saved } = await updateGoal(goal.id, changes);
      onSaved(saved);
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) return;
    if (await save({ title: title.trim(), notes: notes.trim() || null })) setEditing(false);
  }

  return (
    <li className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-5 w-5 shrink-0 accent-accent"
          aria-label={done ? `Mark not done: ${goal.title}` : `Mark done: ${goal.title}`}
          checked={done}
          disabled={busy}
          onChange={(event) => void save({ done: event.target.checked })}
        />
        {editing ? (
          <form onSubmit={(event) => void submit(event)} className="flex flex-1 flex-col gap-2">
            <input className={INPUT} aria-label="Goal" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
            <textarea className={`${INPUT} min-h-20`} aria-label="Notes" placeholder="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={4000} />
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={BUTTON_PRIMARY} disabled={busy}>
                Save
              </button>
              <button type="button" className={BUTTON_QUIET} onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="button" className={`${BUTTON_QUIET} ml-auto`} onClick={() => onDelete(goal)}>
                Delete
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className="flex flex-1 flex-col items-start gap-1 text-left" onClick={() => setEditing(true)}>
            <span className={done ? 'text-muted-foreground line-through' : 'text-foreground'}>{goal.title}</span>
            {goal.notes ? (
              <span className="whitespace-pre-line text-sm text-muted-foreground">
                <LinkedText text={goal.notes} />
              </span>
            ) : null}
          </button>
        )}
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </li>
  );
}

function AddForm({ year, categories, onAdded }: { year: number; categories: string[]; onAdded: (goal: Goal) => void }) {
  const [category, setCategory] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!category.trim() || !title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { goal } = await createGoal({ year, category: category.trim(), title: title.trim() });
      onAdded(goal);
      setTitle('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className={`${CARD} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr_auto]">
        <input className={INPUT} aria-label="Category" placeholder="Category" list="goal-categories" value={category} onChange={(event) => setCategory(event.target.value)} maxLength={60} required />
        <datalist id="goal-categories">
          {categories.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <input className={INPUT} aria-label="Goal" placeholder={`A goal for ${year}`} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
        <button type="submit" className={BUTTON_PRIMARY} disabled={busy}>
          <Icon name="plus" size={16} />
          Add
        </button>
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </form>
  );
}

export function GoalsClient() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [years, setYears] = useState<number[]>([]);
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const offerUndo = useUndo();

  const load = useCallback((wanted: number) => {
    let cancelled = false;
    fetchGoals(wanted)
      .then((body) => {
        if (cancelled) return;
        setGoals(body.goals);
        setYears(body.years);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Could not load goals.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => load(year), [load, year]);

  // The picker always offers this year and next, so a new year can be planned before it starts
  const yearChoices = useMemo(() => {
    const now = new Date().getFullYear();
    return [...new Set([now + 1, now, ...years, year])].sort((a, b) => b - a);
  }, [years, year]);

  const byCategory = useMemo(() => {
    const groups = new Map<string, Goal[]>();
    for (const goal of goals ?? []) groups.set(goal.category, [...(groups.get(goal.category) ?? []), goal]);
    return [...groups.entries()];
  }, [goals]);

  const doneCount = (goals ?? []).filter((goal) => goal.done === 1).length;
  const replace = (saved: Goal) => setGoals((current) => (current ?? []).map((item) => (item.id === saved.id ? saved : item)));

  async function remove(goal: Goal) {
    try {
      await deleteGoal(goal.id);
      setGoals((current) => (current ?? []).filter((item) => item.id !== goal.id));
      offerUndo(`Deleted: ${goal.title}`, async () => {
        const { goal: restored } = await restoreGoal(goal.id);
        setGoals((current) => [...(current ?? []).filter((item) => item.id !== restored.id), restored]);
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete.');
    }
  }

  return (
    <main className="px-4 pb-16 pt-10 sm:px-8 lg:px-16 lg:pt-12">
      <div className="mx-auto flex max-w-4xl flex-col gap-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h1 className={DISPLAY_H1}>Goals</h1>
            <p className="text-muted-foreground">
              {goals && goals.length > 0 ? `${doneCount} of ${goals.length} done in ${year}.` : `What you mean to do in ${year}.`}
            </p>
          </div>
          <select className={`${BUTTON_SECONDARY} pr-8`} aria-label="Year" value={year} onChange={(event) => {
              // Clear the old year first, so its goals never show under the new heading
              setGoals(null);
              setYear(Number(event.target.value));
            }}>
            {yearChoices.map((choice) => (
              <option key={choice} value={choice}>
                {choice}
              </option>
            ))}
          </select>
        </div>

        <AddForm year={year} categories={byCategory.map(([name]) => name)} onAdded={(goal) => setGoals((current) => [...(current ?? []), goal])} />

        {error ? <p className="text-sm text-danger">{error}</p> : null}

        {goals !== null && goals.length === 0 ? <p className="text-sm text-muted-foreground">No goals for {year} yet. Add the first one above.</p> : null}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {byCategory.map(([category, items]) => (
            <section key={category} className={`${CARD} flex flex-col p-4 sm:p-5`}>
              <h2 className={LABEL}>
                {category}{' '}
                <span className="ml-1 text-foreground/60">
                  {items.filter((goal) => goal.done === 1).length}/{items.length}
                </span>
              </h2>
              <ul className="mt-2 flex flex-col">
                {items.map((goal) => (
                  <GoalRow key={goal.id} goal={goal} onSaved={replace} onDelete={(item) => void remove(item)} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
