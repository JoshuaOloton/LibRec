import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { EmptyState } from "@/components/empty-state";
import { RefreshButton } from "@/components/refresh-button";
import { MorePicks, TopPick } from "@/components/shelf";
import { buttonClasses } from "@/components/ui/button";
import { GENRE_COOKIE, parseGenreCookie } from "@/lib/onboarding";
import { genreLabel } from "@/lib/utils";
import { getBook } from "@/server/services/books";
import { getShelf } from "@/server/services/recommendations";

export const metadata: Metadata = { title: "Your shelf" };

/** Names for the "Picked from ..." line: "Fantasy", "Fantasy and mystery", "Fantasy, mystery and classics". */
function list(names: string[]) {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function SlidersIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </svg>
  );
}

function TrendIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="flex-none text-accent">
      <path d="M3 17l6-6 4 4 8-8" />
      <path d="M14 7h7v7" />
    </svg>
  );
}

export default async function YourShelfPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=%2Frecommendations");

  const picked = parseGenreCookie((await cookies()).get(GENRE_COOKIE)?.value);
  const shelf = await getShelf(Number(session.user.id), picked); // logs every served item before it returns
  if (shelf.kind === "onboarding") redirect("/onboarding");

  const source =
    shelf.path === "genres"
      ? `Picked for you from your interest in ${list(shelf.genres.map((g) => genreLabel(g).toLowerCase()))}.`
      : `Picked for you from ${shelf.basedOn === 1 ? "the book" : `the ${shelf.basedOn} books`} you’ve rated or borrowed.`;

  const [top, ...rest] = shelf.items;
  const topDetail = top ? await getBook(top.book.id) : null;

  return (
    <>
      <div className="wrap flex flex-wrap items-end justify-between gap-4 pt-10 pb-7 max-[760px]:pt-5 max-[760px]:pb-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-[40px] tracking-[-0.015em] max-[760px]:text-[28px]">Your shelf</h1>
          <p className="text-ink-3 max-[760px]:text-sm">{source}</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <RefreshButton />
          {/* Onboarding is only for patrons without a history, so subjects can be changed only on the subjects path. */}
          {shelf.path === "genres" && (
            <Link href="/onboarding" className={buttonClasses("secondary")}>
              <SlidersIcon />
              Change subjects
            </Link>
          )}
        </div>
      </div>

      {!top ? (
        <div className="wrap pb-20">
          <EmptyState
            title="No picks yet"
            action={
              <Link href="/catalogue" className={buttonClasses("primary")}>
                Browse the catalogue
              </Link>
            }
          >
            Nothing new matches what you’ve read so far. Rate or borrow a few more books and check back.
          </EmptyState>
        </div>
      ) : (
        <>
          <TopPick item={top} detail={topDetail} />
          {rest.length > 0 && <MorePicks items={rest} />}
        </>
      )}

      <section className="wrap pb-20">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed border-dash bg-surface px-6 py-[22px]">
          <div className="flex items-center gap-3.5">
            <TrendIcon />
            <div className="flex flex-col gap-0.5">
              <span className="font-semibold">Your shelf gets better as you read</span>
              <span className="text-sm text-muted">Rate the books you&rsquo;ve finished. Each rating sharpens your next picks.</span>
            </div>
          </div>
          <Link href="/loans" className={buttonClasses("secondary")}>
            Rate returned books
          </Link>
        </div>
      </section>
    </>
  );
}
