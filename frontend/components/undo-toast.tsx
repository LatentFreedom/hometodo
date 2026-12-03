'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { deleteTodo, updateTodo, type Todo, type TodoStatus } from '../lib/api';
import { Icon } from './icons';
import { useSummary } from './summary-context';

/** Fired after an undo puts a todo back, so an open page can show it without a reload. */
export const TODO_RESTORED_EVENT = 'hometodo:todo-restored';

export interface TodoRestored {
  todo: Todo;
  // The successor the undone "done" made, now deleted
  removedId: string | null;
}

// Long enough to notice a slip and reach the button, short enough not to cover the list for long
const UNDO_WINDOW_MS = 7000;

interface Offer {
  key: number;
  message: string;
  undo: () => Promise<void>;
}

const UndoContext = createContext<((message: string, undo: () => Promise<void>) => void) | null>(null);

/**
 * One toast slot for the whole app. A new offer replaces the old one: only the last
 * change is ever undoable, which matches what a slip usually is.
 */
export function UndoProvider({ children }: { children: ReactNode }) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const counter = useRef(0);

  const show = useCallback((message: string, undo: () => Promise<void>) => {
    counter.current += 1;
    setOffer({ key: counter.current, message, undo });
    setFailed(false);
  }, []);

  useEffect(() => {
    if (!offer || busy) return;
    const timer = window.setTimeout(() => setOffer(null), UNDO_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [offer, busy]);

  async function runUndo() {
    if (!offer) return;
    setBusy(true);
    try {
      await offer.undo();
      setOffer(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <UndoContext.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-28 z-40 flex justify-center px-4 md:bottom-8">
        {offer ? (
          <div
            key={offer.key}
            role="status"
            className="pointer-events-auto flex max-w-md items-center gap-4 rounded-full bg-foreground py-2 pl-5 pr-2 text-sm text-background shadow-xl"
          >
            <span className="min-w-0 truncate">{failed ? 'Could not undo. Try again.' : offer.message}</span>
            <button
              type="button"
              onClick={() => void runUndo()}
              disabled={busy}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium text-accent-soft hover:bg-background/10 disabled:opacity-50"
            >
              <Icon name="undo" size={16} />
              {busy ? 'Undoing...' : 'Undo'}
            </button>
            <button type="button" aria-label="Dismiss" onClick={() => setOffer(null)} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-background/10">
              <Icon name="close" size={14} />
            </button>
          </div>
        ) : null}
      </div>
    </UndoContext.Provider>
  );
}

/** Offers an undo for any change; the callback puts things back and throws on failure. */
export function useUndo(): (message: string, undo: () => Promise<void>) => void {
  const show = useContext(UndoContext);
  if (!show) throw new Error('useUndo must be used within UndoProvider');
  return show;
}

/**
 * Offers an undo after a todo moves to done. Undo puts the old status back and deletes
 * the next occurrence a repeating todo made, so a slip leaves nothing behind.
 */
export function useUndoDone(): (before: TodoStatus, done: Todo, next: Todo | null) => void {
  const show = useContext(UndoContext);
  const { refresh } = useSummary();
  if (!show) throw new Error('useUndoDone must be used within UndoProvider');

  return useCallback(
    (before, done, next) => {
      if (before === 'done' || done.status !== 'done') return;
      show(`Done: ${done.title}`, async () => {
        const { todo } = await updateTodo(done.id, { status: before });
        if (next) await deleteTodo(next.id);
        window.dispatchEvent(new CustomEvent<TodoRestored>(TODO_RESTORED_EVENT, { detail: { todo, removedId: next?.id ?? null } }));
        refresh();
      });
    },
    [show, refresh],
  );
}
