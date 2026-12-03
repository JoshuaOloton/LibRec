import Link from "next/link";
import { auth } from "@/auth";
import { AccountMenu } from "@/components/account-menu";
import { MobileMenu } from "@/components/mobile-menu";
import { NavLinks, type NavItem } from "@/components/nav-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonClasses } from "@/components/ui/button";
import { initials } from "@/lib/utils";
import { logoutAction } from "@/server/actions/auth";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="M2 5.5C4.5 4.5 8 4.5 12 6.5c4-2 7.5-2 10-1v13c-2.5-1-6-1-10 1-4-2-7.5-2-10-1z" />
      <path d="M12 6.5v13" />
    </svg>
  );
}

/** Sticky top bar (`topbar`: motion.css adds its shadow on scroll). At ≤760px the links collapse behind Menu. */
export async function SiteHeader() {
  const session = await auth();
  const user = session?.user;
  const isAdmin = user?.role === "ADMIN";

  // Your shelf and My loans need a member account; signed-out visitors get the login page with a way back.
  // Staff don't have them (lib/roles.ts) and get their own pages instead.
  const catalogue: NavItem = { href: "/catalogue", label: "Catalogue", also: ["/book"] };
  const items: NavItem[] = isAdmin
    ? [catalogue, { href: "/admin", label: "Staff pages" }]
    : [
        catalogue,
        { href: "/recommendations", label: "Your shelf", also: ["/onboarding"] },
        { href: "/loans", label: "My loans" },
      ];

  return (
    <header className="topbar border-b border-line bg-surface">
      <div className="wrap flex min-h-[68px] items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 text-ink no-underline">
          <LogoMark className="size-[30px] text-accent" />
          <span className="font-serif text-[21px] font-bold tracking-[-0.01em]">LibRec</span>
        </Link>

        <nav aria-label="Main" className="flex items-center gap-1 max-[760px]:hidden">
          <NavLinks items={items} variant="bar" />
        </nav>

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          {user ? (
            <div className="max-[760px]:hidden">
              <AccountMenu name={user.name ?? "Account"} email={user.email} logout={logoutAction} />
            </div>
          ) : (
            <>
              <Link href="/login" className={buttonClasses("secondary", "max-[760px]:hidden")}>
                Log in
              </Link>
              <Link href="/register" className={buttonClasses("primary", "max-[760px]:hidden")}>
                Sign up
              </Link>
            </>
          )}
          <MobileMenu>
            <nav aria-label="Main" className="flex flex-col">
              <NavLinks items={items} variant="menu" />
            </nav>
            <div className="flex items-center gap-3 p-5">
              {user ? (
                <>
                  <span aria-hidden className="grid size-10 place-items-center rounded-full bg-soft text-sm font-bold text-accent">
                    {initials(user.name ?? "")}
                  </span>
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-semibold">{user.name}</span>
                    <form action={logoutAction}>
                      <button type="submit" className="min-h-11 text-left text-sm font-medium text-accent hover:text-accent-hover">
                        Log out
                      </button>
                    </form>
                  </div>
                </>
              ) : (
                <>
                  <Link href="/login" className={buttonClasses("secondary", "flex-1")}>
                    Log in
                  </Link>
                  <Link href="/register" className={buttonClasses("primary", "flex-1")}>
                    Sign up
                  </Link>
                </>
              )}
            </div>
          </MobileMenu>
        </div>
      </div>
    </header>
  );
}
