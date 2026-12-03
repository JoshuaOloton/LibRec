import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { auth } from "@/auth";
import { BookCover } from "@/components/book-cover";
import { ReasonSlip } from "@/components/reason-slip";
import { SiteShell } from "@/components/site-shell";
import { SubjectTile } from "@/components/subject-tile";
import { buttonClasses } from "@/components/ui/button";
import { STAFF_HOME } from "@/lib/roles";
import { getGenres, getLandingBooks } from "@/server/services/catalogue";

export const metadata: Metadata = {
  title: { absolute: "LibRec: book recommendations with a reason for every pick" },
};

/** Subjects per group on Home; the catalogue lists them all. */
const SUBJECTS_SHOWN = 6;

const steps = [
  {
    image: "/images/step1-choose.webp",
    alt: "A hand choosing a book from a row of colourful spines",
    title: "Tell us what you like",
    body: "Pick a few subjects, or rate books you've already read. One choice is enough to begin.",
  },
  {
    image: "/images/step2-shelf.webp",
    alt: "A stack of books with bookmarks beside a desk lamp",
    title: "Get your shelf",
    body: "See books picked for you straight away, each with a short note saying why it's there.",
  },
  {
    image: "/images/step3-borrow.webp",
    alt: "A student being handed a book at the library desk",
    title: "Borrow and rate",
    body: "Every book you borrow or rate teaches your shelf a little more about your taste.",
  },
];

