"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useHydrated } from "@/components/use-hydrated";
import { Button } from "@/components/ui/button";
import { renewalDays } from "@/lib/loans";
import { renewAction, returnAction } from "@/server/actions/interactions";

/**
 * Renew and Return for one loan on My loans. Renew is always shown, disabled with the reason when the rules don't
 * allow it: once only ("Renewed"), and not while overdue ("Return to renew"). The page re-renders after each action.
 */
export function LoanButtons({
  bookId,
  title,
  canRenew,
  renewed,
  overdue,
}: {
  bookId: number;
  title: string;
  canRenew: boolean;
  renewed: boolean;
  overdue: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const hydrated = useHydrated();

  function run(action: (id: number) => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action(bookId);
      if (result.ok) router.refresh();
      else setError(result.error ?? "That didn’t save. Check your connection and try again.");
    });
  }

  const renewLabel = renewed ? "Renewed" : overdue ? "Return to renew" : `Renew +${renewalDays} days`;

  return (
    <div className="flex flex-col items-end gap-1 max-[760px]:w-full max-[760px]:items-stretch">
      <div className="flex gap-2">
        <Button
          variant="secondary"
          onClick={() => run(renewAction)}
          disabled={!canRenew || pending || !hydrated}
          aria-label={canRenew ? `Renew ${title} for ${renewalDays} more days` : undefined}
          className="max-[760px]:flex-1"
        >
          {renewLabel}
        </Button>
        <Button onClick={() => run(returnAction)} disabled={pending || !hydrated} aria-label={`Return ${title}`} className="max-[760px]:flex-1">
          Return
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-late">
          {error}
        </p>
      )}
    </div>
  );
}
