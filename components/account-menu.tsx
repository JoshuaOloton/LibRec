"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { initials } from "@/lib/utils";

/**
 * The signed-in avatar (initials) in the header. It opens a small menu with the name, a Staff link for admins and
 * Log out, since the design shows only the avatar.
 */
export function AccountMenu({
  name,
  email,
  isAdmin,
  logout,
}: {
  name: string;
  email?: string | null;
  isAdmin: boolean;
  logout: () => Promise<void>;
}) {
  const pathname = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname; // navigating closes it
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenOn(null);
    const onClick = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpenOn(null);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={`Account: signed in as ${name}`}
        aria-expanded={open}
        aria-controls="account-menu"
        onClick={() => setOpenOn(open ? null : pathname)}
        className="grid size-11 place-items-center rounded-full"
      >
        <span aria-hidden className="grid size-10 place-items-center rounded-full bg-soft text-sm font-bold text-accent">
          {initials(name)}
        </span>
      </button>
      {open && (
        <div
          id="account-menu"
          className="absolute top-full right-0 z-40 mt-2 w-64 rounded-xl border border-line bg-surface p-2 shadow-[0_16px_32px_rgba(10,16,30,.14)]"
        >
          <div className="px-3 py-2">
            <p className="truncate font-semibold">{name}</p>
            {email && <p className="truncate text-sm text-muted">{email}</p>}
          </div>
          {isAdmin && (
            <Link href="/admin" className="flex min-h-11 items-center rounded-lg px-3 font-medium hover:bg-hover">
              Staff pages
            </Link>
          )}
          <form action={logout}>
            <button type="submit" className="flex min-h-11 w-full items-center rounded-lg px-3 text-left font-medium hover:bg-hover">
              Log out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
