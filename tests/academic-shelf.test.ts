import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { beforeAll, describe, expect, it } from "vitest";
import { loadAcademicBooks } from "@/prisma/demo-data";
import { assertDatasetOnly, loadAcademicIds } from "@/lib/evaluation/dataset-guard";
import { buildContentText } from "@/lib/content-text";
import { prisma } from "@/server/db";
import { countAcademicBooks, getGenres, searchBooks } from "@/server/services/catalogue";
import { regenerateAllFeatures } from "@/server/services/features";
import { getMoreLikeThis, getShelf } from "@/server/services/recommendations";
import { invalidateRecommenderCache } from "@/server/services/recommender-cache";
import { createPatron, resetDb, seedFixtureBooks } from "./helpers";

const ROOT = path.resolve(__dirname, "..");
const csv = (file: string): Record<string, string>[] => parse(readFileSync(path.join(ROOT, file)), { columns: true, skip_empty_lines: true });
const haveAcademicData = existsSync(path.join(ROOT, "data/academic/academic_books.csv"));
const haveDatasetData = existsSync(path.join(ROOT, "data/processed/books_clean.csv"));

describe("evaluation dataset guard", () => {
  const academic = new Set([100001, 100002]);

  it("passes dataset-only input", () => {
    expect(() => assertDatasetOnly([1, 2, 3], [1, 2], academic)).not.toThrow();
  });

  it("throws when an academic book is among the books or the interactions", () => {
    expect(() => assertDatasetOnly([1, 100001], [1], academic)).toThrow(/academic book 100001 \(in books\)/);
    expect(() => assertDatasetOnly([1], [2, 100002], academic)).toThrow(/academic book 100002 \(in interactions\)/);
  });

  it("does nothing when there is no academic shelf", () => {
    expect(() => assertDatasetOnly([100001], [100001], new Set())).not.toThrow();
  });
});

describe.skipIf(!haveAcademicData || !haveDatasetData)("academic shelf data files", () => {
  it("has ids that never meet the dataset's, and no interactions", () => {
    const datasetIds = new Set(csv("data/processed/books_clean.csv").map((b) => Number(b.book_id)));
    const academicIds = loadAcademicIds(ROOT);
    expect(academicIds.size).toBeGreaterThan(0);
    for (const id of academicIds) expect(datasetIds.has(id)).toBe(false);
    const interactionBooks = csv("data/processed/interactions_clean.csv").map((r) => Number(r.book_id));
    expect(() => assertDatasetOnly(datasetIds, interactionBooks, academicIds)).not.toThrow();
  });

  it("loads as source = academic with a title, an author, a description and at least one subject", () => {
    const books = loadAcademicBooks();
    expect(books.length).toBeGreaterThan(0);
    for (const b of books) {
      expect(b.source).toBe("academic");
      expect(b.title && b.author && b.description && b.genres.length).toBeTruthy();
      const year = b.publicationYear ?? 2000; // null is allowed (an implausible year was removed)
      expect(year >= 1450 && year <= 2026).toBe(true);
    }
  });
});

const ACADEMIC = [
  { title: "Linear Algebra Done Properly", author: "Sheldon Axler", genres: ["mathematics"], description: "Vector spaces, linear maps, eigenvalues and matrices for undergraduate students." },
  { title: "Matrix Methods for Engineers", author: "Gilbert Strang", genres: ["mathematics", "engineering"], description: "Matrices, vector spaces and eigenvalues applied to engineering problems." },
  { title: "Organic Reactions", author: "Mary Okafor", genres: ["chemistry"], description: "Mechanisms of organic synthesis, reagents and reaction conditions." },
];

describe("academic books in the catalogue and the engine", () => {
  beforeAll(async () => {
    await resetDb();
    await seedFixtureBooks();
    for (const b of ACADEMIC) {
      await prisma.book.create({ data: { ...b, contentText: buildContentText(b), source: "academic" } });
    }
    await regenerateAllFeatures(prisma);
    invalidateRecommenderCache();
  });

  it("defaults source to dataset", async () => {
    const dragon = await prisma.book.findFirstOrThrow({ where: { title: "The Dragon Keeper" } });
    expect(dragon.source).toBe("dataset");
    expect(await prisma.book.count({ where: { source: "academic" } })).toBe(ACADEMIC.length);
  });

  it("marks a genre academic only when every book with it is academic", async () => {
    const genres = new Map((await getGenres()).map((g) => [g.genre, g]));
    expect(genres.get("mathematics")).toMatchObject({ count: 2, academic: true });
    expect(genres.get("chemistry")).toMatchObject({ count: 1, academic: true });
    expect(genres.get("fantasy")?.academic).toBe(false);
    // "non-fiction" is dataset-only in the fixture, "engineering" is academic-only
    expect(genres.get("non-fiction")?.academic).toBe(false);
    expect(genres.get("engineering")?.academic).toBe(true);
  });

  it("filters the catalogue to the academic shelf", async () => {
    expect(await countAcademicBooks()).toBe(ACADEMIC.length);
    const r = await searchBooks({ source: "academic" });
    expect(r.books.map((b) => b.title).sort()).toEqual(ACADEMIC.map((b) => b.title).sort());
    const narrowed = await searchBooks({ source: "academic", genre: "chemistry" });
    expect(narrowed.books.map((b) => b.title)).toEqual(["Organic Reactions"]);
    expect((await searchBooks({})).total).toBe(9);
  });

  it("gives every academic book a TF-IDF feature row, so it can be recommended with no interactions", async () => {
    const academic = await prisma.book.findMany({ where: { source: "academic" }, select: { id: true, feature: { select: { id: true } } } });
    expect(academic.every((b) => b.feature)).toBe(true);
  });

  it("More like this works for a book with no ratings: its closest neighbour is the related academic book", async () => {
    const algebra = await prisma.book.findFirstOrThrow({ where: { title: "Linear Algebra Done Properly" } });
    const neighbours = await getMoreLikeThis(algebra.id, null, 3);
    expect(neighbours[0].book.title).toBe("Matrix Methods for Engineers");
    expect(neighbours.every((n) => n.book.id !== algebra.id)).toBe(true);
  });

  it("a patron's shelf can include an academic book that nobody has rated (item cold-start)", async () => {
    const patron = await createPatron("math-reader@example.com");
    const strang = await prisma.book.findFirstOrThrow({ where: { title: "Matrix Methods for Engineers" } });
    await prisma.interaction.create({ data: { userId: patron.id, bookId: strang.id, type: "RATE", ratingValue: 5 } });
    const shelf = await getShelf(patron.id, [], 5, { log: false });
    expect(shelf.kind).toBe("ready");
    if (shelf.kind !== "ready") return;
    expect(shelf.path).toBe("content-only");
    expect(shelf.items[0].book.title).toBe("Linear Algebra Done Properly");
    expect(shelf.items[0].reason).toEqual({ kind: "rated", book: "Matrix Methods for Engineers" });
  });

  it("getShelf with log: false writes no recommendation log rows", async () => {
    const patron = await prisma.user.findFirstOrThrow({ where: { email: "math-reader@example.com" } });
    const before = await prisma.recommendationLog.count();
    await getShelf(patron.id, [], 5, { log: false });
    expect(await prisma.recommendationLog.count()).toBe(before);
    await getShelf(patron.id, [], 5);
    expect(await prisma.recommendationLog.count()).toBeGreaterThan(before);
  });
});
