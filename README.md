# Home Todos

A small, self-hosted tracker for the work of running a home: contractor jobs, house
repairs, car service, life admin, and the people you call about each.

It holds three kinds of record.

- **Projects** - an area of life that collects work (`house`, `car`, `family`, `admin`, `networking`, `other`).
- **Todos** - one unit of work in a project, with a status of `open`, `waiting`, or `done`, plus an optional due date, cost, and responsible contact.
- **Contacts** - the roofer, the mechanic, the county office.

`waiting` is the status that makes this useful. Most household work is blocked on
somebody else, and a tracker that only has open and done cannot tell "I have not
started" from "I am waiting on a quote".

One person owns an installation. There is no signup, no sharing, and no second user.

## Status

This release ships the database schema, the admin-key gate, the JSON API, and the site.
The site and the API do the same work: create, read, update, and archive or delete projects, todos, and contacts.
The API also has a read-only summary for other apps.
See [Use the site](#use-the-site) and [Use the API](#use-the-api).

## Your data is yours

Every record lives in **your** Cloudflare D1 database. Nothing in this repository -
no fixture, no seed, no test - holds a real name, address, phone number, or price,
and nothing is sent anywhere else.

## Stack

| Piece | Technology |
|---|---|
| Web pages | Next.js static export on Cloudflare Pages |
| API | Cloudflare Worker (Hono) |
| Database | Cloudflare D1 (SQLite) |
| Auth | One admin key, held as a Cloudflare secret |

You need a Cloudflare account (the free plan is enough), Node.js 22 or later, and
`npx wrangler login` already done.

## How access works

There are no accounts. One admin key, stored as the `ADMIN_API_KEY` Worker secret,
opens everything.

- The site shows a single "Admin key" field. The key is checked against the API and
  saved in the browser, so you type it once per device.
- Every API route except `/api/v1/health` requires the key in the `X-Admin-API-Key`
  header. Without it, every path answers `401`, including unknown ones.
- After 20 wrong keys from one IP address in ten minutes, the API answers `429` until
  the window passes. A correct key is never throttled. Guesses are never stored.
- The key never expires. To revoke every device at once, set a new value with
  `wrangler secret put ADMIN_API_KEY`.

A second, optional secret, `READ_TOKEN`, lets another app read the summary without
the admin key.

- Send it as `Authorization: Bearer <READ_TOKEN>`. It opens `GET /api/v1/summary`
  and nothing else: every other route answers `403` to it.
- The summary holds project names, counts, and due todos. It never holds a contact,
  a phone number, an email address, a note, or any single todo's cost (only each project's summed spend for the year), and archived projects and
  their todos are left out.
- A wrong bearer value counts toward the same 20-per-ten-minutes limit as a wrong
  admin key.
- Leave it unset and the summary needs the admin key like every other route. Rotate
  it with `wrangler secret put READ_TOKEN`; the admin key is not affected.

### Reminders

A todo can carry an exact `remind_at` time, and it can have a `due_date` with an optional `due_time`.
The Worker only stores those values. It sends no reminder and no data to any other service.

A client that reads the todos sets the reminder on its own device.
The owner's phone app does this: `remind_at` wins; otherwise it notifies on the due day at `due_time`, or at 09:00 when the todo has no time.
A date changed on the site reaches a client at its next read of the list.

A todo can also point at one saved place with `place_id`, and `place_trigger` says
whether to remind on arrival (`arrive`) or on departure (`leave`).
The phone watches the places; the Worker only stores them and returns them to the key holder.
On the site, pick a place in the todo's edit form, or choose "New place..." and paste
its coordinates from a map app.

## Deploy it in ten minutes

Run the steps in order: the database has to exist before the code that reads it.
The site and the API share one hostname. Pages serves the site, and a Worker route
sends `/api/*` on that hostname to the Worker.

### 1. Create the database and set your hostname

```bash
git clone https://github.com/LatentFreedom/hometodo.git
cd hometodo
npx wrangler d1 create hometodo-db
```

That prints a `database_id`. Open `worker/wrangler.jsonc` and:

- paste the id into `d1_databases[0].database_id`;
- set `routes[0].pattern` to `<your-hostname>/api/*` and `zone_name` to your zone;
- set `FRONTEND_URL` and the first `ALLOWED_ORIGINS` entry to `https://<your-hostname>`.

