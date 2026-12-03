import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";

export const TOP_N = 10;
export const UNREAD_LIST_LIMIT = 25;

/** Time range for the Statistics page (DECISIONS 2026-12-03). "all" is the default: the dataset's dates are older. */
export const RANGES = ["30d", "term", "year", "all"] as const;
export type Range = (typeof RANGES)[number];

export const RANGE_LABEL: Record<Range, string> = {
  "30d": "Last 30 days",
  term: "This term",
  year: "This year",
  all: "All time",
};

export function isRange(value: string | undefined): value is Range {
  return (RANGES as readonly string[]).includes(value ?? "");
}

/**
 * Start of a range. Terms are the academic year's three four-month terms: September–December, January–April and
 * May–August.
 */
export function rangeStart(range: Range, now = new Date()): Date | null {
  const y = now.getFullYear();
  switch (range) {
    case "30d":
      return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    case "term": {
      const m = now.getMonth(); // 0 = January
      return new Date(y, m >= 8 ? 8 : m >= 4 ? 4 : 0, 1);
    }
    case "year":
      return new Date(y, 0, 1);
    case "all":
      return null;
  }
}

export interface RankedBook {
  bookId: number;
  title: string;
  author: string;
  count: number;
  /** Mean rating, for the most-rated list. */
  meanRating?: number;
}

export interface MonthBucket {
  /** "2025-03" */
  month: string;
  /** Interactions whose timestamps are synthetic: the Cycle 0 dataset and the demo accounts. */
  synthetic: number;
  /** Interactions recorded in the running app, with real timestamps. */
  recorded: number;
}

/** Borrows and ratings per week (30 days, term) or per month (year, all time), for the activity chart. */
export interface ActivityBucket {
  /** Start of the bucket. */
  start: Date;
  borrows: number;
  ratings: number;
}

/** Kinds of reason a suggestion is shown with (lib/reason.ts), grouped from RecommendationLog.reason. */
export type ReasonKind = "rated" | "borrowed" | "similar-readers" | "interest" | "similar-to";

export interface Statistics {
  range: Range;
  totals: { books: number; patrons: number; borrows: number; ratings: number; logged: number };
  mostBorrowed: RankedBook[];
  mostRated: RankedBook[];
  activity: { unit: "week" | "month"; buckets: ActivityBucket[] };
  /** All time, split by whether the timestamp is synthetic. */
  interactionsOverTime: MonthBucket[];
  unreadHoldings: {
    count: number;
    share: number;
    sample: { bookId: number; title: string; author: string; genres: string[]; createdAt: Date }[];
  };
  sourceMix: { source: "CONTENT" | "COLLABORATIVE" | "HYBRID"; count: number; share: number }[];
  reasonMix: { kind: ReasonKind; count: number; share: number }[];
}

/**
 * A timestamp is synthetic when the interaction came from the Cycle 0 dataset (its patrons are the seeded
 * `userNNN@librec.test` accounts) or was flagged `simulated` (the demo accounts). Everything else was recorded by the
 * running app and has a real timestamp.
 */
const SYNTHETIC = `(u.email LIKE '%@librec.test' OR i.simulated)`;

/**
 * The reason's opening words decide its kind. "…which you borrowed" (and the older "…you borrowed") is a borrowed
 * book; any other "Similar to …" is More like this on a book page.
 */
const REASON_KIND = Prisma.sql`CASE
  WHEN reason LIKE 'Because you rated %' THEN 'rated'
  WHEN reason LIKE 'Similar to %you borrowed%' THEN 'borrowed'
  WHEN reason LIKE 'Readers with similar taste%' THEN 'similar-readers'
  WHEN reason LIKE 'Matches your interest%' THEN 'interest'
  WHEN reason LIKE 'Similar to %' THEN 'similar-to'
END`;
const REASON_ORDER: ReasonKind[] = ["rated", "borrowed", "similar-readers", "interest", "similar-to"];

/**
 * FR11 / TC13: usage and circulation statistics, computed from the recorded interactions and recommendation log.
 * `range` limits borrows, ratings, the rankings, the activity chart and both mixes to that period; book and patron
 * counts, unread holdings and the all-time month table are not limited.
 */
