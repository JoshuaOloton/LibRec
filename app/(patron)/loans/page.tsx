import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { BookCover } from "@/components/book-cover";
import { LoanButtons } from "@/components/loan-buttons";
import { formatNaira, lateFeePerDay, maxRenewals, renewalDays } from "@/lib/loans";
import { listLoans } from "@/server/services/interactions";

export const metadata: Metadata = { title: "My loans" };
// Status and late fees depend on the current time.
export const dynamic = "force-dynamic";

type Loans = Awaited<ReturnType<typeof listLoans>>;
type Loan = Loans["active"][number];

const dueFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "On time" / "Due soon" / "Overdue 3 days", with the due line under the author. */
function status(loan: Loan) {
  if (loan.status === "OVERDUE") {
    const days = loan.lateFee / lateFeePerDay;
    return {
      tag: `Overdue ${plural(days, "day", "days")}`,
      tone: "tag-late",
      due: `Was due ${dueFormat.format(loan.dueAt)} · fee ${formatNaira(loan.lateFee)}`,
    };
  }
  const due = `Due ${dueFormat.format(loan.dueAt)}${loan.daysLeft <= 1 ? " (tomorrow)" : ""}`;
  return loan.status === "DUE_SOON" ? { tag: "Due soon", tone: "tag-soon", due } : { tag: "On time", tone: "tag-ok", due };
}

export default async function LoansPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=%2Floans");

  const { active, returned } = await listLoans(Number(session.user.id));
  const dueSoon = active.filter((l) => l.status === "DUE_SOON").length;
  const feesSoFar = active.reduce((sum, l) => sum + l.lateFee, 0);
  const renewRule = maxRenewals === 1 ? "once" : `${maxRenewals} times`;
  const renewFor = renewalDays === 7 ? "another week" : `${renewalDays} more days`;

  return (
    <div className="wrap flex max-w-[1000px] flex-col gap-8 pt-10 pb-20">
      <div className="flex flex-col gap-2">
        <h1 className="text-[40px] tracking-[-0.015em] max-[760px]:text-[32px]">My loans</h1>
        <p className="text-ink-3">
          Borrowing is free. Late returns cost {formatNaira(lateFeePerDay)} a day. Each book can be renewed {renewRule} for{" "}
          {renewFor}.
        </p>
      </div>

      <dl className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3.5">
        <Tile label="On loan" value={String(active.length)} />
        <Tile label="Due soon" value={String(dueSoon)} tone="text-soon" />
        <Tile label="Late fees so far" value={formatNaira(feesSoFar)} tone={feesSoFar > 0 ? "text-late" : undefined} />
      </dl>

      <section aria-labelledby="on-loan" className="flex flex-col gap-3">
        <h2 id="on-loan" className="text-[22px]">
          On loan now
        </h2>
        {active.length === 0 ? (
          <div className="rounded-[14px] border border-dashed border-dash bg-surface p-7 text-center text-[15px] font-medium text-ink-3">
            Nothing on loan.{" "}
            <Link href="/recommendations" className="text-accent hover:text-accent-hover">
              Find something on your shelf →
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {active.map((loan) => {
              const s = status(loan);
              return (
                <li key={loan.bookId} className="loan-row flex flex-wrap items-center gap-[18px] rounded-2xl border border-line bg-surface px-5 py-4">
                  <Link href={`/book/${loan.bookId}`} tabIndex={-1} aria-hidden className="w-[52px] flex-none">
                    <BookCover title={loan.book.title} author={loan.book.author} genre={loan.book.genres[0]} coverUrl={loan.book.coverUrl} sizes="52px" shadow="none" className="rounded" />
                  </Link>
                  <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1.5">
                    <Link href={`/book/${loan.bookId}`} className="text-[17px] font-semibold text-ink hover:text-accent">
                      {loan.book.title}
                    </Link>
                    <span className="text-sm text-muted">{loan.book.author}</span>
                    <span className="text-sm font-medium text-ink-2">{s.due}</span>
                  </div>
                  <span className={`tag ${s.tone}`}>{s.tag}</span>
                  <LoanButtons
                    bookId={loan.bookId}
                    title={loan.book.title}
                    canRenew={loan.canRenew}
                    renewed={loan.renewals >= maxRenewals}
                    overdue={loan.status === "OVERDUE"}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {returned.length > 0 && (
        <section aria-labelledby="returned" className="flex flex-col gap-3">
          <h2 id="returned" className="text-[22px]">
            Returned
          </h2>
          <ul className="overflow-hidden rounded-2xl border border-line bg-surface">
            {returned.map((loan) => (
              <li key={loan.bookId} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-3 px-5 py-3.5 last:border-b-0">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[15px] font-semibold">{loan.book.title}</span>
                  <span className="text-[13px] text-muted">
                    Returned {dayMonth.format(loan.returnedAt!)}
                    {loan.lateFee > 0 && ` · ${formatNaira(loan.lateFee)} late fee`}
                    {loan.rating ? ` · you rated it ${loan.rating}★` : " · not rated yet"}
                  </span>
                </div>
                <Link
                  href={`/book/${loan.bookId}#borrow-heading`}
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:text-accent-hover"
                >
                  {loan.rating ? "Change rating" : "Rate this book"}
                  <span className="sr-only">: {loan.book.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-[14px] border border-line bg-surface px-5 py-[18px]">
      <dt className="text-[13px] font-semibold text-muted">{label}</dt>
      <dd className={`font-serif text-[30px] font-semibold ${tone ?? ""}`}>{value}</dd>
    </div>
  );
}
