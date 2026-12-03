import { SiteHeader } from "@/components/site-header";

/**
 * Public and member pages: sticky header, the page content, footer. `.page` + `main.page-main` give the page-in
 * motion (each top-level section of the page fades up in turn). Pages lay out their own `wrap` sections, because
 * several (Home hero, Catalogue search band) run full width.
 */
export function SiteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="page flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="page-main flex-1">
        {children}
      </main>
      <footer className="border-t border-line bg-surface">
        <div className="wrap flex flex-wrap justify-between gap-3 py-6 text-sm text-muted">
          <span>LibRec · Yaba College of Technology Library</span>
        </div>
      </footer>
    </div>
  );
}
