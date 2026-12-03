"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

/**
 * Re-run the recommender for the current page (the server component renders again; nothing is refit). Icon only on
 * phones, where the label stays as the accessible name.
 */
export function RefreshButton({ label = "Refresh" }: { label?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="secondary"
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
      className="max-[760px]:w-11 max-[760px]:px-0"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={pending ? "animate-spin motion-reduce:animate-none" : undefined}>
        <path d="M20 11a8 8 0 1 0-2.3 5.7" />
        <path d="M20 4v7h-7" />
      </svg>
      <span className="max-[760px]:sr-only">{pending ? "Refreshing…" : label}</span>
    </Button>
  );
}
