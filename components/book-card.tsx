import Link from "next/link";
import { BookCover } from "@/components/book-cover";
import { ReasonSlip, type Reason } from "@/components/reason-slip";
import { cn, genreLabel } from "@/lib/utils";

export type BookSummary = {
  id: number;
  title: string;
  author: string;
  genres: string[];
  coverUrl: string | null;
  publicationYear?: number | null;
};

type Props = {
  book: BookSummary;
  /** Present on suggestions; shown as the compact tinted note under the author. */
  reason?: Reason;
  /** CF prediction (>= 4.0) for the note's second line. */
  alsoRated?: number;
  /** Catalogue: show the primary subject under the author. */
  showSubject?: boolean;
  priority?: boolean;
  sizes?: string;
  className?: string;
};

/** The design's `.card`: one link holding the cover (lifts on hover), the title, author · year, then subject or reason. */
export function BookCard({ book, reason, alsoRated, showSubject = false, priority, sizes, className }: Props) {
  const year = book.publicationYear;
  return (
    <Link href={`/book/${book.id}`} className={cn("card", className)}>
      <BookCover
        title={book.title}
        author={book.author}
        genre={book.genres[0]}
        coverUrl={book.coverUrl}
        priority={priority}
        sizes={sizes}
      />
      <div className="flex flex-col gap-1">
        <span className="ttl text-[15px] leading-[1.3] font-semibold">{book.title}</span>
        <span className="text-[13px] text-muted">
          {book.author}
          {year != null && ` · ${year < 0 ? `${-year} BC` : year}`}
        </span>
        {showSubject && book.genres[0] && (
          <span className="text-xs font-medium text-accent">{genreLabel(book.genres[0])}</span>
        )}
        {reason && <ReasonSlip reason={reason} alsoRated={alsoRated} variant="compact" className="mt-1" />}
      </div>
    </Link>
  );
}

export function BookCardSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      <div className="skeleton aspect-[2/3] w-full rounded-[6px]" />
      <div className="skeleton h-4 w-4/5 rounded-sm" />
      <div className="skeleton h-3.5 w-1/2 rounded-sm" />
    </div>
  );
}
