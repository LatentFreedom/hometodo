'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiError, createPurchase, deletePurchase, fetchPurchases, restorePurchase, updatePurchase, type Purchase, type PurchaseInput } from '../../lib/api';
import { Icon } from '../../components/icons';
import { useUndo } from '../../components/undo-toast';
import { BUTTON_PRIMARY, BUTTON_QUIET, BUTTON_SECONDARY, CARD, DISPLAY_H1, INPUT, LABEL } from '../../components/ui';
import { formatCost, formatDay, parseDollars, todayLocal } from '../../lib/todo-format';

// Long enough to have used the thing, short enough that the purchase is still fresh in mind
const REVIEW_AFTER_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

type Stage = 'ready' | 'want' | 'bought' | 'reviewed';

const SECTIONS: { stage: Stage; title: string; hint: string }[] = [
  { stage: 'ready', title: 'Ready to review', hint: `Bought ${REVIEW_AFTER_DAYS} or more days ago. Was it worth it?` },
  { stage: 'want', title: 'Want', hint: 'Things you are thinking about buying.' },
  { stage: 'bought', title: 'Bought', hint: `A review prompt comes ${REVIEW_AFTER_DAYS} days after the buy date.` },
  { stage: 'reviewed', title: 'Reviewed', hint: 'Your look back at what you bought.' },
];

function daysSince(day: string, today: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return Math.round((new Date(ty ?? 0, (tm ?? 1) - 1, td).getTime() - new Date(y ?? 0, (m ?? 1) - 1, d).getTime()) / DAY_MS);
}

/** The stage is read from the data, the same rule as the worker's table comment. */
function stageOf(purchase: Purchase, today: string): Stage {
  if (purchase.reviewed_at) return 'reviewed';
  if (!purchase.bought_on) return 'want';
  return daysSince(purchase.bought_on, today) >= REVIEW_AFTER_DAYS ? 'ready' : 'bought';
}

/** "amazon.com" for a product link, so a card says where the item is without the long address. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Suggestions for the category box, so the same group keeps the same spelling. */
const CATEGORY_LIST_ID = 'purchase-categories';

function CategorySuggestions({ categories }: { categories: string[] }) {
  return (
    <datalist id={CATEGORY_LIST_ID}>
      {categories.map((category) => (
        <option key={category} value={category} />
      ))}
    </datalist>
  );
}

type StageFilter = 'all' | 'want' | 'bought' | 'reviewed';

const STAGE_FILTERS: { value: StageFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'want', label: 'Want' },
  { value: 'bought', label: 'Bought' },
  { value: 'reviewed', label: 'Reviewed' },
];

// "Bought" covers both bought sections: waiting for the review prompt and ready for it
const STAGES_FOR_FILTER: Record<StageFilter, Stage[]> = {
  all: ['ready', 'want', 'bought', 'reviewed'],
  want: ['want'],
  bought: ['ready', 'bought'],
  reviewed: ['reviewed'],
};

// A sentinel, not a category name: an item with no category is filtered under it
const NO_CATEGORY = '';

function chip(active: boolean): string {
  return `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors ${
    active ? 'border-accent bg-accent-soft text-accent' : 'border-border text-muted-foreground hover:text-foreground'
  }`;
}

function centsToText(cents: number | null): string {
  return cents === null ? '' : (cents / 100).toFixed(2);
}

function Stars({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5 text-accent" aria-label={`${rating} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <svg key={value} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={value <= rating ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round">
          <path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z" />
        </svg>
      ))}
    </span>
  );
}

