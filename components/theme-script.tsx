"use client";

/** localStorage key holding the reader's explicit choice ("light" or "dark"). No key = follow the device. */
export const THEME_KEY = "librec-theme";

/**
 * Sets the `dark` class on <html> before the first paint, so the page never flashes the wrong theme. Runs inline in
 * <head> (Next.js guide: Preventing flash before hydration). A saved choice wins; otherwise the device setting.
 */
export function ThemeScript() {
  const js = `(function(){try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});var d=t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;
  // The server sends a runnable script; React's client render sees an inert one, so it doesn't warn about rendering
  // a <script> (Next.js guide: "Extracting a reusable component"). The browser has already run it by then.
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: js }}
    />
  );
}
