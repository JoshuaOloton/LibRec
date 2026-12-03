import { alsoRatedText, type Reason } from "@/lib/reason";
import { cn } from "@/lib/utils";

export type { Reason };

function InfoIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4M12 16h.01" />
    </svg>
  );
}

function SparkIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
    </svg>
  );
}

/**
 * Why a book was suggested (NFR1): the design's tinted note. Every suggestion shows one.
 * - `note`: icon + text on the tint (pick cards, hero card).
 * - `compact`: text only, smaller (More like this, the phone swipe row).
 * - `panel`: on the navy Top pick panel.
 * `data-reason` marks every note, for the TC15 end-to-end check.
 */
export function ReasonSlip({
  reason,
  alsoRated,
  variant = "note",
  className,
}: {
  reason: Reason;
  /** CF prediction for a weighted-path item; adds a second line when present. */
  alsoRated?: number;
  variant?: "note" | "compact" | "panel";
  className?: string;
}) {
  const second = alsoRated !== undefined && <span className="mt-0.5 block opacity-80">{alsoRatedText(alsoRated)}</span>;

  if (variant === "compact") {
    return (
      <p data-reason className={cn("rounded-lg bg-tint px-2.5 py-1.5 text-[13px] leading-[1.4] font-medium text-on-soft", className)}>
        {copy(reason)}
        {second}
      </p>
    );
  }

  if (variant === "panel") {
    return (
      <p
        data-reason
        className={cn(
          "flex items-start gap-2.5 rounded-xl border border-mint-line bg-mint-bg px-4 py-3 text-base leading-normal font-medium text-mint-ink",
          className,
        )}
      >
        <SparkIcon className="mt-0.5 size-[18px] flex-none text-mint" />
        <span>
          {copy(reason)}
          {second}
        </span>
      </p>
    );
  }

  return (
    <p data-reason className={cn("flex items-start gap-2 rounded-[10px] bg-tint px-3 py-2.5 text-[13px] leading-[1.45] font-medium text-on-soft", className)}>
      <InfoIcon className="mt-0.5 size-[15px] flex-none text-accent" />
      <span>
        {copy(reason)}
        {second}
      </span>
    </p>
  );
}

/** Same words as reasonText() in lib/reason.ts (which is what the log stores), with the title in bold. */
function copy(r: Reason) {
  switch (r.kind) {
    case "rated":
      return (
        <>
          Because you rated <b>{r.book}</b>
        </>
      );
    case "borrowed":
      return (
        <>
          Similar to <b>{r.book}</b>, which you borrowed
        </>
      );
    case "similar-to":
      return (
        <>
          Similar to <b>{r.book}</b>
        </>
      );
    case "similar-readers":
      return <>Readers with similar taste rated this {r.stars}★</>;
    case "interest":
      return <>Matches your interest in {r.genre}</>;
  }
}