function WorthMark({ worth }: { worth: number | null }) {
  if (worth === null) return null;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium ${worth ? 'bg-accent-soft text-accent' : 'bg-danger/10 text-danger'}`}
    >
      {worth ? 'Worth it' : 'Not worth it'}
    </span>
  );
}

/** The fields of the item itself: what it is, where to get it, and what it costs. */
function DetailsForm({ purchase, busy, onSave, onCancel }: { purchase: Purchase; busy: boolean; onSave: (changes: Partial<PurchaseInput>) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(purchase.title);
  const [url, setUrl] = useState(purchase.url ?? '');
  const [category, setCategory] = useState(purchase.category ?? '');
  const [price, setPrice] = useState(centsToText(purchase.price_cents));
  const [boughtOn, setBoughtOn] = useState(purchase.bought_on ?? '');
  const [paid, setPaid] = useState(centsToText(purchase.paid_cents));
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const priceCents = parseDollars(price);
        const paidCents = parseDollars(paid);
        if (priceCents === undefined || paidCents === undefined) return setProblem('Enter a price such as 24.99.');
        if (purchase.reviewed_at && boughtOn === '' && !window.confirm('Clearing the bought date also deletes your review. Continue?')) return;
        onSave({ title: title.trim(), url: url.trim() || null, category: category.trim() || null, price_cents: priceCents, bought_on: boughtOn || null, paid_cents: paidCents });
      }}
    >
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Name</span>
        <input className={INPUT} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Link</span>
        <input className={INPUT} type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Category</span>
        <input className={INPUT} list={CATEGORY_LIST_ID} value={category} onChange={(event) => setCategory(event.target.value)} maxLength={40} placeholder="Home, Gear, Gift..." />
      </label>
      <div className="grid grid-cols-3 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Price</span>
          <input className={INPUT} inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="0.00" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Bought</span>
          <input className={INPUT} type="date" value={boughtOn} onChange={(event) => setBoughtOn(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Paid</span>
          <input className={INPUT} inputMode="decimal" value={paid} onChange={(event) => setPaid(event.target.value)} placeholder="0.00" />
        </label>
      </div>
      {problem ? <p className="text-sm text-danger">{problem}</p> : null}
      <div className="flex items-center gap-3">
        <button type="submit" className={BUTTON_PRIMARY} disabled={busy}>
          Save
        </button>
        <button type="button" className={BUTTON_QUIET} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Marks an item bought: the day defaults to today and the amount to the listed price. */
function BoughtForm({ purchase, busy, onSave, onCancel }: { purchase: Purchase; busy: boolean; onSave: (changes: Partial<PurchaseInput>) => void; onCancel: () => void }) {
  const [boughtOn, setBoughtOn] = useState(todayLocal());
  const [paid, setPaid] = useState(centsToText(purchase.price_cents));
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const paidCents = parseDollars(paid);
        if (paidCents === undefined) return setProblem('Enter an amount such as 24.99.');
        if (!boughtOn) return setProblem('Pick the day you bought it.');
        onSave({ bought_on: boughtOn, paid_cents: paidCents });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Bought on</span>
          <input className={INPUT} type="date" value={boughtOn} max={todayLocal()} onChange={(event) => setBoughtOn(event.target.value)} required />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>Paid</span>
          <input className={INPUT} inputMode="decimal" value={paid} onChange={(event) => setPaid(event.target.value)} placeholder="0.00" />
        </label>
      </div>
      {problem ? <p className="text-sm text-danger">{problem}</p> : null}
      <div className="flex items-center gap-3">
        <button type="submit" className={BUTTON_PRIMARY} disabled={busy}>
          Mark bought
        </button>
        <button type="button" className={BUTTON_QUIET} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ReviewForm({ purchase, busy, onSave, onCancel }: { purchase: Purchase; busy: boolean; onSave: (changes: Partial<PurchaseInput>) => void; onCancel: () => void }) {
  const [rating, setRating] = useState<number>(purchase.rating ?? 0);
  const [worth, setWorth] = useState<boolean | null>(purchase.worth_it === null ? null : purchase.worth_it === 1);
  const [review, setReview] = useState(purchase.review ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const toggle = (active: boolean) =>
    `inline-flex min-h-10 items-center rounded-full border px-4 text-sm transition-colors ${active ? 'border-accent bg-accent-soft text-accent' : 'border-border text-foreground/80 hover:border-accent'}`;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (rating < 1) return setProblem('Pick 1 to 5 stars.');
        onSave({ rating, worth_it: worth, review: review.trim() || null });
      }}
    >
      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>Rating</span>
        <div className="flex gap-1" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={rating === value}
              aria-label={`${value} ${value === 1 ? 'star' : 'stars'}`}
              onClick={() => setRating(value)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-accent hover:bg-muted"
            >
              <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden="true" fill={value <= rating ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round">
                <path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z" />
              </svg>
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>Was it worth it?</span>
        <div className="flex gap-2">
          <button type="button" aria-pressed={worth === true} className={toggle(worth === true)} onClick={() => setWorth(worth === true ? null : true)}>
            Worth it
          </button>
          <button type="button" aria-pressed={worth === false} className={toggle(worth === false)} onClick={() => setWorth(worth === false ? null : false)}>
            Not worth it
          </button>
        </div>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Review</span>
        <textarea
          className={`${INPUT} min-h-24`}
          value={review}
          onChange={(event) => setReview(event.target.value)}
          maxLength={4000}
          placeholder="How has it held up? Would you buy it again?"
        />
      </label>
      {problem ? <p className="text-sm text-danger">{problem}</p> : null}
      <div className="flex items-center gap-3">
        <button type="submit" className={BUTTON_PRIMARY} disabled={busy}>
          Save review
        </button>
        <button type="button" className={BUTTON_QUIET} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * The shop's own preview picture, shown by address only. no-referrer keeps the page
 * address out of the shop's logs; a picture that will not load falls back to the icon.
 */
function Thumbnail({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Icon name="bag" size={24} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a static export has no image optimiser, and the picture lives on the shop's host
    <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-14 w-14 shrink-0 rounded-xl bg-muted object-cover" />
  );
}

type Mode = 'view' | 'details' | 'bought' | 'review';

function PurchaseCard({
  purchase,
  stage,
  onSaved,
  onDelete,
}: {
  purchase: Purchase;
  stage: Stage;
  onSaved: (purchase: Purchase) => void;
  onDelete: (purchase: Purchase) => void;
}) {
  const [mode, setMode] = useState<Mode>('view');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const price = formatCost(purchase.bought_on ? (purchase.paid_cents ?? purchase.price_cents) : purchase.price_cents);

  async function save(changes: Partial<PurchaseInput>) {
    setBusy(true);
    setError(null);
    try {
      const { purchase: saved } = await updatePurchase(purchase.id, changes);
      onSaved(saved);
      setMode('view');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const formProps = { purchase, busy, onSave: (changes: Partial<PurchaseInput>) => void save(changes), onCancel: () => setMode('view') };

  return (
    <li className={`${CARD} flex flex-col gap-4 p-5 ${stage === 'ready' ? 'border-accent/60' : ''}`}>
      <div className="flex items-start gap-4">
        <Thumbnail key={purchase.image_url ?? 'none'} src={purchase.image_url} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="break-words font-medium leading-snug">{purchase.title}</span>
          {purchase.category ? <span className="w-fit rounded-full bg-muted px-2 py-0.5 text-[12px] text-muted-foreground">{purchase.category}</span> : null}
          {purchase.url ? (
            <a
              href={purchase.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit max-w-full items-center gap-1 text-[13px] text-muted-foreground hover:text-accent"
            >
              <span className="truncate">{hostOf(purchase.url)}</span>
              <Icon name="external" size={13} />
            </a>
          ) : null}
          {purchase.bought_on ? <span className="text-[13px] text-muted-foreground">Bought {formatDay(purchase.bought_on)}</span> : null}
        </div>
        {price ? <span className="shrink-0 font-medium tabular-nums">{price}</span> : null}
      </div>

      {stage === 'reviewed' && purchase.rating !== null && mode === 'view' ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <Stars rating={purchase.rating} />
            <WorthMark worth={purchase.worth_it} />
          </div>
          {purchase.review ? <p className="line-clamp-3 whitespace-pre-line text-sm text-foreground/80">{purchase.review}</p> : null}
        </div>
      ) : null}

      {mode === 'details' ? <DetailsForm {...formProps} /> : null}
      {mode === 'bought' ? <BoughtForm {...formProps} /> : null}
      {mode === 'review' ? <ReviewForm {...formProps} /> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}

      {mode === 'view' ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {stage === 'want' ? (
            <button type="button" className={BUTTON_SECONDARY} onClick={() => setMode('bought')}>
              <Icon name="done" size={16} />I bought it
            </button>
          ) : null}
          {stage === 'ready' ? (
            <button type="button" className={BUTTON_PRIMARY} onClick={() => setMode('review')}>
              <Icon name="star" size={16} />
              Review it
            </button>
          ) : null}
          {stage === 'bought' ? (
            <button type="button" className={BUTTON_QUIET} onClick={() => setMode('review')}>
              Review now
            </button>
          ) : null}
          {stage === 'reviewed' ? (
            <button type="button" className={BUTTON_QUIET} onClick={() => setMode('review')}>
              Edit review
            </button>
          ) : null}
          <button type="button" className={BUTTON_QUIET} onClick={() => setMode('details')}>
            Edit
          </button>
          <button type="button" className={`${BUTTON_QUIET} ml-auto`} onClick={() => onDelete(purchase)}>
            Delete
          </button>
        </div>
      ) : null}
    </li>
  );
}

function AddForm({ onAdded, defaultCategory }: { onAdded: (purchase: Purchase) => void; defaultCategory: string }) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState(defaultCategory);
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const priceCents = parseDollars(price);
    if (priceCents === undefined) return setError('Enter a price such as 24.99.');
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { purchase } = await createPurchase({ title: title.trim(), url: url.trim() || null, category: category.trim() || null, price_cents: priceCents });
      onAdded(purchase);
      setTitle('');
      setUrl('');
      setPrice('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className={`${CARD} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr_1fr_auto]">
        <input className={INPUT} aria-label="What do you want to buy?" placeholder="What do you want to buy?" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
        <input className={INPUT} aria-label="Link" type="url" placeholder="Link (optional)" value={url} onChange={(event) => setUrl(event.target.value)} />
        <input className={INPUT} aria-label="Category" list={CATEGORY_LIST_ID} placeholder="Category" value={category} onChange={(event) => setCategory(event.target.value)} maxLength={40} />
        <input className={INPUT} aria-label="Price" inputMode="decimal" placeholder="Price" value={price} onChange={(event) => setPrice(event.target.value)} />
        <button type="submit" className={BUTTON_PRIMARY} disabled={busy}>
          <Icon name="plus" size={16} />
          Add
        </button>
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </form>
  );
}

