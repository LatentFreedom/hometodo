# PRD - Home Todos

## What this is

Home Todos is a small, self-hosted tracker for the work of running a household.
It holds the tasks that do not belong in a code issue tracker: the contractor who
must quote the roof, the gutter that leaks in heavy rain, the car service that is
due, the form that must be filed, the person you promised to call back.

One person owns an installation. It is a single-admin app, not a team tool.

## Why it exists

Household work is tracked badly by the tools people already have.

- A notes app loses the structure. There is no due date, no cost, no status.
- A code issue tracker has no place for a phone number, a street address, or a
  quoted price, and pushing private household detail into a public tracker is a
  privacy problem, not an inconvenience.
- A reminders app forgets who you called and what they charged.

Home Todos keeps three things together that the other tools split apart: the area
of life a task belongs to, the task itself, and the person you call about it.

## Who it is for

The owner of one home, one car, and one pile of life admin, who is willing to run a
small app on their own infrastructure. A second audience is anyone who wants to fork
it: the whole point of the MIT licence and the ten-minute deploy path in `README.md`
is that a stranger can stand up their own copy with their own database.

## Model

Five records.

**Project** - an area of life that collects work. A project has a kind: `house`,
`car`, `family`, `admin`, `networking`, or `other`. Projects can be archived rather
than deleted, because the history of a finished renovation is worth keeping.

**Todo** - one unit of work inside a project. It has a status of `open`, `waiting`,
or `done`. `waiting` is deliberate and load-bearing: most household work is blocked
on somebody else, and a tracker that only has open and done cannot tell "I have not
started" from "I am waiting for a quote". A todo can carry a due date, an expected
or actual cost in cents, and a link to the contact responsible for it.
A todo can also repeat: on a schedule counted from its due date (trash night every
Tuesday), or a set time after it is finished (the furnace filter 90 days later).
Finishing a repeating todo makes the next one on the server, so every client gets it.

**Contact** - a person or business tied to the work. A roofer, a mechanic, a county
office, a neighbour. Name, role, phone, email, and free notes.

**Purchase** - a thing the owner wants to buy, and later a look back on it.
It has a title, a link, and an expected price while it is wanted.
When it is bought it gets the buy date and the amount paid.
After that the owner rates it from 1 to 5 stars, marks it worth it or not, and writes a short review.
The stage (want, bought, reviewed) is read from those fields and never stored on its own.

**Goal** - something the owner means to do in a given year, such as a race to run or a certification to earn.
It has a year, a category (plain text, such as Health or Finance), a title, notes, and a done state.
The page shows one year at a time, grouped by category.

## Privacy

This repository is public. Every record above is private data and lives only in the
owner's own D1 database. Nothing in this repository - no fixture, no seed, no test -
carries a real name, address, phone number, or price.

## Stack

Next.js static export on Cloudflare Pages, a Cloudflare Worker for the API, and D1
for storage. Access is one admin key held as a Cloudflare secret: no accounts, no
login, and no signup path.

## Scope

In scope, in order:

1. Schema and the admin-key gate (this repository's first release).
2. A Worker API: CRUD over the three records, plus a read-only summary endpoint that
   another application can call with a bearer token.
3. A web interface: project cards, a per-project todo list, and a contacts page.
4. A one-time import from an existing reminders export.
5. Reminders: a todo can carry an exact "remind me" time, or fall back to the morning
   of its due date. The app builds no clock, email, or push of its own, and it sends
   no data to any other service. A client that reads the todos, such as the owner's
   phone app, sets the reminder on its own device.

6. Search, undo, and quick add. Search finds todos across projects. Undo reopens a todo
   right after it is marked done. Quick add suggests a project from the words typed.

7. Purchases: a wish list that turns into a record of what was worth buying.
   A bought item asks for a review 14 days after the buy date.
   The card shows the picture the shop's page names for itself (its og:image).
   To find it, the Worker fetches the item's link once after a save.
   That fetch is the one time the app contacts another site, and it sends only the link the owner saved.

8. Goals: yearly goals by category, with a year picker and a done count.
   They moved here from the owner's portfolio dashboard in December 2026, because they are personal.

Out of scope, and intended to stay out: multiple users, sharing, team permissions,
a mobile app inside this repository, and a notification sender inside this app.
Slancio, the owner's separate iOS app, is a client of the API and lives in its own repository.
Calendar sync is out of scope pending the owner's decision on a calendar feed (roadmap todo #4228).

## Success

The owner stops keeping household work in a notes app, and a stranger can clone the
repository and reach a working deploy without asking a question.
