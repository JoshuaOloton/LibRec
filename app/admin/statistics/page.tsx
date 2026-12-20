import type { Metadata } from "next";
import Link from "next/link";
import { genreLabel } from "@/lib/utils";
import {
  getStatistics,
  isRange,
  RANGE_LABEL,
  RANGES,
  type ActivityBucket,
  type RankedBook,
  type ReasonKind,
  type Statistics,
} from "@/server/services/statistics";

export const metadata: Metadata = { title: "Statistics" };
// Always computed from the current interactions and log.
export const dynamic = "force-dynamic";

const RANKED_SHOWN = 5;
const UNSEEN_SHOWN = 8;

// HYBRID rows are produced by the LightFM model (DECISIONS 2026-12-20).
const SOURCE_LABEL = { CONTENT: "Content-based", COLLABORATIVE: "Collaborative", HYBRID: "LightFM (hybrid)" } as const;

const REASON: Record<ReasonKind, { label: string; colour: string }> = {
  rated: { label: "Because you rated", colour: "var(--sel)" },
  borrowed: { label: "Similar to a borrowed book", colour: "var(--accent-fill)" },
  "similar-readers": { label: "Similar readers", colour: "var(--amber)" },
  interest: { label: "Matches interests", colour: "var(--legend4)" },
  "similar-to": { label: "More like this (book page)", colour: "var(--bar2)" },
};

const SOURCE_COLOUR = { CONTENT: "var(--accent-fill)", COLLABORATIVE: "var(--sel)", HYBRID: "var(--amber)" } as const;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (n: number) => n.toLocaleString("en");
const monthYear = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" });