export function PurchasesClient() {
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  // null shows every category; NO_CATEGORY shows the items that have none
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const offerUndo = useUndo();
  const today = todayLocal();

  useEffect(() => {
    let cancelled = false;
    fetchPurchases()
      .then(({ purchases: loaded }) => {
        if (!cancelled) setPurchases(loaded);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Could not load purchases.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Counts follow the stage filter, so each chip says how many it would show
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const purchase of purchases ?? []) {
      if (!STAGES_FOR_FILTER[stageFilter].includes(stageOf(purchase, today))) continue;
      const key = purchase.category ?? NO_CATEGORY;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [purchases, stageFilter, today]);

  const categories = useMemo(
    () => [...new Set((purchases ?? []).map((purchase) => purchase.category).filter((category): category is string => category !== null))].sort((a, b) => a.localeCompare(b)),
    [purchases],
  );

  const grouped = useMemo(() => {
    const groups: Record<Stage, Purchase[]> = { ready: [], want: [], bought: [], reviewed: [] };
    for (const purchase of purchases ?? []) {
      if (categoryFilter !== null && (purchase.category ?? NO_CATEGORY) !== categoryFilter) continue;
      groups[stageOf(purchase, today)].push(purchase);
    }
    // The longest-waiting review first; the latest buy and the latest review first elsewhere
    groups.ready.sort((a, b) => (a.bought_on ?? '').localeCompare(b.bought_on ?? ''));
    groups.bought.sort((a, b) => (b.bought_on ?? '').localeCompare(a.bought_on ?? ''));
    groups.reviewed.sort((a, b) => (b.reviewed_at ?? '').localeCompare(a.reviewed_at ?? ''));
    return groups;
  }, [purchases, today, categoryFilter]);

  const visibleStages = STAGES_FOR_FILTER[stageFilter];
  const shownCount = visibleStages.reduce((total, stage) => total + grouped[stage].length, 0);
  const totalInStage = [...categoryCounts.values()].reduce((total, count) => total + count, 0);

  const worthCount = grouped.reviewed.filter((purchase) => purchase.worth_it === 1).length;
  const judgedCount = grouped.reviewed.filter((purchase) => purchase.worth_it !== null).length;

  const replace = (saved: Purchase) => setPurchases((current) => (current ?? []).map((item) => (item.id === saved.id ? saved : item)));

  async function remove(purchase: Purchase) {
    try {
      await deletePurchase(purchase.id);
      setPurchases((current) => (current ?? []).filter((item) => item.id !== purchase.id));
      offerUndo(`Deleted: ${purchase.title}`, async () => {
        const { purchase: restored } = await restorePurchase(purchase.id);
        setPurchases((current) => [restored, ...(current ?? []).filter((item) => item.id !== restored.id)]);
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete.');
    }
  }

  return (
    <main className="px-4 pb-16 pt-10 sm:px-8 lg:px-16 lg:pt-12">
      <div className="mx-auto flex max-w-4xl flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h1 className={DISPLAY_H1}>Purchases</h1>
          <p className="text-muted-foreground">Keep what you want to buy, then look back on whether it was worth it.</p>
        </div>

        <CategorySuggestions categories={categories} />
        <AddForm
          key={categoryFilter ?? 'all'}
          defaultCategory={categoryFilter ?? ''}
          onAdded={(purchase) => setPurchases((current) => [purchase, ...(current ?? [])])}
        />

        {purchases !== null && purchases.length > 0 ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
              {STAGE_FILTERS.map(({ value, label }) => (
                <button key={value} type="button" aria-pressed={stageFilter === value} className={chip(stageFilter === value)} onClick={() => setStageFilter(value)}>
                  {label}
                </button>
              ))}
            </div>
            {categoryCounts.size > 1 || categoryFilter !== null ? (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
                <button type="button" aria-pressed={categoryFilter === null} className={chip(categoryFilter === null)} onClick={() => setCategoryFilter(null)}>
                  All categories <span className="opacity-60">{totalInStage}</span>
                </button>
                {[...categories, NO_CATEGORY]
                  // An empty chip only adds noise, unless it is the one selected
                  .filter((category) => (categoryCounts.get(category) ?? 0) > 0 || categoryFilter === category)
                  .map((category) => (
                    <button
                      key={category || 'none'}
                      type="button"
                      aria-pressed={categoryFilter === category}
                      className={chip(categoryFilter === category)}
                      onClick={() => setCategoryFilter(categoryFilter === category ? null : category)}
                    >
                      {category || 'No category'} <span className="opacity-60">{categoryCounts.get(category) ?? 0}</span>
                    </button>
                  ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? <p className="text-sm text-danger">{error}</p> : null}

        {purchases !== null && purchases.length === 0 ? <p className="text-sm text-muted-foreground">Nothing here yet. Add the first thing you have your eye on.</p> : null}

        {purchases !== null && purchases.length > 0 && shownCount === 0 ? <p className="text-sm text-muted-foreground">Nothing matches these filters.</p> : null}

        {SECTIONS.map(({ stage, title, hint }) =>
          visibleStages.includes(stage) && grouped[stage].length > 0 ? (
            <section key={stage} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className={LABEL}>
                  {title} <span className="ml-1 text-foreground/60">{grouped[stage].length}</span>
                </h2>
                <span className="text-[13px] text-muted-foreground">
                  {stage === 'reviewed' && judgedCount > 0 ? `${worthCount} of ${judgedCount} worth it` : hint}
                </span>
              </div>
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {grouped[stage].map((purchase) => (
                  <PurchaseCard key={purchase.id} purchase={purchase} stage={stage} onSaved={replace} onDelete={(item) => void remove(item)} />
                ))}
              </ul>
            </section>
          ) : null,
        )}
      </div>
    </main>
  );
}
