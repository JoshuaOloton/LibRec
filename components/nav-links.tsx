"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string; /** Other paths that count as this section. */ also?: string[] };

function isCurrent(pathname: string, item: NavItem) {
  return [item.href, ...(item.also ?? [])].some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Header nav (`navlink`) or the phone menu (`mlink`), marking the current section with aria-current. */
export function NavLinks({ items, variant }: { items: NavItem[]; variant: "bar" | "menu" }) {
  const pathname = usePathname();
  return items.map((item) => (
    <Link
      key={item.href}
      href={item.href}
      className={variant === "bar" ? "navlink" : "mlink"}
      aria-current={isCurrent(pathname, item) ? "page" : undefined}
    >
      {item.label}
    </Link>
  ));
}