export default async function StatisticsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { range: raw } = await searchParams;
  const range = isRange(raw) ? raw : "all";
  const s = await getStatistics(range);
  const t = s.totals;
  const inRange = range === "all" ? "all time" : RANGE_LABEL[range].toLowerCase();

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[34px]">Statistics</h1>
          <p className="text-[15px] text-ink-3">How the library is being used.</p>
        </div>
        {/* Equal-width options that never wrap their labels: four in a row where they fit, two by two on narrow phones. */}
        <nav aria-label="Time range" className="seg-track grid w-full grid-cols-2 min-[480px]:grid-cols-4 sm:w-auto">
          {RANGES.map((r) => (
            <Link
              key={r}
              href={r === "all" ? "/admin/statistics" : `/admin/statistics?range=${r}`}
              aria-current={r === range ? "true" : undefined}
              className="seg inline-flex min-h-10 items-center justify-center text-sm whitespace-nowrap"
              scroll={false}
            >
              {RANGE_LABEL[r]}
            </Link>
          ))}
        </nav>
      </div>

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3.5">
        <Kpi label="Books" value={num(t.books)} note="in the catalogue" />
        <Kpi label="Members" value={num(t.patrons)} note="patron accounts" />
        <Kpi label="Borrows" value={num(t.borrows)} note={inRange} />
        <Kpi label="Ratings" value={num(t.ratings)} note={inRange} />
      </dl>

      <Activity s={s} />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-5">
        <section className="panel" aria-labelledby="most-borrowed">
          <h2 id="most-borrowed" className="text-xl">
            Most borrowed
          </h2>
          <Ranking rows={s.mostBorrowed} colour="var(--accent-fill)" empty="No borrows in this period." />
        </section>
        <section className="panel" aria-labelledby="most-rated">
          <h2 id="most-rated" className="text-xl">
            Most rated
          </h2>
          <Ranking rows={s.mostRated} colour="var(--sel)" showMean empty="No ratings in this period." />
        </section>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-5">
        <section className="panel" aria-labelledby="shown">
          <h2 id="shown" className="text-xl">
            What members are being shown
          </h2>
          {s.reasonMix.length === 0 ? (
            <p className="text-sm text-muted">No suggestions with a stored reason in this period. Open Your shelf as a patron to create some.</p>
          ) : (
            <>
              <p className="text-sm text-muted">Share of suggestions by the reason given.</p>
              <Mix parts={s.reasonMix.map((m) => ({ key: m.kind, label: REASON[m.kind].label, colour: REASON[m.kind].colour, share: m.share, count: m.count }))} />
            </>
          )}
          {s.sourceMix.length > 0 && (
            <>
              <h3 className="mt-2 text-base">Which part of the recommender chose them</h3>
              <p className="-mt-2 text-sm text-muted">From the recommendation log, for the attribution analysis.</p>
              <Mix parts={s.sourceMix.map((m) => ({ key: m.source, label: SOURCE_LABEL[m.source], colour: SOURCE_COLOUR[m.source], share: m.share, count: m.count }))} />
            </>
          )}
        </section>

        <section className="panel" aria-labelledby="unseen">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="unseen" className="text-xl">
              Not borrowed or rated yet
            </h2>
            <Link href="/admin/books" className="text-sm font-semibold text-accent hover:text-accent-hover">
              Manage →
            </Link>
          </div>
          <p className="text-sm text-muted">
            {num(s.unreadHoldings.count)} of {num(t.books)} books ({pct(s.unreadHoldings.share)}) nobody has found yet. Worth
            featuring or reviewing.
          </p>
          {s.unreadHoldings.sample.length > 0 && (
            <ul className="flex flex-col">
              {s.unreadHoldings.sample.slice(0, UNSEEN_SHOWN).map((b) => (
                <li key={b.bookId} className="flex justify-between gap-2.5 border-b border-line-3 py-2.5 text-sm last:border-b-0">
                  <Link href={`/book/${b.bookId}`} className="min-w-0 truncate font-semibold hover:text-accent">
                    {b.title}
                  </Link>
                  <span className="whitespace-nowrap text-muted">
                    {b.genres[0] ? `${genreLabel(b.genres[0])} · ` : ""}added {monthYear.format(b.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="kpi">
      <dt className="text-[13px] font-semibold text-muted">{label}</dt>
      <dd className="font-serif text-[32px] font-semibold tracking-[-0.01em]">{value}</dd>
      <dd className="text-[13px] font-medium text-pos">{note}</dd>
    </div>
  );
}

function bucketLabel(b: ActivityBucket, unit: "week" | "month", spansYears: boolean) {
  const opts: Intl.DateTimeFormatOptions =
    unit === "week" ? { day: "numeric", month: "short" } : spansYears ? { month: "short", year: "2-digit" } : { month: "short" };
  return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC" }).format(b.start);
}

/**
 * The query returns only weeks or months that had activity. Fill the quiet ones with zeros, so evenly spaced bars mean
 * evenly spaced time (otherwise Jun 2025 → Dec 2026 would look like one step).
 */
function withEmptyBuckets(buckets: ActivityBucket[], unit: "week" | "month"): ActivityBucket[] {
  if (buckets.length < 2) return buckets;
  const byStart = new Map(buckets.map((b) => [b.start.getTime(), b]));
  const out: ActivityBucket[] = [];
  const end = buckets[buckets.length - 1].start.getTime();
  for (let d = new Date(buckets[0].start); d.getTime() <= end; ) {
    out.push(byStart.get(d.getTime()) ?? { start: new Date(d), borrows: 0, ratings: 0 });
    d = unit === "week" ? new Date(d.getTime() + 7 * 86_400_000) : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  }
  return out;
}

/** Borrows and ratings over the range, as paired bars; the figures are also in a table under "Show the numbers". */
function Activity({ s }: { s: Statistics }) {
  const { unit } = s.activity;
  const buckets = withEmptyBuckets(s.activity.buckets, unit);
  const max = Math.max(1, ...buckets.map((b) => Math.max(b.borrows, b.ratings)));
  const spansYears = new Set(buckets.map((b) => b.start.getUTCFullYear())).size > 1;
  // Keep the axis readable: at most about 12 labels, and about 4 on phones (a subset of the same labels).
  const every = Math.max(1, Math.ceil(buckets.length / 12));
  const everyPhone = every * Math.max(1, Math.ceil(buckets.length / every / 4));
  // Many months (all time) on a phone: narrow gaps, or the gaps take most of the width and the bars become hairlines.
  const dense = buckets.length > 16;
  const columnGap = dense ? "gap-0.5 sm:gap-1.5" : "gap-1.5 sm:gap-2.5";
  const label = `Borrows and ratings per ${unit}, ${RANGE_LABEL[s.range].toLowerCase()}`;
  const synthetic = s.interactionsOverTime.some((m) => m.synthetic > 0);

  return (
    <section className="panel" aria-labelledby="activity">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="activity" className="text-xl">
          Activity over time
        </h2>
        <div className="flex gap-4 text-[13px] font-medium text-ink-2">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-sm bg-accent-fill" />
            Borrows
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-sm bg-bar2" />
            Ratings
          </span>
        </div>
      </div>
      {buckets.length === 0 ? (
        <p className="text-sm text-muted">No borrows or ratings in this period.</p>
      ) : (
        <>
          <div role="img" aria-label={label} className={`flex h-[220px] items-end border-b border-line-2 px-1 ${columnGap}`}>
            {buckets.map((b) => (
              <div key={b.start.toISOString()} className={`flex h-full min-w-0 flex-1 items-end justify-center ${dense ? "gap-px" : "gap-[3px]"}`} title={`${bucketLabel(b, unit, spansYears)}: ${b.borrows} borrows, ${b.ratings} ratings`}>
                <div className="w-[42%] max-w-[18px] rounded-t bg-accent-fill" style={{ height: `${(b.borrows / max) * 100}%` }} />
                <div className="w-[42%] max-w-[18px] rounded-t bg-bar2" style={{ height: `${(b.ratings / max) * 100}%` }} />
              </div>
            ))}
          </div>
          {/* Labels float over their column instead of sizing it, so a long label can't widen the axis past the bars (and
              the page past the screen). The first and last labels are anchored inward so they stay inside the card. */}
          <div aria-hidden className={`flex h-4 px-1 ${columnGap}`}>
            {buckets.map((b, i) => {
              const shown = i % every === 0;
              const last = buckets.length - 1;
              const anchor = last > 0 && i === 0 ? "left-0" : last > 0 && i === last ? "right-0" : "left-1/2 -translate-x-1/2";
              return (
                <span key={b.start.toISOString()} className="relative min-w-0 flex-1">
                  {shown && (
                    <span
                      className={`absolute top-0 ${anchor} text-xs font-medium whitespace-nowrap text-muted ${i % everyPhone === 0 ? "" : "max-[760px]:hidden"}`}
                    >
                      {bucketLabel(b, unit, spansYears)}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        </>
      )}
      {synthetic && (
        <p className="text-[13px] text-muted">
          Dataset timestamps are synthetic: borrows and ratings loaded from the dataset were given dates between September
          2024 and June 2025, so that period says nothing about real library use.
        </p>
      )}
      <details className="text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent">Show the numbers</summary>
        <table className="data-table mt-2 w-full">
          <caption className="sr-only">Interactions per month, all time</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col" className="text-right">
                Synthetic dates
              </th>
              <th scope="col" className="text-right">
                Recorded in the app
              </th>
            </tr>
          </thead>
          <tbody>
            {s.interactionsOverTime.map((m) => (
              <tr key={m.month}>
                <td>{m.month}</td>
                <td className="text-right tabular-nums">{num(m.synthetic)}</td>
                <td className="text-right tabular-nums">{num(m.recorded)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function Ranking({ rows, colour, showMean = false, empty }: { rows: RankedBook[]; colour: string; showMean?: boolean; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  const shown = rows.slice(0, RANKED_SHOWN);
  const max = shown[0].count;
  return (
    <ol className="flex flex-col gap-3.5">
      {shown.map((r) => (
        <li key={r.bookId} className="flex flex-col gap-1.5">
          <div className="flex justify-between gap-2 text-sm font-medium">
            <Link href={`/book/${r.bookId}`} className="min-w-0 truncate hover:text-accent">
              {r.title}
            </Link>
            <span className="whitespace-nowrap">
              <b>{num(r.count)}</b>
              {showMean && r.meanRating !== undefined && <span className="text-muted"> · {r.meanRating.toFixed(1)}★ avg</span>}
            </span>
          </div>
          <div aria-hidden className="h-2 rounded-full bg-line-3">
            <div className="h-2 rounded-full" style={{ width: `${(r.count / max) * 100}%`, background: colour }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function Mix({ parts }: { parts: { key: string; label: string; colour: string; share: number; count: number }[] }) {
  const summary = parts.map((p) => `${p.label} ${pct(p.share)}`).join(", ");
  return (
    <>
      <div role="img" aria-label={summary} className="flex h-[22px] gap-0.5 overflow-hidden rounded-md">
        {parts.map((p) => (
          <div key={p.key} style={{ width: `${p.share * 100}%`, background: p.colour }} />
        ))}
      </div>
      <ul className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-sm font-medium min-[420px]:grid-cols-2">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2" title={`${num(p.count)} suggestions`}>
            <span aria-hidden className="size-2.5 flex-none rounded-sm" style={{ background: p.colour }} />
            <span>
              {p.label} · <b>{pct(p.share)}</b>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
