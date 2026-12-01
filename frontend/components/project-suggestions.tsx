'use client';

import { useEffect, useMemo, useState } from 'react';
import { fetchAllTodos, type SummaryProject, type Todo } from '../lib/api';
import { buildIndex, rankProjects } from '../lib/suggest-project';
import { KindIcon } from './icons';
import { useSummary } from './summary-context';

// Three is enough to cover a near tie without turning the hint into a second project list
const SUGGESTION_LIMIT = 3;

/**
 * Projects ranked for a todo title, best first; empty until the title has a word some
 * past todo shares. The todos load once each time `active` turns on, so a dialog that
 * stays closed costs nothing.
 */
export function useProjectSuggestions(title: string, active: boolean): SummaryProject[] {
  const { projects } = useSummary();
  const [todos, setTodos] = useState<Todo[] | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    fetchAllTodos()
      .then((loaded) => {
        if (!cancelled) setTodos(loaded);
      })
      .catch(() => {
        // Without history the suggestion is just absent; adding a todo still works
      });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const index = useMemo(() => (projects && todos ? buildIndex(projects, todos) : null), [projects, todos]);

  return useMemo(() => {
    if (!index || !projects) return [];
    const byId = new Map(projects.map((project) => [project.id, project]));
    return rankProjects(index, title)
      .slice(0, SUGGESTION_LIMIT)
      .map((ranked) => byId.get(ranked.projectId))
      .filter((project): project is SummaryProject => project !== undefined);
  }, [index, projects, title]);
}

/** One-tap project choices under a title field. */
export function SuggestionChips({ suggestions, selectedId, onPick }: { suggestions: SummaryProject[]; selectedId: string; onPick: (id: string) => void }) {
  if (suggestions.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[13px] text-muted-foreground">Suggested:</span>
      {suggestions.map((project) => (
        <button
          key={project.id}
          type="button"
          aria-pressed={selectedId === project.id}
          onClick={() => onPick(project.id)}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors ${
            selectedId === project.id ? 'border-accent bg-accent-soft text-accent' : 'border-border text-foreground/80 hover:border-accent hover:text-accent'
          }`}
        >
          <KindIcon kind={project.kind} size={14} />
          {project.name}
        </button>
      ))}
    </div>
  );
}
