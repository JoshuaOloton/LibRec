"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { BookCover } from "@/components/book-cover";
import { useHydrated } from "@/components/use-hydrated";
import { buttonClasses } from "@/components/ui/button";
import { cn, genreLabel } from "@/lib/utils";
import { rateAction } from "@/server/actions/interactions";
import { saveGenresAction } from "@/server/actions/onboarding";

type Genre = { slug: string; count: number };
type Book = { id: number; title: string; author: string; genres: string[]; coverUrl: string | null };
type Tab = "subjects" | "books";

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--on-panel)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/**
 * Start your shelf (TC15): two ways in, either one ends on Your shelf. Pick subjects (saved when the patron
 * continues) or rate books they've read (each rating is saved straight away). "See my shelf" stays disabled until
 * there is at least one choice.
 */
export function OnboardingForm({ genres, academic, popular }: { genres: Genre[]; academic: Genre[]; popular: Book[] }) {
  const [tab, setTab] = useState<Tab>("subjects");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [ratings, setRatings] = useState<Record<number, number>>({});
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [, startTransition] = useTransition();
  const hydrated = useHydrated(); // a tap before hydration would be lost
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ subjects: null, books: null });
  const rated = Object.keys(ratings).length;

  function toggle(slug: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(slug)) next.add(slug);
      return next;
    });
  }

  function rate(book: Book, value: number) {
    const previous = ratings[book.id];
    setRatings((r) => ({ ...r, [book.id]: value })); // optimistic; rolled back on failure
    startTransition(async () => {
      const result = await rateAction(book.id, value, { refreshShelf: false });
      if (result.ok) {
        setMessage({ text: `Rated ${value}★. Your shelf will use it.` });
      } else {
        setRatings((r) => {
          const next = { ...r };
          if (previous) next[book.id] = previous;
          else delete next[book.id];
          return next;
        });
        setMessage({ text: result.error, error: true });
      }
    });
  }

  // Tabs: arrow keys move between them (WAI-ARIA tabs pattern, automatic activation).
  function onTabKey(e: React.KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next: Tab = tab === "subjects" ? "books" : "subjects";
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  function subjectGrid(list: Genre[]) {
    return (
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2.5">
        {list.map((g) => {
          const on = picked.has(g.slug);
          return (
            <li key={g.slug}>
              <label className={cn("pick has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent", on && "on")}>
                <input
                  type="checkbox"
                  name="genre"
                  value={g.slug}
                  checked={on}
                  onChange={() => toggle(g.slug)}
                  className="sr-only"
                />
                <span className="box">
                  <CheckIcon />
                </span>
                {genreLabel(g.slug)}
              </label>
            </li>
          );
        })}
      </ul>
    );
  }

  const parts = [];
  if (picked.size) parts.push(plural(picked.size, "subject", "subjects"));
  if (rated) parts.push(plural(rated, "book rated", "books rated"));
  const status = parts.length ? `${parts.join(" · ")} — ready when you are` : "Choose at least one subject or book";

  const cta = "min-[761px]:px-7";
  return (
    <form action={saveGenresAction} className="contents">
      <div className="wrap flex max-w-[960px] flex-col gap-7 pt-14 pb-16">
        <div className="flex flex-col items-center gap-3 text-center">
          <p className="text-[13px] font-semibold tracking-[0.08em] text-accent uppercase">Start your shelf</p>
          <h1 className="text-[34px] leading-[1.15] tracking-[-0.015em] sm:text-[42px]">What do you like to read?</h1>
          <p className="max-w-[560px] text-[17px] leading-relaxed text-ink-3">
            Pick subjects you enjoy, or rate a few books you&rsquo;ve read. One choice is enough to get your first
            suggestions.
          </p>
        </div>

        <div role="tablist" aria-label="Ways to start" className="flex w-full max-w-[520px] gap-1 self-center rounded-xl bg-track p-1">
          {(
            [
              ["subjects", "Pick subjects"],
              ["books", "Rate books I've read"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}
              onKeyDown={onTabKey}
              className="tab"
            >
              {label}
            </button>
          ))}
        </div>

        {/* Both panels stay in the form, so picked subjects are submitted whichever tab is showing. */}
        <div role="tabpanel" id="panel-subjects" aria-labelledby="tab-subjects" hidden={tab !== "subjects"} className="flex flex-col gap-3.5">
          {academic.length > 0 && (
            <>
              <h2 className="eyebrow">Academic</h2>
              {subjectGrid(academic)}
            </>
          )}
          <h2 className={cn("eyebrow", academic.length > 0 && "mt-2.5")}>Fiction &amp; general reading</h2>
          {subjectGrid(genres)}
        </div>

        <div role="tabpanel" id="panel-books" aria-labelledby="tab-books" hidden={tab !== "books"} className="flex flex-col gap-3">
          {popular.map((book) => (
            <div key={book.id} className="flex flex-wrap items-center gap-4 rounded-[14px] border border-line bg-surface px-4 py-3.5">
              <div className="w-12 flex-none">
                <BookCover title={book.title} author={book.author} genre={book.genres[0]} coverUrl={book.coverUrl} sizes="48px" shadow="none" className="rounded" />
              </div>
              <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-1">
                <span className="font-semibold">{book.title}</span>
                <span className="text-sm text-muted">{book.author}</span>
              </div>
              <div role="radiogroup" aria-label={`Rate ${book.title}`} className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={ratings[book.id] === n}
                    aria-label={`${n} star${n > 1 ? "s" : ""}`}
                    disabled={!hydrated}
                    onClick={() => rate(book, n)}
                    className="rbtn disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {n}★
                  </button>
                ))}
              </div>
            </div>
          ))}
          <p role="status" aria-live="polite" className={message?.error ? "min-h-6 text-sm text-late" : "min-h-6 text-sm font-medium text-accent"}>
            {message?.text}
          </p>
        </div>
      </div>

      <div className="sticky bottom-0 z-20 border-t border-line bg-surface">
        <div className="wrap flex min-h-20 max-w-[960px] flex-wrap items-center justify-between gap-3 py-3">
          <span className="text-[15px] font-medium text-ink-2" aria-live="polite">
            {status}
          </span>
          {picked.size > 0 ? (
            <button type="submit" className={buttonClasses("primary", cta, "lg")}>
              See my shelf →
            </button>
          ) : rated > 0 ? (
            <Link href="/recommendations" className={buttonClasses("primary", cta, "lg")}>
              See my shelf →
            </Link>
          ) : (
            <button type="button" disabled className={buttonClasses("primary", cta, "lg")}>
              See my shelf →
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
