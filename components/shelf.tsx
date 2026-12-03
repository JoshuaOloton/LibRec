import Link from "next/link";
import { BookCover } from "@/components/book-cover";
import { ReasonSlip } from "@/components/reason-slip";
import { Fade } from "@/components/shelf-fade";
import { buttonClasses } from "@/components/ui/button";
import type { ServedItem } from "@/server/services/recommendations";

type TopDetail = { publicationYear: number | null; description: string | null };

/** Top pick: the large navy panel with the amber badge, its reason, the start of the description and its actions. */
export function TopPick({ item, detail }: { item: ServedItem; detail: TopDetail | null }) {
  const { book } = item;
  const href = `/book/${book.id}`;
  return (
    <section aria-labelledby="top-pick" className="wrap pb-12 max-[760px]:pb-6">
      <Fade id={book.id}>
        <div className="grid grid-cols-[minmax(150px,220px)_1fr] gap-x-10 gap-y-4 rounded-3xl bg-panel p-9 text-on-panel [grid-template-areas:'cover_head'_'cover_body'] max-[760px]:grid-cols-[96px_1fr] max-[760px]:gap-x-3.5 max-[760px]:gap-y-3.5 max-[760px]:rounded-[20px] max-[760px]:p-[18px] max-[760px]:[grid-template-areas:'cover_head'_'body_body']">
          <div className="self-center [grid-area:cover]">
            <BookCover
              title={book.title}
              author={book.author}
              genre={book.genres[0]}
              coverUrl={book.coverUrl}
              priority
              sizes="(min-width: 760px) 220px, 96px"
              className="shadow-[0_24px_48px_rgba(0,0,0,.35)]"
              shadow="none"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-4 self-end [grid-area:head] max-[760px]:gap-2 max-[760px]:self-center">
            <span className="self-start rounded-full bg-amber px-3 py-1.5 text-xs font-bold tracking-[0.1em] text-on-amber uppercase max-[760px]:px-2.5 max-[760px]:py-1 max-[760px]:text-[11px]">
              Top pick
            </span>
            <h2 id="top-pick" className="text-[40px] leading-[1.1] tracking-[-0.015em] max-[760px]:text-[22px]">
              {book.title}
            </h2>
            <p className="text-[17px] text-on-panel-2 max-[760px]:text-[13px]">
              {book.author}
              {detail?.publicationYear != null && ` · ${detail.publicationYear}`}
            </p>
          </div>
          {/* Under the title beside the cover; full width under both on phones. */}
          <div className="flex min-w-0 flex-col gap-4 self-start [grid-area:body] max-[760px]:gap-3.5">
            <ReasonSlip reason={item.reason} alsoRated={item.alsoRated} variant="panel" className="max-w-[560px] max-[760px]:text-sm" />
            {detail?.description && (
              <p className="line-clamp-3 max-w-[600px] text-[15px] leading-[1.65] text-on-panel-2 max-[760px]:hidden">{detail.description}</p>
            )}
            <div className="flex flex-wrap gap-2.5 pt-1 max-[760px]:pt-0">
              <Link href={href} className={buttonClasses("amber", "max-[760px]:flex-1", "lg")}>
                Borrow
              </Link>
              <Link href={`${href}#borrow-heading`} className={buttonClasses("light", "max-[760px]:flex-1", "lg")}>
                Rate it
              </Link>
              <Link href={href} className={buttonClasses("light", "max-[760px]:hidden", "lg")}>
                View details
              </Link>
            </div>
          </div>
        </div>
      </Fade>
    </section>
  );
}

/** "More picks for you": a 4-column grid (3 below 1000px), a sideways swipe row on phones. Every pick shows its reason. */
export function MorePicks({ items }: { items: ServedItem[] }) {
  return (
    <section aria-labelledby="more-picks" className="wrap flex flex-col gap-[22px] pb-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="more-picks" className="text-[26px] max-[760px]:text-[19px]">
          More picks for you
        </h2>
        <span className="text-sm text-muted min-[761px]:hidden" aria-hidden>
          Swipe →
        </span>
      </div>
      <ul
        aria-label="More picks"
        className="grid grid-cols-4 gap-[22px] max-[1000px]:grid-cols-3 max-[760px]:-mx-[18px] max-[760px]:flex max-[760px]:snap-x max-[760px]:snap-mandatory max-[760px]:gap-3.5 max-[760px]:overflow-x-auto max-[760px]:px-[18px] max-[760px]:pb-2.5 max-[760px]:[scrollbar-width:none]"
      >
        {items.map((item) => (
          <li key={item.book.id} className="flex max-[760px]:flex-[0_0_72%] max-[760px]:snap-start">
            <Fade id={item.book.id} className="flex w-full">
              <Link href={`/book/${item.book.id}`} className="pcard w-full">
                <BookCover
                  title={item.book.title}
                  author={item.book.author}
                  genre={item.book.genres[0]}
                  coverUrl={item.book.coverUrl}
                  aspect="3/4"
                  shadow="none"
                  className="rounded-lg"
                  sizes="(min-width: 1000px) 260px, (min-width: 760px) 33vw, 72vw"
                />
                <div className="flex flex-col gap-1">
                  <span className="text-base leading-[1.3] font-semibold">{item.book.title}</span>
                  <span className="text-[13px] text-muted">{item.book.author}</span>
                </div>
                <ReasonSlip reason={item.reason} alsoRated={item.alsoRated} className="mt-auto" />
              </Link>
            </Fade>
          </li>
        ))}
      </ul>
    </section>
  );
}