No domain on Cloudflare? Delete the `routes` block, use the Worker's `*.workers.dev`
URL, and put that URL in `frontend/.env.production` as `NEXT_PUBLIC_API_URL`.

### 2. Apply the migrations

Migrations reach the database **before** the code that reads them, always.

```bash
cd worker
npm install
npx wrangler d1 migrations apply hometodo-db --remote
```

Confirm the tables landed:

```bash
npx wrangler d1 execute hometodo-db --remote \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
```

You should see `projects`, `todos`, `contacts`, and `access_failures`.

### 3. Deploy the Worker and set the key

```bash
# From worker/
npx wrangler deploy
npx wrangler secret put ADMIN_API_KEY   # type a long key you can remember
npx wrangler secret put READ_TOKEN      # optional: a different long token for other apps
```

Until the secret exists, every gated route answers `401`. That is deliberate: a
deploy that forgot the key is locked, not open.

### 4. Deploy the site

In the Cloudflare dashboard, create a Pages project connected to your fork of this
repository, with root directory `frontend`, build command `npx next build`, and
output directory `out`. Then add `<your-hostname>` as the project's custom domain.

Check it:

```bash
curl https://<your-hostname>/api/v1/health
# {"status":"ok","service":"hometodo-worker"}
```

Open `https://<your-hostname>/` and enter the key.

## Use the site

Open `https://<your-hostname>/` and enter the admin key once on each device.
A sidebar on a wide screen, or a tab bar on a phone, opens each place below.

- **Overview** - the counts of open, waiting, and overdue todos, the todos due soonest, and one card for each project.
  Select the ring next to a todo to mark it done.
  Select the **New project** card, then give a name and a kind, to make a project.
- **A project** - its todos on three tabs: **Open**, **Waiting**, and **Done**.
  The form at the top of the list adds a todo to this project.
  Each row can mark a todo done, reopen it, or move it between open and waiting.
- **A todo** - select a todo title to open it.
  **Edit** changes the title, project, status, due date, cost, contact, repeat rule, and notes.
  **Delete** removes the todo; mark it done instead to keep it.
- **Contacts** - the people you call.
  **Add contact** makes one, and the edit button on a row changes it.
  **Delete** in the edit view removes the contact after a confirm that says how many todos name it; those todos stay, with no contact.
  A phone number or an email address opens the phone or mail app.
- **Purchases** - things you want to buy, then a look back on them.
  The form at the top adds an item with a name, a link, a category (such as Home, Gear, or Gift), and a price.
  The chips above the list show All, Want, Bought, or Reviewed, and one category at a time, with a count on each.
  **I bought it** records the day and the amount paid.
  14 days after that, the item moves to **Ready to review**: give it 1 to 5 stars, say if it was worth it, and write a note.
  The card shows the picture from the item's link when the shop's page names one.
  On a phone, Purchases is in the **More** menu.
- **New todo** - opens a short form from any page: title, project, and due date.
  Set the other fields on the todo's own page.
