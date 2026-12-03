"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * The Menu button shown at ≤760px. Opens a full-width panel under the header; the panel's content (links, account)
 * is rendered on the server and passed in. Navigating or pressing Escape closes it.
 */
export function MobileMenu({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenOn(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="min-[761px]:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpenOn(open ? null : pathname)}
        className="btn btn-ghost px-4"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
        {open ? "Close" : "Menu"}
      </button>
      {open && (
        <div
          id="mobile-menu"
          className="absolute inset-x-0 top-full flex max-h-[calc(100dvh-68px)] flex-col overflow-y-auto border-b border-line bg-surface shadow-[0_16px_32px_rgba(10,16,30,.14)]"
        >
          {children}
        </div>
      )}
    </div>
  );
}
