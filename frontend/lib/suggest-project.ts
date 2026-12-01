import type { SummaryProject, Todo } from './api';

// Words that say nothing about where a todo belongs
const STOP_WORDS = new Set(
  'the a an and or for to of in on at by with from up out off get got buy call ask fix new old my our your this that it is be do make take put set check about into over'.split(' '),
);

// A project's own name is a stronger hint than any one todo in it
const NAME_WEIGHT = 3;

/** Lowercase word stems: "Gutters" and "gutter" must meet, so a plural s is dropped. */
export function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
    .map((word) => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word));
}

export interface ProjectIndex {
  // stem -> project id -> weighted count
  counts: Map<string, Map<string, number>>;
  sizes: Map<string, number>;
}

/** Built once from every todo, done ones included: finished work is the best record of where things go. */
export function buildIndex(projects: SummaryProject[], todos: Todo[]): ProjectIndex {
  const counts = new Map<string, Map<string, number>>();
  const sizes = new Map<string, number>(projects.map((project) => [project.id, 0]));
  const add = (stem: string, projectId: string, weight: number) => {
    const row = counts.get(stem) ?? new Map<string, number>();
    row.set(projectId, (row.get(projectId) ?? 0) + weight);
    counts.set(stem, row);
  };
  for (const project of projects) {
    for (const stem of new Set(words(project.name))) add(stem, project.id, NAME_WEIGHT);
  }
  for (const todo of todos) {
    if (!sizes.has(todo.project_id)) continue;
    sizes.set(todo.project_id, (sizes.get(todo.project_id) ?? 0) + 1);
    for (const stem of new Set(words(todo.title))) add(stem, todo.project_id, 1);
  }
  return { counts, sizes };
}

/**
 * Projects ranked by how much their past todos share the title's words. A word found in
 * one project counts for more than one spread across all of them, and a project's share
 * is taken against its size, so a big project does not win every tie by volume alone.
 */
export function rankProjects(index: ProjectIndex, title: string): { projectId: string; score: number }[] {
  const projectCount = Math.max(index.sizes.size, 1);
  const scores = new Map<string, number>();
  for (const stem of new Set(words(title))) {
    const row = index.counts.get(stem);
    if (!row) continue;
    const rarity = Math.log(1 + projectCount / row.size);
    for (const [projectId, count] of row) {
      const share = count / Math.sqrt((index.sizes.get(projectId) ?? 0) + 1);
      scores.set(projectId, (scores.get(projectId) ?? 0) + rarity * share);
    }
  }
  return [...scores].map(([projectId, score]) => ({ projectId, score })).sort((a, b) => b.score - a.score);
}
