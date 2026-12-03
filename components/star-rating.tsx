"use client";

import { useRef, useState } from "react";
import { useHydrated } from "@/components/use-hydrated";
import { cn } from "@/lib/utils";

function Star({ filled, className }: { filled: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-7", className)}>
      <path
        d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"
        fill={filled ? "var(--amber)" : "none"}
        stroke="var(--amber-line)"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type Props = {
  /** Current rating, 0 for none. */
  value?: number;
  onChange?: (value: number) => void;
  /** Display only (cards, lists). */
  readOnly?: boolean;
  label?: string;
  className?: string;
};

/**
 * Five brass stars. Interactive mode is a radio group: Tab focuses it, arrow keys change the
 * value, each star is a 44px touch target.
 */
export function StarRating({ value = 0, onChange, readOnly = false, label = "Rating", className }: Props) {
  const [hover, setHover] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // Taps before hydration would be lost, so the stars stay disabled until the page can handle them.
  const hydrated = useHydrated();

  if (readOnly) {
    return (
      <span role="img" aria-label={`${value} out of 5 stars`} className={cn("inline-flex", className)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} filled={n <= Math.round(value)} className="size-4" />
        ))}
      </span>
    );
  }

  const shown = hover || value;
  const focusStar = (n: number) => {
    const next = Math.min(5, Math.max(1, n));
    onChange?.(next);
    refs.current[next - 1]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex", className)} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          ref={(el) => {
            refs.current[n - 1] = el;
          }}
          type="button"
          role="radio"
          disabled={!hydrated}
          aria-checked={value === n}
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
          // Roving tabindex: the selected star (or the first, when unrated) is the tab stop.
          tabIndex={value === n || (value === 0 && n === 1) ? 0 : -1}
          className="star grid size-11 place-items-center rounded-md disabled:cursor-not-allowed disabled:opacity-50"
          onMouseEnter={() => setHover(n)}
          onClick={() => onChange?.(n)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowUp") {
              e.preventDefault();
              focusStar((value || 0) + 1);
            } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
              e.preventDefault();
              focusStar((value || 2) - 1);
            }
          }}
        >
          <Star filled={n <= shown} />
        </button>
      ))}
    </div>
  );
}
