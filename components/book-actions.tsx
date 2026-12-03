"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { StarRating } from "@/components/star-rating";
import { useHydrated } from "@/components/use-hydrated";
import { Button, buttonClasses } from "@/components/ui/button";
import { addDays, defaultLoanDays, formatNaira, lateFeePerDay, loanPeriodOptions, renewalDays } from "@/lib/loans";
import { borrowAction, rateAction, returnAction } from "@/server/actions/interactions";

type Props = {
  bookId: number;
  signedIn: boolean;
  /** True while the patron has this book out (borrowed in the app and not returned). */
  onLoan: boolean;
  /** ISO due date of the current loan. */
  dueAt?: string | null;
  rating: number;
  className?: string;
};

const dueFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const shortFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

function ratingNote(rating: number) {
  if (!rating) return "Tap a star to rate. Ratings improve your shelf.";
  return rating === 5 ? "You rated this 5★ — noted for your shelf" : `You rated this ${rating}★`;
}

/**
 * The Book page's borrow panel (FR3): loan length (7/14/21 days) with its due date, Borrow, the late-fee note, and
 * the star rating. While the patron has the book out it shows the due date and Return instead. A status line
 * confirms each action.
 */
export function BookActions({
  bookId,
  signedIn,
  onLoan: initialOnLoan,
  dueAt: initialDueAt = null,
  rating: initialRating,
  className,
}: Props) {
  const [onLoan, setOnLoan] = useState(initialOnLoan);
  const [dueAt, setDueAt] = useState(initialDueAt);
  const [days, setDays] = useState<number>(defaultLoanDays);
  const [rating, setRating] = useState(initialRating);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const hydrated = useHydrated(); // a Borrow tap before hydration would be lost, like a star tap

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(t);
  }, [message]);

  const panel = "form-panel gap-[18px] p-6";

  if (!signedIn) {
    const callback = encodeURIComponent(`/book/${bookId}`);
    return (
      <aside aria-labelledby="borrow-heading" className={`${panel} ${className ?? ""}`}>
        <h2 id="borrow-heading" className="text-lg">
          Borrow this book
        </h2>
        <p className="text-[15px] text-ink-3">Log in to borrow or rate this book. Borrowing is free.</p>
        <div className="flex flex-wrap gap-2.5">
          <Link href={`/login?callbackUrl=${callback}`} className={buttonClasses("primary", "flex-1")}>
            Log in
          </Link>
          <Link href={`/register?callbackUrl=${callback}`} className={buttonClasses("secondary", "flex-1")}>
            Sign up
          </Link>
        </div>
      </aside>
    );
  }

  function borrow() {
    startTransition(async () => {
      const result = await borrowAction(bookId, days);
      if (result.ok) {
        setOnLoan(true);
        setDueAt(result.dueAt);
        setMessage({ text: `Borrowed until ${dueFormat.format(new Date(result.dueAt))}. See it under My loans.` });
      } else {
        setMessage({ text: result.error, error: true });
      }
    });
  }

  function giveBack() {
    startTransition(async () => {
      const result = await returnAction(bookId);
      if (result.ok) {
        setOnLoan(false);
        setDueAt(null);
        setMessage({ text: "Returned. Thank you." });
      } else {
        setMessage({ text: result.error, error: true });
      }
    });
  }

  function rate(value: number) {
    const previous = rating;
    setRating(value); // optimistic; rolled back on failure
    startTransition(async () => {
      const result = await rateAction(bookId, value);
      if (result.ok) {
        setMessage({ text: `Rated ${value}★. Your shelf will update.` });
      } else {
        setRating(previous);
        setMessage({ text: result.error, error: true });
      }
    });
  }

  return (
    <aside aria-labelledby="borrow-heading" className={`${panel} ${className ?? ""}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="borrow-heading" className="text-lg">
          {onLoan ? "On loan to you" : "Borrow this book"}
        </h2>
        <span className="rounded-full bg-soft px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-accent">
          {onLoan && dueAt ? `Due ${shortFormat.format(new Date(dueAt))}` : "Available"}
        </span>
      </div>

      {onLoan ? (
        <div className="flex flex-col gap-3">
          <p className="text-[15px] text-ink-2">
            {dueAt && <>Due back {dueFormat.format(new Date(dueAt))}. </>}You can renew once from{" "}
            <Link href="/loans" className="font-semibold text-accent hover:text-accent-hover">
              My loans
            </Link>
            .
          </p>
          <Button onClick={giveBack} disabled={pending || !hydrated} variant="secondary" size="lg">
            Return book
          </Button>
        </div>
      ) : (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold text-ink-2">Loan length</legend>
            <div className="flex gap-2">
              {loanPeriodOptions.map((d) => (
                <label key={d} className="seg flex flex-1 cursor-pointer items-center justify-center">
                  <input
                    type="radio"
                    name="loan-days"
                    value={d}
                    checked={days === d}
                    onChange={() => setDays(d)}
                    className="sr-only"
                  />
                  {d} days
                </label>
              ))}
            </div>
            {/* "Today" can differ between server and browser time zones; the browser's date wins. */}
            <span className="text-sm text-muted" suppressHydrationWarning>
              Due back {dueFormat.format(addDays(new Date(), days))}
            </span>
          </fieldset>
          <Button onClick={borrow} disabled={pending || !hydrated} size="lg">
            Borrow for free
          </Button>
          <p className="text-[13px] leading-normal text-muted">
            Late returns cost {formatNaira(lateFeePerDay)} a day. You can renew once for another{" "}
            {renewalDays === 7 ? "week" : `${renewalDays} days`}.
          </p>
        </>
      )}

      <div className="h-px bg-line" />

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-ink-2">
          Your rating
        </span>
        <StarRating value={rating} onChange={rate} label="Rate this book" />
        <span className="text-[13px] text-muted">{ratingNote(rating)}</span>
      </div>

      <p role="status" aria-live="polite" className={message?.error ? "min-h-5 text-sm text-late" : "min-h-5 text-sm font-medium text-accent"}>
        {message?.text}
      </p>
    </aside>
  );
}