/** The four kinds of reason a pick can carry (lib/reason.ts), with sample titles. */
const reasons = [
  "Because you rated Pride and Prejudice",
  "Similar to Things Fall Apart, which you borrowed",
  "Readers with similar taste rated this 4.3★",
  "Matches your interest in history",
];

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="flex-none text-mint">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export default async function Home() {
  const [session, genres, { popular }] = await Promise.all([auth(), getGenres(), getLandingBooks(2)]);
  const signedIn = !!session?.user;
  const isStaff = session?.user?.role === "ADMIN";
  const [example, basis] = popular;

  // Academic first, then fiction and general reading; most books first within each.
  const academic = genres.filter((g) => g.academic).slice(0, SUBJECTS_SHOWN);
  const general = genres.filter((g) => !g.academic).slice(0, SUBJECTS_SHOWN);

  return (
    <SiteShell>
      <section aria-label="Introduction" className="hero relative overflow-hidden bg-hero">
        <div className="hero-bg" aria-hidden />
        <div className="hero-shade" aria-hidden />
        <div className="wrap relative flex flex-wrap items-center gap-14 pt-16 pb-20 sm:pt-[104px] sm:pb-[120px]">
          <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-6">
            <p className="hero-line text-[13px] font-semibold tracking-[0.08em] text-mint uppercase">
              Your library, with a reading guide
            </p>
            <h1 className="hero-line text-[40px] leading-[1.08] tracking-[-0.02em] text-on-panel sm:text-[56px]">
              Find your next good book, and see why it suits you.
            </h1>
            <p className="hero-line max-w-[540px] text-[17px] leading-relaxed text-on-hero sm:text-[19px]">
              LibRec suggests books from your library that you&rsquo;re likely to enjoy. Every suggestion tells you why it
              was picked, so you can decide in seconds whether it&rsquo;s worth borrowing.
            </p>
            <div className="hero-line flex flex-wrap gap-3 pt-2">
              {isStaff ? (
                <Link href={STAFF_HOME} className={buttonClasses("primary", undefined, "lg")}>
                  Go to staff pages
                </Link>
              ) : (
                <Link href={signedIn ? "/recommendations" : "/register"} className={buttonClasses("primary", undefined, "lg")}>
                  Get suggestions
                </Link>
              )}
              <Link href="/catalogue" className={buttonClasses("light", undefined, "lg")}>
                Browse the catalogue
              </Link>
            </div>
            <p className="hero-line text-sm text-on-hero-2">
              {isStaff
                ? "You're signed in with a staff account. Members get the suggestions."
                : signedIn
                  ? "Your shelf updates every time you borrow or rate." : "Free for library members. New here? One subject is enough to start."}
            </p>
          </div>

          {example && basis && (
            <div className="flex min-w-0 flex-[1_1_420px] justify-center">
              <div className="hero-card relative flex w-full max-w-[460px] flex-col gap-[18px] rounded-[20px] border border-line bg-surface p-6 text-ink shadow-[0_30px_70px_rgba(0,0,0,.35)]">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">Example pick</span>
                  <span className="rounded-full bg-soft px-2.5 py-1 text-xs font-semibold text-accent">Available</span>
                </div>
                <div className="flex gap-5">
                  <div className="w-[132px] flex-none">
                    <BookCover
                      title={example.title}
                      author={example.author}
                      genre={example.genres[0]}
                      coverUrl={example.coverUrl}
                      sizes="132px"
                      priority
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-2.5">
                    <h2 className="text-[22px] leading-[1.2]">{example.title}</h2>
                    <p className="text-sm text-muted">
                      {example.author}
                      {example.publicationYear != null && ` · ${example.publicationYear}`}
                    </p>
                    <ReasonSlip reason={{ kind: "borrowed", book: basis.title }} className="text-sm" />
                  </div>
                </div>
                <div className="flex gap-2.5">
                  <Link href={`/book/${example.id}`} className={buttonClasses("primary", "flex-1")}>
                    Borrow
                  </Link>
                  <Link href={`/book/${example.id}`} className={buttonClasses("secondary", "flex-1")}>
                    Rate
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="subjects" className="border-y border-line bg-surface">
        <div className="wrap flex flex-col gap-7 pt-16 pb-[72px]">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-2">
              <h2 id="subjects" className="text-[32px] tracking-[-0.01em]">
                Popular subjects
              </h2>
              <p className="text-muted">Jump straight into a shelf. Study material first, then fiction and general reading.</p>
            </div>
            <Link href="/catalogue" className="text-[15px] font-semibold text-accent hover:text-accent-hover">
              See all subjects →
            </Link>
          </div>
          {academic.length > 0 && (
            <>
              <h3 className="eyebrow">Academic</h3>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
                {academic.map((g) => (
                  <li key={g.genre}>
                    <SubjectTile genre={g.genre} academic />
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3 className="eyebrow mt-2">Fiction &amp; general reading</h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
            {general.map((g) => (
              <li key={g.genre}>
                <SubjectTile genre={g.genre} />
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="how-it-works" className="wrap flex flex-col gap-9 py-20">
        <div className="flex flex-col items-center gap-2 text-center">
          <h2 id="how-it-works" className="text-[32px] tracking-[-0.01em]">
            How it works
          </h2>
          <p className="text-muted">Three steps, and your shelf keeps getting better.</p>
        </div>
        <ol className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-5">
          {steps.map((step, i) => (
            <li key={step.title} className="step flex flex-col gap-3 overflow-hidden rounded-2xl border border-line bg-surface p-7">
              <div className="relative -mx-7 -mt-7 mb-2 aspect-[4/3] overflow-hidden">
                <Image src={step.image} alt={step.alt} fill sizes="(min-width: 1200px) 380px, (min-width: 760px) 50vw, 100vw" className="object-cover" />
              </div>
              <span aria-hidden className="grid size-10 place-items-center rounded-full bg-panel text-base font-bold text-on-panel">
                {i + 1}
              </span>
              <h3 className="text-xl">
                <span className="sr-only">Step {i + 1}: </span>
                {step.title}
              </h3>
              <p className="text-[15px] leading-relaxed text-ink-3">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="why" className="wrap pb-[88px]">
        <div className="flex flex-wrap items-center gap-9 rounded-3xl bg-panel p-8 text-on-panel sm:p-12">
          <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-3">
            <h2 id="why" className="text-[30px] leading-[1.2]">
              Every pick tells you why.
            </h2>
            <p className="leading-relaxed text-on-panel-2">No mystery lists. You always see the reason a book is on your shelf.</p>
          </div>
          <ul className="flex min-w-0 flex-[1_1_420px] flex-col gap-2.5">
            {reasons.map((r) => (
              <li key={r} className="why-row flex items-center gap-2.5 rounded-xl border border-glass-line bg-glass px-4 py-3 text-[15px] font-medium">
                <CheckIcon />
                {r}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </SiteShell>
  );
}
