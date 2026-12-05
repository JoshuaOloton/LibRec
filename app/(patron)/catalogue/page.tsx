import type { Metadata } from "next";
import Link from "next/link";
import { BookCard } from "@/components/book-card";
import { EmptyState } from "@/components/empty-state";
import { SearchForm } from "@/components/search-form";
import { buttonClasses } from "@/components/ui/button";
import { genreLabel } from "@/lib/utils";
import { countAcademicBooks, getGenres, searchBooks } from "@/server/services/catalogue";

export const metadata: Metadata = { title: "Catalogue" };

type SearchParams = Promise<{
  q?: string | string[];
  genre?: string | string[];
  source?: string | string[];
  page?: string | string[];
}>;

/** General subjects listed before "More subjects"; the active one is always listed. */
const VISIBLE_GENRES = 12;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type Filters = { q?: string; genre?: string; source?: "academic"; page?: number };

function href(params: Filters) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.genre) sp.set("genre", params.genre);
  if (params.source) sp.set("source", params.source);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return qs ? `/catalogue?${qs}` : "/catalogue";
}

function heading(q?: string, genre?: string, source?: "academic") {
  const where = genre ? genreLabel(genre) : source ? "Academic shelf" : "All books";
  return q ? `“${q}” in ${genre || source ? where.toLowerCase() : "all books"}` : where;
}

function countLabel(total: number, shown: number, page: number, pageCount: number) {
  const books = `${total.toLocaleString("en")} ${total === 1 ? "book" : "books"}`;
  return pageCount > 1 ? `${books} · page ${page} of ${pageCount}` : shown === total ? books : `${shown} of ${books}`;
}

export default async function CataloguePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = first(sp.q)?.trim() || undefined;
  const genre = first(sp.genre) || undefined;
  const source = first(sp.source) === "academic" ? ("academic" as const) : undefined;
  const requested = Number.parseInt(first(sp.page) ?? "1", 10);
  const page = Number.isFinite(requested) && requested > 0 ? requested : 1;

  const [genres, academicTotal, { books, total, pageCount }] = await Promise.all([
    getGenres(),
    countAcademicBooks(),
    searchBooks({ q, genre, source, page }),
  ]);
  // Academic first, whole and A–Z. Then fiction and general reading: the most common stay listed, the rest sit
  // behind "More subjects", and the active one is always listed.
  const academicGenres = genres.filter((g) => g.academic).sort((a, b) => a.genre.localeCompare(b.genre));
  const otherGenres = genres.filter((g) => !g.academic);
  const shownGenres = otherGenres.filter((g, i) => i < VISIBLE_GENRES || g.genre === genre);
  const moreGenres = otherGenres.filter((g) => !shownGenres.includes(g));

  // Desktop lists one subject per row beside the results. Phones show the same links as wrapping pills, so the open
  // dropdown is about a third as tall.
  const filters = (pills: boolean) => {
    const group = pills ? "flex flex-wrap gap-2" : "flex flex-col gap-1.5";
    const pick = (g: { genre: string }) => (
      <Filter key={g.genre} href={href({ q, genre: g.genre })} active={genre === g.genre} pill={pills}>
        {genreLabel(g.genre)}
      </Filter>
    );
    return (
      <div className="flex flex-col gap-1.5">
        <div className={group}>
          <Filter href={href({ q })} active={!genre && !source} pill={pills}>
            All subjects
          </Filter>
        </div>
        {academicGenres.length > 0 && (
          <>
            <h3 className={`eyebrow mt-4 mb-1.5 ${pills ? "mx-1" : "mx-3"}`}>Academic</h3>
            <div className={group}>
              <Filter
                href={href({ q, source: "academic" })}
                active={source === "academic" && !genre}
                count={academicTotal}
                pill={pills}
              >
                All academic
              </Filter>
              {academicGenres.map(pick)}
            </div>
          </>
        )}
        <h3 className={`eyebrow mt-4 mb-1.5 ${pills ? "mx-1" : "mx-3"}`}>Fiction &amp; general reading</h3>
        <div className={group}>{shownGenres.map(pick)}</div>
        {moreGenres.length > 0 && (
          <details className="group mt-1.5">
            <summary className="flex min-h-10 cursor-pointer items-center rounded-lg px-3 text-[15px] font-semibold text-accent hover:bg-hover">
              More subjects ({moreGenres.length})
            </summary>
            <div className={`mt-1.5 ${group}`}>{moreGenres.map(pick)}</div>
          </details>
        )}
      </div>
    );
  };

  return (
    <>
      <section className="border-b border-line bg-surface">
        <div className="wrap flex flex-col gap-5 pt-10 pb-8">
          <h1 className="text-[40px] tracking-[-0.015em]">Catalogue</h1>
          <SearchForm key={q ?? ""} defaultValue={q} genre={genre} source={source} />
        </div>
      </section>

      <div className="wrap flex flex-wrap items-start gap-10 pt-9 pb-[72px]">
        {/* Desktop: the subject list beside the results. Phones: folded away above them. */}
        <nav aria-label="Filter by subject" className="max-w-[280px] flex-[1_1_240px] max-[760px]:hidden">
          {filters(false)}
        </nav>
        <details className="w-full rounded-xl border border-line bg-surface min-[761px]:hidden">
          <summary className="flex min-h-12 cursor-pointer items-center justify-between px-4 font-semibold">
            Subject: {genre ? genreLabel(genre) : source ? "Academic shelf" : "All subjects"}
            <span aria-hidden className="text-muted">▾</span>
          </summary>
          <nav aria-label="Filter by subject" className="border-t border-line p-3">
            {filters(true)}
          </nav>
        </details>

        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-2xl">{heading(q, genre, source)}</h2>
            <span className="text-sm text-muted" aria-live="polite">
              {countLabel(total, books.length, page, pageCount)}
            </span>
          </div>

          {books.length === 0 ? (
            <EmptyState
              title={q ? `No books match “${q}”` : "No books in this subject yet"}
              action={
                <Link href="/catalogue" className={buttonClasses("secondary")}>
                  Show all books
                </Link>
              }
            >
              {q ? "Try an author’s name or a broader subject." : "Pick another subject, or go back to all books."}
            </EmptyState>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-[22px] gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]">
              {books.map((book, i) => (
                <li key={book.id} className="flex">
                  <BookCard book={book} showSubject priority={i < 4} className="w-full" />
                </li>
              ))}
            </ul>
          )}

          {pageCount > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-between gap-4 border-t border-line pt-5">
              {page > 1 ? (
                <Link href={href({ q, genre, source, page: page - 1 })} className={buttonClasses("secondary")} rel="prev">
                  ← Previous
                </Link>
              ) : (
                <span />
              )}
              <p className="text-sm text-muted">
                Page {page} of {pageCount}
              </p>
              {page < pageCount ? (
                <Link href={href({ q, genre, source, page: page + 1 })} className={buttonClasses("secondary")} rel="next">
                  Next →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </div>
      </div>
    </>
  );
}

function Filter({
  href,
  active,
  count,
  pill = false,
  children,
}: {
  href: string;
  active: boolean;
  count?: number;
  pill?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className={pill ? "filter filter-pill" : "filter"} aria-current={active ? "true" : undefined}>
      <span>{children}</span>
      {count !== undefined && <span className="text-sm opacity-70">{count}</span>}
    </Link>
  );
}
