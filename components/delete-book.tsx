"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { deleteBookAction } from "@/server/actions/admin-books";

/** Two-step delete without a browser dialog: the first click asks, the second one deletes. */
export function DeleteBook({
  id,
  title,
  interactions,
  startConfirming = false,
}: {
  id: number;
  title: string;
  interactions: number;
  /** Open already asking (the table's Remove button). */
  startConfirming?: boolean;
}) {
  const [confirming, setConfirming] = useState(startConfirming);
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <Button variant="danger" onClick={() => setConfirming(true)}>
        Remove book
      </Button>
    );
  }

  return (
    <div role="alertdialog" aria-label={`Remove ${title}`} className="flex flex-col gap-3 rounded-xl border border-late-line bg-late-bg p-4">
      <p className="text-sm text-ink">
        Remove <b>{title}</b>?{" "}
        {interactions > 0
          ? `This also removes its ${interactions} ${interactions === 1 ? "rating or borrow" : "ratings and borrows"}. `
          : ""}
        This can&rsquo;t be undone.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" size="sm" disabled={pending} onClick={() => startTransition(() => deleteBookAction(id))}>
          {pending ? "Removing…" : "Remove book"}
        </Button>
        <Button variant="secondary" size="sm" disabled={pending} onClick={() => setConfirming(false)}>
          Keep book
        </Button>
      </div>
    </div>
  );
}
