'use client';

import { useEffect, useState } from 'react';
import { ApiError, createCalendarFeed, deleteCalendarFeed, fetchCalendarFeed, type CalendarFeedStatus } from '../../lib/api';
import { Icon } from '../../components/icons';
import { BUTTON_PRIMARY, BUTTON_QUIET, BUTTON_SECONDARY, CARD, DISPLAY_H1, INPUT, LABEL } from '../../components/ui';
import { formatDay } from '../../lib/todo-format';

/** Calendar apps subscribe to webcal://, and open https:// as a one-time download. */
function webcalOf(url: string): string {
  return url.replace(/^https?:\/\//, 'webcal://');
}

export function SettingsClient() {
  const [status, setStatus] = useState<CalendarFeedStatus | null>(null);
  // Only the hash is stored, so the link exists in the page only right after it is made
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchCalendarFeed()
      .then((loaded) => {
        if (!cancelled) setStatus(loaded);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Could not load the calendar feed.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function makeLink() {
    if (status?.feed && !window.confirm('Make a new link? The old link stops working, so calendars that use it stop updating.')) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const made = await createCalendarFeed();
      setStatus({ feed: made.feed });
      setLink(webcalOf(made.url));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not make a link.');
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    if (!window.confirm('Turn off the calendar feed? Calendars that use the link stop updating.')) return;
    setBusy(true);
    setError(null);
    try {
      await deleteCalendarFeed();
      setStatus({ feed: null });
      setLink(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not turn off the feed.');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError('Could not copy. Select the link and copy it by hand.');
    }
  }

  return (
    <main className="px-4 pb-16 pt-10 sm:px-8 lg:px-16 lg:pt-12">
      <div className="mx-auto flex max-w-2xl flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h1 className={DISPLAY_H1}>Settings</h1>
        </div>

        <section className={`${CARD} flex flex-col gap-4 p-5 sm:p-6`}>
          <div className="flex items-center gap-2">
            <Icon name="calendar" size={18} className="text-accent" />
            <h2 className="font-medium">Calendar feed</h2>
          </div>
          <p className="text-sm text-muted-foreground">
            A private link that shows your open todos with a due date in Apple Calendar, Google Calendar, and any app that reads your phone&apos;s calendars. The feed has
            each todo&apos;s title and project, never its notes. Calendar apps read it again every few hours.
          </p>

          {status === null && !error ? <p className="text-sm text-muted-foreground">Loading...</p> : null}

          {link ? (
            <div className="flex flex-col gap-2">
              <span className={LABEL}>Your link</span>
              <div className="flex gap-2">
                <input className={`${INPUT} font-mono text-[13px]`} value={link} readOnly onFocus={(event) => event.target.select()} aria-label="Calendar feed link" />
                <button type="button" className={BUTTON_SECONDARY} onClick={() => void copy()}>
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-[13px] text-muted-foreground">
                Copy it now. This page cannot show it again; to see a link later, make a new one. Anyone with the link can read the feed, so keep it private.
              </p>
            </div>
          ) : status?.feed ? (
            <p className="text-sm">A link is on, made {formatDay(status.feed.created_at.slice(0, 10))}.</p>
          ) : status ? (
            <p className="text-sm">No link yet.</p>
          ) : null}

          {status ? (
            <div className="flex flex-wrap items-center gap-4">
              <button type="button" className={BUTTON_PRIMARY} onClick={() => void makeLink()} disabled={busy}>
                {status.feed ? 'New link' : 'Make a link'}
              </button>
              {status.feed ? (
                <button type="button" className={`${BUTTON_QUIET} hover:text-danger`} onClick={() => void turnOff()} disabled={busy}>
                  Turn off
                </button>
              ) : null}
            </div>
          ) : null}

          {error ? <p className="text-sm text-danger">{error}</p> : null}

          <div className="flex flex-col gap-1.5 border-t border-divider pt-4 text-[13px] text-muted-foreground">
            <span className={LABEL}>How to subscribe</span>
            <p>iPhone: tap the link in Safari or Notes, then Subscribe. Or Settings, Apps, Calendar, Calendar Accounts, Add Account, Other, Add Subscribed Calendar.</p>
            <p>Mac: Calendar, File, New Calendar Subscription, then paste the link.</p>
            <p>Google Calendar (web): Other calendars, +, From URL, then paste the link with https:// in place of webcal://.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
