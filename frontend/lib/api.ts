/**
 * Base URL of the Cloudflare Worker that serves the API.
 *
 * Inlined at build time from NEXT_PUBLIC_API_URL. This is a static export, so there is
 * no server to read the value at run time: a wrong value here ships to the browser and
 * every request fails against it. Empty means same origin, which is how production runs.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? '';

/** The one browser slot for the admin key. */
export const ADMIN_KEY_STORAGE = 'hometodo_admin_key';
const ADMIN_KEY_HEADER = 'X-Admin-API-Key';

// Storage can throw in private windows or with blocked site data; the gate then just
// asks for the key each visit instead of breaking.
export function readSavedKey(): string {
  try {
    return window.localStorage.getItem(ADMIN_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveKey(key: string): void {
  try {
    window.localStorage.setItem(ADMIN_KEY_STORAGE, key);
  } catch {
    // Not persisted; the key still works for this page load.
  }
}

export function clearSavedKey(): void {
  try {
    window.localStorage.removeItem(ADMIN_KEY_STORAGE);
  } catch {
    // Nothing saved to clear.
  }
}

/** Fetch an API path with the saved admin key attached. */
export function apiFetch(path: string, init: RequestInit = {}, key: string = readSavedKey()): Promise<Response> {
  const headers = new Headers(init.headers);
  if (key) headers.set(ADMIN_KEY_HEADER, key);
  return fetch(`${API_URL}${path}`, { ...init, headers });
}

export type KeyCheck = 'ok' | 'rejected' | 'throttled' | 'unreachable';

/**
 * Asks the worker whether a key is valid. Only 401 and 403 mean "wrong key"; a 5xx or
 * a network error says nothing about the key, so the caller must not discard it.
 */
export async function verifyKey(key: string): Promise<KeyCheck> {
  try {
    const response = await apiFetch('/api/v1/access', {}, key);
    if (response.ok) return 'ok';
    if (response.status === 401 || response.status === 403) return 'rejected';
    if (response.status === 429) return 'throttled';
    return 'unreachable';
  } catch {
    return 'unreachable';
  }
}

// --- Data model types, mirroring the worker's rows (see worker/src/db/*.ts). ---

export type ProjectKind = 'house' | 'car' | 'family' | 'admin' | 'networking' | 'other';
export type TodoStatus = 'open' | 'waiting' | 'done';

export interface Project {
  id: string;
  name: string;
  kind: ProjectKind;
  notes: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export type RepeatMode = 'fixed' | 'after_done';
export type RepeatUnit = 'day' | 'week' | 'month';
export type PlaceTrigger = 'arrive' | 'leave';

export interface Todo {
  id: string;
  project_id: string;
  title: string;
  notes: string | null;
  status: TodoStatus;
  due_date: string | null;
  /** "HH:MM" in local time on due_date; null means a date-only todo. */
  due_time: string | null;
  cost_cents: number | null;
  contact_id: string | null;
  source: 'manual' | 'reminders';
  external_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  repeat_mode: RepeatMode | null;
  repeat_every: number | null;
  repeat_unit: RepeatUnit | null;
  recurs_from_id: string | null;
  /** UTC ISO date-time for the reminder; null falls back to due_date at due_time, or 09:00. */
  remind_at: string | null;
  /** A saved place to remind at; place_trigger says on arrival or on departure. Both null together. */
  place_id: string | null;
  place_trigger: PlaceTrigger | null;
}

/** A saved place: a circle of radius_m metres that the phone watches. */
export interface Place {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius_m: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/** POST and PATCH answer with the todo and, when finishing a repeating one, the occurrence it made. */
export interface TodoReply {
  todo: Todo;
  next_todo: Todo | null;
}

export interface Contact {
  id: string;
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SummaryTodo {
  id: string;
  title: string;
  status: TodoStatus;
  due_date: string | null;
}

export interface SummaryProject {
  id: string;
  name: string;
  kind: ProjectKind;
  open_count: number;
  waiting_count: number;
  done_count: number;
  spent_year_cents: number;
  overdue_count: number;
  soonest_due: SummaryTodo[];
}

/** An API call that did not come back ok, with the worker's own error message when it sent one. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number = 0,
  ) {
    super(message);
  }
}

/** Parses the worker's `{ error, message }` envelope; falls back to the status text. */
async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string };
    if (typeof body.message === 'string' && body.message) return body.message;
  } catch {
    // Body was not JSON; fall through to the status line below.
  }
  return `Request failed: ${response.status} ${response.statusText}`;
}

/** JSON request/response helper shared by every data call below. */
async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await apiFetch(path, { ...init, headers });
  if (!response.ok) throw new ApiError(await readErrorMessage(response), response.status);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function fetchSummary(): Promise<{ projects: SummaryProject[] }> {
  return apiJson('/api/v1/summary');
}

export function fetchProjects(options: { includeArchived?: boolean } = {}): Promise<{ projects: Project[] }> {
  return apiJson(`/api/v1/projects${options.includeArchived ? '?include_archived=true' : ''}`);
}

export function fetchProject(id: string): Promise<{ project: Project }> {
  return apiJson(`/api/v1/projects/${encodeURIComponent(id)}`);
}

/** Archiving and restoring go through `archived`; the server sets the timestamp. */
export function updateProject(
  id: string,
  changes: { name?: string; kind?: ProjectKind; archived?: boolean },
): Promise<{ project: Project }> {
  return apiJson(`/api/v1/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) });
}

export function createProject(input: { name: string; kind: ProjectKind }): Promise<{ project: Project }> {
  return apiJson('/api/v1/projects', { method: 'POST', body: JSON.stringify(input) });
}

export function fetchTodos(projectId: string, cursor?: string): Promise<{ todos: Todo[]; next_cursor: string | null }> {
  const query = new URLSearchParams({ project_id: projectId, limit: '200' });
  if (cursor) query.set('cursor', cursor);
  return apiJson(`/api/v1/todos?${query.toString()}`);
}

/** The pages of a project's todos after the first, so a long history is complete. */
export async function fetchRemainingTodos(projectId: string, cursor: string): Promise<Todo[]> {
  const rest: Todo[] = [];
  let next: string | null = cursor;
  while (next) {
    const page: { todos: Todo[]; next_cursor: string | null } = await fetchTodos(projectId, next);
    rest.push(...page.todos);
    next = page.next_cursor;
  }
  return rest;
}

/** Todos whose title or notes contain the text, across every project and status. */
export function searchTodos(text: string): Promise<{ todos: Todo[]; next_cursor: string | null }> {
  const query = new URLSearchParams({ q: text, limit: '200' });
  return apiJson(`/api/v1/todos?${query.toString()}`);
}

/** Every todo, walking the pages; the quick-add suggestion learns from them. */
export async function fetchAllTodos(): Promise<Todo[]> {
  const all: Todo[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: '200' });
    if (cursor) query.set('cursor', cursor);
    const page: { todos: Todo[]; next_cursor: string | null } = await apiJson(`/api/v1/todos?${query.toString()}`);
    all.push(...page.todos);
    cursor = page.next_cursor;
  } while (cursor);
  return all;
}

export interface TodoInput {
  project_id: string;
  title: string;
  due_date?: string | null;
  contact_id?: string | null;
  status?: TodoStatus;
}

export function createTodo(input: TodoInput): Promise<TodoReply> {
  return apiJson('/api/v1/todos', { method: 'POST', body: JSON.stringify(input) });
}

export type TodoPatch = Partial<
  Pick<
    Todo,
    'title' | 'notes' | 'status' | 'due_date' | 'due_time' | 'cost_cents' | 'contact_id' | 'project_id' | 'repeat_mode' | 'repeat_every' | 'repeat_unit' | 'remind_at' | 'place_id' | 'place_trigger'
  >
>;

export function fetchTodo(id: string): Promise<{ todo: Todo }> {
  return apiJson(`/api/v1/todos/${encodeURIComponent(id)}`);
}

export function deleteTodo(id: string): Promise<void> {
  return apiJson(`/api/v1/todos/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function updateTodo(id: string, changes: TodoPatch): Promise<TodoReply> {
  return apiJson(`/api/v1/todos/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) });
}

export function fetchContacts(): Promise<{ contacts: Contact[] }> {
  return apiJson('/api/v1/contacts');
}

export interface ContactInput {
  name: string;
  role?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
}

export function createContact(input: ContactInput): Promise<{ contact: Contact }> {
  return apiJson('/api/v1/contacts', { method: 'POST', body: JSON.stringify(input) });
}

export function updateContact(id: string, changes: Partial<ContactInput>): Promise<{ contact: Contact }> {
  return apiJson(`/api/v1/contacts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) });
}

/** A hard delete: the contact's todos stay, with no contact. */
export function deleteContact(id: string): Promise<void> {
  return apiJson(`/api/v1/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** How many todos name this contact, for the delete confirm; one page is enough to say "200+". */
export async function countContactTodos(id: string): Promise<{ count: number; more: boolean }> {
  const query = new URLSearchParams({ contact_id: id, limit: '200', include_archived: 'true' });
  const page: { todos: Todo[]; next_cursor: string | null } = await apiJson(`/api/v1/todos?${query.toString()}`);
  return { count: page.todos.length, more: page.next_cursor !== null };
}

export function fetchPlaces(): Promise<{ places: Place[] }> {
  return apiJson('/api/v1/places');
}

export interface PlaceInput {
  name: string;
  latitude: number;
  longitude: number;
  radius_m?: number;
}

export function createPlace(input: PlaceInput): Promise<{ place: Place }> {
  return apiJson('/api/v1/places', { method: 'POST', body: JSON.stringify(input) });
}

export interface Purchase {
  id: string;
  title: string;
  url: string | null;
  category: string | null;
  image_url: string | null;
  price_cents: number | null;
  paid_cents: number | null;
  bought_on: string | null;
  rating: number | null;
  // Stored as 0 or 1; null until reviewed
  worth_it: number | null;
  review: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface PurchaseInput {
  title: string;
  url?: string | null;
  category?: string | null;
  price_cents?: number | null;
  paid_cents?: number | null;
  bought_on?: string | null;
  rating?: number | null;
  worth_it?: boolean | null;
  review?: string | null;
}

export function fetchPurchases(): Promise<{ purchases: Purchase[] }> {
  return apiJson('/api/v1/purchases');
}

export function createPurchase(input: PurchaseInput): Promise<{ purchase: Purchase }> {
  return apiJson('/api/v1/purchases', { method: 'POST', body: JSON.stringify(input) });
}

export function updatePurchase(id: string, changes: Partial<PurchaseInput>): Promise<{ purchase: Purchase }> {
  return apiJson(`/api/v1/purchases/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) });
}

export function deletePurchase(id: string): Promise<void> {
  return apiJson(`/api/v1/purchases/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function restorePurchase(id: string): Promise<{ purchase: Purchase }> {
  return apiJson(`/api/v1/purchases/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

export interface Goal {
  id: string;
  year: number;
  category: string;
  title: string;
  notes: string | null;
  done: number;
  done_at: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface GoalInput {
  year: number;
  category: string;
  title: string;
  notes: string | null;
  done: boolean;
}

export function fetchGoals(year: number): Promise<{ year: number; years: number[]; goals: Goal[] }> {
  return apiJson(`/api/v1/goals?year=${year}`);
}

export function createGoal(input: Omit<GoalInput, 'done' | 'notes'> & Partial<GoalInput>): Promise<{ goal: Goal }> {
  return apiJson('/api/v1/goals', { method: 'POST', body: JSON.stringify(input) });
}

export function updateGoal(id: string, changes: Partial<GoalInput>): Promise<{ goal: Goal }> {
  return apiJson(`/api/v1/goals/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) });
}

export function deleteGoal(id: string): Promise<void> {
  return apiJson(`/api/v1/goals/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function restoreGoal(id: string): Promise<{ goal: Goal }> {
  return apiJson(`/api/v1/goals/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

export interface CalendarFeedStatus {
  feed: { created_at: string } | null;
}

export function fetchCalendarFeed(): Promise<CalendarFeedStatus> {
  return apiJson('/api/v1/calendar-feed');
}

/** Makes a new feed link and stops the old one. The link comes back only here. */
export function createCalendarFeed(): Promise<CalendarFeedStatus & { url: string }> {
  return apiJson('/api/v1/calendar-feed', { method: 'POST' });
}

export function deleteCalendarFeed(): Promise<void> {
  return apiJson('/api/v1/calendar-feed', { method: 'DELETE' });
}
