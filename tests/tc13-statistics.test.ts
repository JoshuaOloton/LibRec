import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { getStatistics } from "@/server/services/statistics";
import { createPatron, resetDb, seedFixtureBooks } from "./helpers";

type Book = Awaited<ReturnType<typeof seedFixtureBooks>>[number];
let books: Book[];
let a: number;
let b: number;
let c: number;

const at = (iso: string) => new Date(iso);

async function interact(userId: number, bookId: number, type: "BORROW" | "RATE", ratingValue: number | null, when: string, simulated = false) {
  await prisma.interaction.create({ data: { userId, bookId, type, ratingValue, timestamp: at(when), simulated } });
}

beforeEach(async () => {
  await resetDb();
  books = await seedFixtureBooks();
  a = (await createPatron("a@example.com")).id;
  b = (await createPatron("b@example.com")).id;
  // A patron from the Cycle 0 dataset: their timestamps are synthetic.
  c = (await prisma.user.create({ data: { name: "Patron 9", email: "user9@librec.test", passwordHash: "x" } })).id;
});

describe("TC13 statistics (FR11)", () => {
  it("is an empty but valid report when nothing has been recorded", async () => {
    const s = await getStatistics();
    expect(s.totals).toMatchObject({ books: 6, patrons: 3, borrows: 0, ratings: 0, logged: 0 });
    expect(s.mostBorrowed).toEqual([]);
    expect(s.mostRated).toEqual([]);
    expect(s.interactionsOverTime).toEqual([]);
    expect(s.sourceMix).toEqual([]);
    expect(s.unreadHoldings.count).toBe(6);
  });

  it("ranks the most borrowed and most rated books from the recorded interactions", async () => {
    // Borrows: book0 x3, book1 x2, book2 x1.  Ratings: book1 x3 (5, 4, 3), book0 x1 (2).
    for (const u of [a, b, c]) await interact(u, books[0].id, "BORROW", null, "2025-01-10T00:00:00Z");
    for (const u of [a, b]) await interact(u, books[1].id, "BORROW", null, "2025-01-11T00:00:00Z");
    await interact(a, books[2].id, "BORROW", null, "2025-01-12T00:00:00Z");
    await interact(a, books[1].id, "RATE", 5, "2025-01-13T00:00:00Z");
    await interact(b, books[1].id, "RATE", 4, "2025-01-13T00:00:00Z");
    await interact(c, books[1].id, "RATE", 3, "2025-01-13T00:00:00Z");
    await interact(a, books[0].id, "RATE", 2, "2025-01-14T00:00:00Z");

    const s = await getStatistics();
    expect(s.totals).toMatchObject({ borrows: 6, ratings: 4 });
    expect(s.mostBorrowed.map((r) => [r.title, r.count])).toEqual([
      ["The Dragon Keeper", 3],
      ["Wizard of the Coast", 2],
      ["Orbital Decay", 1],
    ]);
    expect(s.mostRated.map((r) => [r.title, r.count])).toEqual([
      ["Wizard of the Coast", 3],
      ["The Dragon Keeper", 1],
    ]);
    expect(s.mostRated[0].meanRating).toBeCloseTo(4, 12); // (5 + 4 + 3) / 3
    expect(s.mostRated[1].meanRating).toBeCloseTo(2, 12);
  });

  it("buckets interactions by month and separates synthetic timestamps from recorded ones", async () => {
    await interact(c, books[0].id, "RATE", 5, "2025-01-05T12:00:00Z"); // dataset patron: synthetic
    await interact(c, books[1].id, "BORROW", null, "2025-01-20T12:00:00Z", true); // simulated flag: synthetic
    await interact(a, books[2].id, "BORROW", null, "2025-01-25T12:00:00Z"); // a real patron: recorded
    await interact(a, books[3].id, "RATE", 4, "2025-03-02T12:00:00Z"); // recorded, two months later

    const s = await getStatistics();
    expect(s.interactionsOverTime).toEqual([
      { month: "2025-01", synthetic: 2, recorded: 1 },
      { month: "2025-03", synthetic: 0, recorded: 1 },
    ]);
  });

  it("lists books nobody has borrowed or rated as unread holdings", async () => {
    await interact(a, books[0].id, "BORROW", null, "2025-01-10T00:00:00Z");
    await interact(b, books[1].id, "RATE", 4, "2025-01-10T00:00:00Z");

    const { unreadHoldings } = (await getStatistics());
    expect(unreadHoldings.count).toBe(4);
    expect(unreadHoldings.share).toBeCloseTo(4 / 6, 12);
    expect(unreadHoldings.sample.map((x) => x.title)).toEqual(["Kitchen Chemistry", "Lagos Nights", "Orbital Decay", "Starship Mathematics"]);
  });

  it("reports the recommendation source mix from the log", async () => {
    const row = (sourceComponent: "CONTENT" | "COLLABORATIVE" | "HYBRID", rank: number) => ({
      userId: a,
      bookId: books[rank].id,
      sourceComponent,
      score: 0.5,
      rank: rank + 1,
    });
    await prisma.recommendationLog.createMany({
      data: [row("CONTENT", 0), row("CONTENT", 1), row("CONTENT", 2), row("COLLABORATIVE", 3)],
    });

    const { sourceMix, totals } = await getStatistics();
    expect(totals.logged).toBe(4);
    expect(sourceMix).toEqual([
      { source: "CONTENT", count: 3, share: 0.75 },
      { source: "COLLABORATIVE", count: 1, share: 0.25 },
    ]);
  });

  it("groups served suggestions by the kind of reason shown", async () => {
    const reasons = [
      "Because you rated Lagos Nights",
      "Because you rated Orbital Decay\nReaders with similar taste also rated this 4.2★",
      "Similar to Lagos Nights, which you borrowed",
      "Similar to Lagos Nights you borrowed", // wording before the redesign
      "Readers with similar taste rated this 4★",
      "Matches your interest in fantasy",
      "Similar to The Dragon Keeper", // More like this
      null, // logged before reasons were stored
    ];
    await prisma.recommendationLog.createMany({
      data: reasons.map((reason, i) => ({ userId: a, bookId: books[i % 6].id, sourceComponent: "CONTENT" as const, score: 0.5, reason })),
    });

    const { reasonMix } = await getStatistics();
    expect(reasonMix.map((m) => [m.kind, m.count])).toEqual([
      ["rated", 2],
      ["borrowed", 2],
      ["similar-readers", 1],
      ["interest", 1],
      ["similar-to", 1],
    ]);
    expect(reasonMix.reduce((s, m) => s + m.share, 0)).toBeCloseTo(1, 12);
  });

  it("limits borrows, ratings, rankings and the activity chart to the chosen range", async () => {
    const now = new Date("2026-12-03T12:00:00Z");
    await interact(a, books[0].id, "BORROW", null, "2026-11-20T12:00:00Z"); // last 30 days, this term, this year
    await interact(a, books[1].id, "RATE", 4, "2026-09-15T12:00:00Z"); // this term (Sep–Dec), this year
    await interact(b, books[2].id, "BORROW", null, "2026-03-01T12:00:00Z"); // this year only
    await interact(c, books[3].id, "RATE", 5, "2025-01-05T12:00:00Z"); // all time only

    const totals = async (range: "30d" | "term" | "year" | "all") => (await getStatistics(range, now)).totals;
    expect(await totals("30d")).toMatchObject({ borrows: 1, ratings: 0, books: 6, patrons: 3 });
    expect(await totals("term")).toMatchObject({ borrows: 1, ratings: 1 });
    expect(await totals("year")).toMatchObject({ borrows: 2, ratings: 1 });
    expect(await totals("all")).toMatchObject({ borrows: 2, ratings: 2 });

    const year = await getStatistics("year", now);
    expect(year.mostRated.map((r) => r.title)).toEqual(["Wizard of the Coast"]);
    expect(year.activity.unit).toBe("month");
    expect(year.activity.buckets.map((x) => [x.borrows, x.ratings])).toEqual([
      [1, 0], // March
      [0, 1], // September
      [1, 0], // November
    ]);
    expect((await getStatistics("30d", now)).activity.unit).toBe("week");
  });
});