export async function getStatistics(range: Range = "all", now = new Date()): Promise<Statistics> {
  const start = rangeStart(range, now);
  const since = start ? { gte: start } : undefined;
  const iSince = start ? Prisma.sql`AND i.timestamp >= ${start}` : Prisma.empty;
  const lSince = start ? Prisma.sql`AND served_at >= ${start}` : Prisma.empty;

  const [books, patrons, borrows, ratings, logged] = await Promise.all([
    prisma.book.count(),
    prisma.user.count({ where: { role: "PATRON" } }),
    prisma.interaction.count({ where: { type: "BORROW", timestamp: since } }),
    prisma.interaction.count({ where: { type: "RATE", timestamp: since } }),
    prisma.recommendationLog.count({ where: { servedAt: since } }),
  ]);

  const mostBorrowed = await prisma.$queryRaw<{ book_id: number; title: string; author: string; n: bigint }[]>`
    SELECT b.book_id, b.title, b.author, COUNT(*) AS n
    FROM interactions i JOIN books b ON b.book_id = i.book_id
    WHERE i.interaction_type = 'BORROW' ${iSince}
    GROUP BY b.book_id, b.title, b.author
    ORDER BY n DESC, b.title ASC, b.book_id ASC
    LIMIT ${TOP_N}`;

  const mostRated = await prisma.$queryRaw<{ book_id: number; title: string; author: string; n: bigint; mean: number }[]>`
    SELECT b.book_id, b.title, b.author, COUNT(*) AS n, AVG(i.rating_value)::float AS mean
    FROM interactions i JOIN books b ON b.book_id = i.book_id
    WHERE i.interaction_type = 'RATE' ${iSince}
    GROUP BY b.book_id, b.title, b.author
    ORDER BY n DESC, b.title ASC, b.book_id ASC
    LIMIT ${TOP_N}`;

  const unit = range === "30d" || range === "term" ? "week" : "month";
  const activity = await prisma.$queryRaw<{ start: Date; borrows: bigint; ratings: bigint }[]>`
    SELECT date_trunc(${unit}, i.timestamp) AS start,
           COUNT(*) FILTER (WHERE i.interaction_type = 'BORROW') AS borrows,
           COUNT(*) FILTER (WHERE i.interaction_type = 'RATE') AS ratings
    FROM interactions i
    WHERE TRUE ${iSince}
    GROUP BY 1 ORDER BY 1`;

  const months = await prisma.$queryRawUnsafe<{ month: string; synthetic: bigint; recorded: bigint }[]>(`
    SELECT to_char(date_trunc('month', i.timestamp), 'YYYY-MM') AS month,
           COUNT(*) FILTER (WHERE ${SYNTHETIC}) AS synthetic,
           COUNT(*) FILTER (WHERE NOT ${SYNTHETIC}) AS recorded
    FROM interactions i JOIN users u ON u.user_id = i.user_id
    GROUP BY 1 ORDER BY 1`);

  const unreadCount = await prisma.book.count({ where: { interactions: { none: {} } } });
  const unread = await prisma.book.findMany({
    where: { interactions: { none: {} } },
    select: { id: true, title: true, author: true, genres: true, createdAt: true },
    orderBy: [{ title: "asc" }, { id: "asc" }],
    take: UNREAD_LIST_LIMIT,
  });

  const mix = await prisma.recommendationLog.groupBy({
    by: ["sourceComponent"],
    where: { servedAt: since },
    _count: { _all: true },
  });
  const mixTotal = mix.reduce((s, m) => s + m._count._all, 0);
  const order = ["CONTENT", "COLLABORATIVE", "HYBRID"] as const;

  const reasons = await prisma.$queryRaw<{ kind: ReasonKind | null; n: bigint }[]>`
    SELECT ${REASON_KIND} AS kind, COUNT(*) AS n
    FROM recommendation_logs
    WHERE reason IS NOT NULL ${lSince}
    GROUP BY 1`;
  const reasonCounts = new Map(reasons.filter((r) => r.kind).map((r) => [r.kind!, Number(r.n)]));
  const reasonTotal = [...reasonCounts.values()].reduce((s, n) => s + n, 0);

  return {
    range,
    totals: { books, patrons, borrows, ratings, logged },
    mostBorrowed: mostBorrowed.map((r) => ({ bookId: r.book_id, title: r.title, author: r.author, count: Number(r.n) })),
    mostRated: mostRated.map((r) => ({
      bookId: r.book_id,
      title: r.title,
      author: r.author,
      count: Number(r.n),
      meanRating: r.mean,
    })),
    activity: {
      unit,
      buckets: activity.map((a) => ({ start: a.start, borrows: Number(a.borrows), ratings: Number(a.ratings) })),
    },
    interactionsOverTime: months.map((m) => ({ month: m.month, synthetic: Number(m.synthetic), recorded: Number(m.recorded) })),
    unreadHoldings: {
      count: unreadCount,
      share: books === 0 ? 0 : unreadCount / books,
      sample: unread.map((b) => ({ bookId: b.id, title: b.title, author: b.author, genres: b.genres, createdAt: b.createdAt })),
    },
    sourceMix: order
      .map((source) => ({ source, count: mix.find((m) => m.sourceComponent === source)?._count._all ?? 0 }))
      .filter((m) => m.count > 0)
      .map((m) => ({ ...m, share: mixTotal === 0 ? 0 : m.count / mixTotal })),
    reasonMix: REASON_ORDER.map((kind) => ({ kind, count: reasonCounts.get(kind) ?? 0 }))
      .filter((m) => m.count > 0)
      .map((m) => ({ ...m, share: reasonTotal === 0 ? 0 : m.count / reasonTotal })),
  };
}