- **Settings** - the menu at the foot of the sidebar switches light and dark mode and changes or forgets the saved key.
  **Calendar feed** in that menu makes a private link for your calendar app (see [Calendar feed](#calendar-feed)).
  On a phone the theme switch is in the tab bar.

The site cannot archive or rename a project; use `PATCH` or `DELETE /api/v1/projects/:id` for that.

## Calendar feed

A private `webcal://` link shows your open and waiting todos with a due date in a calendar app.
A date becomes an all-day event, a date with a time a 30-minute event, and `remind_at` an alarm.
The feed has each todo's title and project name, never its notes.

1. Open **Calendar feed** in the sidebar menu and choose **Make a link**, then **Copy**.
   The page shows the link only once, because only a hash of it is stored.
2. Subscribe:
   - iPhone: tap the link in Safari or Notes and choose **Subscribe**, or Settings, Apps, Calendar, Calendar Accounts, Add Account, Other, Add Subscribed Calendar.
   - Mac: Calendar, File, New Calendar Subscription, then paste the link.
   - Google Calendar on the web: Other calendars, **+**, From URL, then paste the link with `https://` in place of `webcal://`.
3. **New link** stops the old link at once; **Turn off** stops the feed.

Calendar apps choose how often they read the feed: Apple Calendar about every hour or as set, Google Calendar every few hours.
Anyone with the link can read the feed, so keep it private.

## Run it locally

```bash
# Terminal 1 - API on http://localhost:8787
cd worker
cp .dev.vars.example .dev.vars   # then set ADMIN_API_KEY (and READ_TOKEN if you use it)
npx wrangler d1 migrations apply hometodo-db --local
npm run dev

# Terminal 2 - site on http://localhost:3000
cd frontend
npm install
npm run dev
```

`frontend/.env.development` already points the site at `http://localhost:8787`.

Run the worker tests:

```bash
cd worker
npm test -- --run
```

The test suite applies the real files in `worker/migrations/`, so a schema change that
breaks a query fails a test instead of a deploy.

## Import from Apple Reminders

A one-time import that turns an existing Apple Reminders backlog into Home Todos data.
Each Reminders list becomes a project; each reminder becomes a todo with
`source: "reminders"` and its Reminders id kept as `external_id`.

Run both commands on the Mac that holds the lists, from the repo root:

```bash
npm install
node scripts/reminders-export.js
HOMETODO_ADMIN_KEY=your-admin-key npm run import:reminders
```

- `scripts/reminders-export.js` reads every list and reminder from Reminders.app and
  writes `reminders.json` next to it. The first run asks macOS for an Automation
  grant: open **System Settings > Privacy & Security > Automation** and allow the
  terminal app you ran the command from to control Reminders, then run it again.
  `reminders.json` holds private data and is gitignored; it never gets committed.
  Add `--open-only` to skip completed reminders and export only the open backlog:
  `node scripts/reminders-export.js --open-only`.
- `npm run import:reminders` reads `reminders.json` and sends it to the deployed API
  with your admin key. Set `HOMETODO_API_URL` too if you are not importing into
  `https://home.imnotbot.com` (it defaults there).
- The import is safe to re-run: a reminder already imported is matched by its
  Reminders id and updated in place, never duplicated. A completed reminder imports
  as a `done` todo with `completed_at` set.
- This is a one-time seed, not ongoing sync: nothing in Home Todos writes back to
  Reminders, and nothing keeps the two in sync after the import.

## Use the API

Anything the site does, a script can do with the same key.
Set two values first, so the key stays out of your shell history as a typed argument.

```bash
export HOMETODO_URL=https://<your-hostname>
read -rs HOMETODO_KEY && export HOMETODO_KEY   # paste the admin key, then press Enter
```

Create a project.
The response holds the new record, and its `id` is the `project_id` of each todo.

```bash
curl -s -X POST "$HOMETODO_URL/api/v1/projects" \
  -H "X-Admin-API-Key: $HOMETODO_KEY" -H "Content-Type: application/json" \
  -d '{"name":"Garden","kind":"house"}'
# {"project":{"id":"<project id>","name":"Garden","kind":"house",...}}
```

Create a todo in that project.

```bash
curl -s -X POST "$HOMETODO_URL/api/v1/todos" \
  -H "X-Admin-API-Key: $HOMETODO_KEY" -H "Content-Type: application/json" \
  -d '{"project_id":"<project id>","title":"Order mulch","due_date":"2026-12-01"}'
# {"todo":{"id":"<todo id>","title":"Order mulch","status":"open",...},"next_todo":null}
```

Change a todo: send only the fields that change.

```bash
curl -s -X PATCH "$HOMETODO_URL/api/v1/todos/<todo id>" \
  -H "X-Admin-API-Key: $HOMETODO_KEY" -H "Content-Type: application/json" \
  -d '{"status":"done"}'
```

List the unfinished todos of one project.

```bash
curl -s "$HOMETODO_URL/api/v1/todos?project_id=<project id>&status=open" \
  -H "X-Admin-API-Key: $HOMETODO_KEY"
```

The next section lists every route and rule.

## API

Every route below except `/api/v1/health` needs the admin key in `X-Admin-API-Key`.
`/api/v1/summary` also accepts the read token.
Bodies are JSON, and every response is JSON except a `204`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Liveness probe. Public. Does not touch the database. |
| `GET` | `/api/v1/access` | Key check for the site gate. Returns `{"auth_level":"admin"}`. |
| `GET` | `/api/v1/projects` | Active projects, by name. `?include_archived=true` adds archived ones. |
| `POST` | `/api/v1/projects` | Create: `name` (required), `kind`, `notes`. Returns `201`. |
| `GET` | `/api/v1/projects/:id` | One project, archived or not. |
| `PATCH` | `/api/v1/projects/:id` | Change `name`, `kind`, `notes`, or `archived` (`true` or `false`). |
| `DELETE` | `/api/v1/projects/:id` | Archive. Projects are never deleted; `PATCH {"archived":false}` restores. |
| `GET` | `/api/v1/todos` | Todos in creation order, paged. See below. Sync pulls add `?updated_since=<UTC stamp>&include_deleted=true`. |
| `POST` | `/api/v1/todos` | Create: `project_id` and `title` (required), `notes`, `status`, `due_date`, `due_time`, `cost_cents`, `contact_id`, `remind_at`, `place_id`, `place_trigger`, the repeat rule, `source`, `external_id`, and an optional client `id` (UUID; `409` if taken). Returns `201` with `{todo, next_todo}`. |
| `GET` | `/api/v1/todos/:id` | One todo. Deleted todos are `404` unless `?include_deleted=true`. |
| `PATCH` | `/api/v1/todos/:id` | Change `project_id`, `title`, `notes`, `status`, `due_date`, `due_time`, `cost_cents`, `contact_id`, `remind_at`, `place_id`, `place_trigger`, or the repeat rule. Returns `{todo, next_todo}`. |
| `DELETE` | `/api/v1/todos/:id` | Soft delete: stamps `deleted_at`, hides the row from every normal read. Returns `204`. |
| `GET` | `/api/v1/contacts` | All contacts, by name. |
| `POST` | `/api/v1/contacts` | Create: `name` (required), `role`, `phone`, `email`, `notes`. Returns `201`. |
| `GET` | `/api/v1/contacts/:id` | One contact. |
| `PATCH` | `/api/v1/contacts/:id` | Change any contact field. |
| `DELETE` | `/api/v1/contacts/:id` | Delete. Its todos stay, with `contact_id` cleared. Returns `204`. |
| `GET` | `/api/v1/places` | All saved places, by name. Sync pulls add `?updated_since=<UTC stamp>&include_deleted=true`. |
| `POST` | `/api/v1/places` | Create: `name`, `latitude`, `longitude` (required), `radius_m` (default `150`). Returns `201` with `{place}`. |
| `GET` | `/api/v1/places/:id` | One place. Deleted places are `404` unless `?include_deleted=true`. |
| `PATCH` | `/api/v1/places/:id` | Change `name`, `latitude`, `longitude`, or `radius_m`. Returns `{place}`. |
| `DELETE` | `/api/v1/places/:id` | Soft delete: stamps `deleted_at` and clears `place_id` and `place_trigger` on its todos. Returns `204`. |
| `GET` | `/api/v1/purchases` | All purchases, newest first. |
| `POST` | `/api/v1/purchases` | Create: `title` (required), `url` (http or https only), `category` (free text, up to 40 characters), `price_cents`, `paid_cents`, `bought_on`, `rating` (1 to 5), `worth_it`, `review`. A review field needs `bought_on`, or the answer is `400`. Returns `201` with `{purchase}`; the Worker then reads the link's `og:image` into `image_url`. |
| `GET` | `/api/v1/purchases/:id` | One purchase. |
| `PATCH` | `/api/v1/purchases/:id` | Change any create field. Setting `bought_on` to `null` also clears the review. `reviewed_at` is stamped when a `rating` first lands. A new `url` clears `image_url` and reads the picture again. |
| `DELETE` | `/api/v1/purchases/:id` | Soft delete. Returns `204`. |
| `POST` | `/api/v1/purchases/:id/restore` | Brings a deleted purchase back, for undo. Returns `{purchase}`. |
| `GET` | `/api/v1/calendar-feed` | `{feed}`: `{created_at}` when a feed link is on, else `null`. Never the link itself. |
| `POST` | `/api/v1/calendar-feed` | Makes a new feed link and stops the old one. Returns `201` with `{feed, url}`; this is the only time the link is shown. |
| `DELETE` | `/api/v1/calendar-feed` | Turns the feed off. Returns `204`. |
| `GET` | `/api/calendar/<key>.ics` | The feed itself, outside the admin key: the key in the address is the credential. `text/calendar`, `max-age=900`. A wrong or old key is `404`. |
| `GET` | `/api/v1/summary` | Per active project: `open_count`, `waiting_count`, `done_count`, `overdue_count` (open or waiting todos due before today in the home time zone, counted on the server), `spent_year_cents` (the summed `cost_cents` of done todos completed this calendar year in `HOME_TZ`; todos with no cost count as nothing), and `soonest_due` (the five unfinished todos due soonest). |

Rules the API enforces:

- Ids are UUIDs. The server makes one unless a replica sends its own `id` on create.
- `kind` is one of `house`, `car`, `family`, `admin`, `networking`, `other`, and
  `status` is one of `open`, `waiting`, `done`. Anything else is a `400`.
- `due_date` is a real calendar day as `YYYY-MM-DD`. `cost_cents` is a whole,
  non-negative number of cents. `remind_at` is a date-time with a zone, such as
  `2026-12-01T14:00:00Z`; the server stores it as UTC, and a time with no zone is a `400`.
- `due_time` is `HH:MM` (24-hour, `00:00` to `23:59`) in the owner's local time on
  `due_date`, with no zone. It needs a `due_date` (`400` otherwise), and a change that
  sets `due_date` to `null` clears it too.
- `place_id` names a saved place that is not deleted. `place_trigger` is `arrive` or
  `leave`; it needs a `place_id` (`400` otherwise), defaults to `arrive` when only
  `place_id` is sent, and is cleared when `place_id` is set to `null`.
- A place has `latitude` -90 to 90, `longitude` -180 to 180 (decimal degrees), and
  `radius_m` a whole number of metres from 100 to 2000. iOS does not fire reliably for
  a region under 100 m.
- Setting `status` to `done` stamps `completed_at`; moving away from `done` clears it.
- An unknown field, an empty update, bad JSON, or an id that names no project or
  contact is a `400` that names the field. A second todo with the same `source` and
  `external_id` is a `409`. A missing record is a `404`.
- Send `null` to clear an optional field.
- A repeat rule is `repeat_mode` (`fixed` or `after_done`), `repeat_every` (1 to 366),
  and `repeat_unit` (`day`, `week`, `month`), all three or all `null`. `fixed` needs a
  `due_date`: the next due date is that date plus whole periods, first one after today,
  and a monthly rule keeps its day of month (clamped in short months). `after_done`
  counts one period from today. "Today" is the date in `HOME_TZ`.
- When a todo with a rule moves to `done` (or is created already `done`), the server
  makes the next open todo with the same fields and rule and `recurs_from_id` set, and
  returns it as `next_todo`; otherwise `next_todo` is `null`. A todo gets at most one
  successor, so reopening and finishing it again makes nothing new, unless that
  successor was deleted first (which is what the site's Undo does). The successor
  does not copy `remind_at`; its reminder falls back to its own due date. It does copy
  `due_time`, `place_id`, and `place_trigger`.

`GET /api/v1/todos` takes `project_id`, `status`, and `contact_id` filters, plus `q`
to find text in the title or notes (case-insensitive, up to 200 characters), and hides
todos of archived projects unless `include_archived=true`. It returns
`{"todos": [...], "next_cursor": "..."}`: pass `limit` (1 to 200, default 50) and send
`next_cursor` back as `cursor` for the next page. `next_cursor` is `null` on the last
page.

Every other path answers `401` without the key and `404` with it. There is no login,
signup, or session route.

## Layout

```
frontend/            Next.js static export behind a key gate
  app/               The pages: overview, search, project, todo, contacts
  components/        The access gate, the shell (sidebar and tab bar), and the icons
  lib/api.ts         API calls; attaches the saved key
worker/
  src/index.ts       Routing only
  src/lib/auth.ts    Admin-key and read-token checks
  src/lib/           Input validation, errors, and the page cursor
  src/middleware/    CORS and the admin gate
  src/routes/        Route handlers
  src/db/            SQL, one file per table, plus the summary queries
  migrations/        D1 migrations, applied in order
  test/              Vitest suite, run against the real migrations
```

## Contributing

Issues and pull requests are welcome. Two rules:

1. No real personal data in the repository. Examples use `example.com`.
2. No second user. Multi-user support is out of scope by design, not by omission.

## Licence

MIT. See [LICENSE](LICENSE).
