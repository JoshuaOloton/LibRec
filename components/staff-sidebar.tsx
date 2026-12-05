"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/theme-toggle";
import { logoutAction } from "@/server/actions/auth";

const icon = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

const links = [
  {
    href: "/admin/books",
    label: "Manage books",
    icon: (
      <svg {...icon}>
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" />
        <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
      </svg>
    ),
  },
  {
    href: "/admin/statistics",
    label: "Statistics",
    icon: (
      <svg {...icon}>
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </svg>
    ),
  },
  {
    href: "/",
    label: "View public site",
    icon: (
      <svg {...icon}>
        <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      </svg>
    ),
  },
];

const logoutIcon = (
  <svg {...icon}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
  </svg>
);

/**
 * Staff navigation on the navy panel (`side`: kept in place across page transitions). The dark mode switch and Log
 * out sit at the foot. On desktop the panel is pinned to the viewport, one screen tall, so the foot stays at the
 * bottom of the screen while a long page scrolls; it scrolls itself only if the screen is too short for it.
 */
export function StaffSidebar() {
  const pathname = usePathname();
  return (
    <aside className="side flex flex-[1_1_220px] flex-col gap-1.5 bg-panel px-4 py-[22px] text-on-panel min-[761px]:sticky min-[761px]:top-0 min-[761px]:h-dvh min-[761px]:max-w-[260px] min-[761px]:self-start min-[761px]:overflow-y-auto">
      <div className="flex items-center gap-2.5 px-1.5 pb-[18px]">
        <Link href="/admin" className="font-serif text-xl font-bold text-on-panel no-underline">
          LibRec
        </Link>
        <span className="rounded-md bg-amber px-2 py-[3px] text-[11px] font-bold tracking-[0.08em] text-on-amber uppercase">Staff</span>
      </div>
      <nav aria-label="Staff" className="flex flex-col gap-1">
        {links.map((l) => (
          <Link key={l.href} href={l.href} aria-current={l.href !== "/" && pathname.startsWith(l.href) ? "page" : undefined}>
            {l.icon}
            {l.label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-1 border-t border-glass-line pt-4">
        <ThemeToggle variant="sidebar" />
        <form action={logoutAction}>
          <button type="submit" className="sidebtn sidebtn-danger w-full">
            {logoutIcon}
            Log out
          </button>
        </form>
      </div>
    </aside>
  );
}
