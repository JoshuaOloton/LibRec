import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { BookActions } from "@/components/book-actions";
import { BookCard } from "@/components/book-card";
import { BookCover } from "@/components/book-cover";
import { StarRating } from "@/components/star-rating";
import { buttonClasses } from "@/components/ui/button";
import { genreLabel } from "@/lib/utils";
import { getBook, getRatingSummary } from "@/server/services/books";
import { getInteractionState } from "@/server/services/interactions";
import { getMoreLikeThis } from "@/server/services/recommendations";

type Params = Promise<{ id: string }>;

function parseId(raw: string) {
  return /^\d+$/.test(raw) ? Number(raw) : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const id = parseId((await params).id);
  const book = id ? await getBook(id) : null;
  return { title: book?.title ?? "Book not found" };
}

export default async function BookPage({ params }: { params: Params }) {
  const id = parseId((await params).id);
  const book = id ? await getBook(id) : null;
  if (!book) notFound();

  const session = await auth();
  // Staff can view the public Book page but don't borrow, rate or get logged recommendations (lib/roles.ts).
  const isStaff = session?.user?.role === "ADMIN";
  const userId = session?.user && !isStaff ? Number(session.user.id) : null;
  const [state, ratings] = await Promise.all([
    userId ? getInteractionState(userId, book.id) : null,
    getRatingSummary(book.id),
  ]);
  const similar = await getMoreLikeThis(book.id, userId); // logged for signed-in patrons before it returns
  const subject = book.genres[0];

  return (
    <>
      <div className="wrap pt-7">
        <nav aria-label="Breadcrumb" className="flex flex-wrap gap-2 text-sm font-medium text-muted">
          <Link href="/catalogue" className="text-accent hover:text-accent-hover">
            Catalogue
          </Link>
          {subject && (
            <>
              <span aria-hidden>/</span>
              <Link href={`/catalogue?genre=${encodeURIComponent(subject)}`} className="text-accent hover:text-accent-hover">
                {genreLabel(subject)}
              </Link>
            </>
          )}
          <span aria-hidden>/</span>
          <span aria-current="page" className="text-ink">
            {book.title}
          </span>
        </nav>
      </div>

      <section className="wrap flex flex-wrap items-start gap-12 pt-8 pb-16">
        <div className="max-w-[300px] min-w-[200px] flex-[0_1_300px] max-[760px]:max-w-[220px]">
          <BookCover
            title={book.title}
            author={book.author}
            genre={subject}
            coverUrl={book.coverUrl}
            priority
            shadow="lift"
            sizes="(min-width: 760px) 300px, 220px"
          />
        </div>

        <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-5">
          <div className="flex flex-col gap-2.5">
            <h1 className="text-[34px] leading-[1.1] tracking-[-0.015em] sm:text-[44px]">{book.title}</h1>
            <p className="text-lg text-ink-3">
              {book.author}
              {book.publicationYear !== null && ` · ${formatYear(book.publicationYear)}`}
            </p>
          </div>
          <div className="flex items-center gap-2.5 text-[15px] font-medium text-ink-2">
            {ratings.count > 0 && ratings.average !== null ? (
              <>
                <StarRating value={ratings.average} readOnly className="gap-0.5" />
                <span>
                  {ratings.average.toFixed(1)} average · {ratings.count.toLocaleString("en")}{" "}
                  {ratings.count === 1 ? "rating" : "ratings"}
                </span>
              </>
            ) : (
              <span className="text-muted">Not rated yet</span>
            )}
          </div>
          {book.genres.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Subjects">
              {book.genres.map((g) => (
                <li key={g}>
                  <Link href={`/catalogue?genre=${encodeURIComponent(g)}`} className="pill">
                    {genreLabel(g)}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className="flex max-w-[640px] flex-col gap-2.5">
            <h2 className="mt-2 text-xl">About this book</h2>
            {book.description ? (
              <p className="leading-[1.7] whitespace-pre-line text-ink-2">{book.description}</p>
            ) : (
              <p className="text-muted">This book has no description yet.</p>
            )}
          </div>
        </div>

        {isStaff ? (
          <aside
            aria-labelledby="staff-heading"
            className="form-panel max-w-[360px] min-w-[280px] flex-[1_1_300px] gap-4 p-6 max-[760px]:max-w-none"
          >
            <h2 id="staff-heading" className="text-lg">
              Staff view
            </h2>
            <p className="text-[15px] text-ink-3">
              You&rsquo;re signed in with a staff account, which can&rsquo;t borrow or rate. Members see the borrow panel here.
            </p>
            <Link href={`/admin/books?edit=${book.id}`} className={buttonClasses("primary")}>
              Edit this book
            </Link>
          </aside>
        ) : (
          <BookActions
            bookId={book.id}
            signedIn={!!userId}
            onLoan={state?.onLoan ?? false}
            dueAt={state?.dueAt?.toISOString() ?? null}
            rating={state?.rating ?? 0}
            className="max-w-[360px] min-w-[280px] flex-[1_1_300px] max-[760px]:max-w-none"
          />
        )}
      </section>

      {similar.length > 0 && (
        <section aria-labelledby="more-like-this" className="border-t border-line bg-surface">
          <div className="wrap flex flex-col gap-7 pt-14 pb-[72px]">
            <div className="flex flex-col gap-1.5">
              <h2 id="more-like-this" className="text-[28px]">
                More like this
              </h2>
              <p className="text-[15px] text-muted">Each one says why it&rsquo;s here.</p>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-[22px] gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] lg:grid-cols-6">
              {similar.map((item) => (
                <li key={item.book.id} className="flex">
                  <BookCard book={item.book} reason={item.reason} className="w-full" />
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  );
}

function formatYear(year: number) {
  return year < 0 ? `${-year} BC` : String(year);
}
