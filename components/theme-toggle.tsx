"use client";

import { useEffect, useSyncExternalStore } from "react";
import { THEME_KEY } from "@/components/theme-script";
import { cn } from "@/lib/utils";

const DEVICE = "(prefers-color-scheme: dark)";

function isDark() {
  return document.documentElement.classList.contains("dark");
}

// Every toggle on the page (header and staff sidebar) re-renders when the class on <html> changes.
const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
function apply(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  listeners.forEach((l) => l());
}

function savedChoice() {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

/** Follow the device setting while the reader hasn't chosen, including when it changes during the visit. */
function useFollowDevice() {
  useEffect(() => {
    const mq = matchMedia(DEVICE);
    const onChange = () => {
      if (!savedChoice()) apply(mq.matches);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
}

function toggle() {
  const next = !isDark();
  apply(next);
  try {
    localStorage.setItem(THEME_KEY, next ? "dark" : "light");
  } catch {
    // Private mode etc.: the choice lasts for this page only.
  }
}

function SunIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </svg>
  );
}

/**
 * Dark mode switch. `variant="header"`: a 44px icon button (aria-label "Dark mode", aria-pressed). `variant="sidebar"`:
 * the staff sidebar row, labelled "Dark mode" / "Light mode". The server doesn't know the theme, so both icons are
 * rendered and CSS shows the right one; aria-pressed is filled in once the page has hydrated.
 */
export function ThemeToggle({ variant = "header", className }: { variant?: "header" | "sidebar"; className?: string }) {
  const dark = useSyncExternalStore(subscribe, isDark, () => null);
  useFollowDevice();

  const icons = (
    <>
      <span className="hidden dark:inline-flex">
        <SunIcon />
      </span>
      <span className="inline-flex dark:hidden">
        <MoonIcon />
      </span>
    </>
  );

  if (variant === "sidebar") {
    return (
      <button type="button" className={cn("sidebtn", className)} onClick={toggle} aria-pressed={dark ?? undefined}>
        {icons}
        <span className="dark:hidden">Dark mode</span>
        <span className="hidden dark:inline">Light mode</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Dark mode"
      aria-pressed={dark ?? undefined}
      title={dark ? "Light mode" : "Dark mode"}
      className={cn(
        "btn inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-line-2 bg-surface text-ink hover:bg-hover",
        className,
      )}
    >
      {icons}
    </button>
  );
}
