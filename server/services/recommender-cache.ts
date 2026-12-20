import { CollaborativeRecommender } from "@/lib/recommender/collaborative";
import { ContentRecommender } from "@/lib/recommender/content";
import { HybridEngine } from "@/lib/recommender/hybrid";
import { buildItemFeatures, LightFMRecommender } from "@/lib/recommender/lightfm";
import type { SparseVector } from "@/lib/recommender/tfidf";
import { prisma } from "@/server/db";
import { loadLightFMModel } from "@/server/services/lightfm-model";

export interface BookMeta {
  id: number;
  title: string;
  author: string;
  genres: string[];
  coverUrl: string | null;
}

/** Everything the live recommender needs, fitted once and kept in memory (DECISIONS 2026-10-13). */
export interface Snapshot {
  content: ContentRecommender;
  collab: CollaborativeRecommender;
  /** The TF-IDF + Pearson hybrid: now a baseline, served only until a LightFM model has been trained. */
  engine: HybridEngine;
  /** The served model (DECISIONS 2026-12-20); null when trained_models is empty. */
  lightfm: LightFMRecommender | null;
  lightfmInfo: { id: number; trainedAt: Date } | null;
  books: Map<number, BookMeta>;
  /** genre slug -> ids of the books that have it. */
  genreBooks: Map<string, number[]>;
  /** Subject slugs of the academic shelf (books with source "academic") -> how many academic books have each. */
  academicSubjects: Map<string, number>;
}

const globalForCache = globalThis as unknown as { librecSnapshot?: Promise<Snapshot> | null };

async function build(): Promise<Snapshot> {
  const [features, ratings, bookRows, stored] = await Promise.all([
    prisma.bookFeature.findMany({ select: { bookId: true, tfidfVector: true } }),
    prisma.interaction.findMany({
      where: { type: "RATE", ratingValue: { not: null } },
      select: { userId: true, bookId: true, ratingValue: true },
    }),
    prisma.book.findMany({
      select: { id: true, title: true, author: true, genres: true, coverUrl: true, source: true, contentText: true },
      orderBy: { id: "asc" },
    }),
    loadLightFMModel(prisma),
  ]);

  const vectors = new Map<number, SparseVector>(features.map((f) => [f.bookId, f.tfidfVector as SparseVector]));
  const content = new ContentRecommender(vectors);
  const collab = new CollaborativeRecommender(
    ratings.map((r) => ({ userId: r.userId, bookId: r.bookId, ratingValue: r.ratingValue! })),
  );
  const engine = new HybridEngine(content, collab);

  const books = new Map<number, BookMeta>(
    bookRows.map((b) => [b.id, { id: b.id, title: b.title, author: b.author, genres: b.genres, coverUrl: b.coverUrl }]),
  );
  const genreBooks = new Map<string, number[]>();
  const academicSubjects = new Map<string, number>();
  for (const b of bookRows) {
    for (const g of b.genres) {
      const list = genreBooks.get(g);
      if (list) list.push(b.id);
      else genreBooks.set(g, [b.id]);
      if (b.source === "academic") academicSubjects.set(g, (academicSubjects.get(g) ?? 0) + 1);
    }
  }
  // LightFM: book vectors are rebuilt from the current catalogue with the stored model's feature settings, so books
  // added since training are scored from their genres, author and terms.
  let lightfm: LightFMRecommender | null = null;
  if (stored) {
    const bookGenres = new Map(bookRows.map((b) => [b.id, b.genres]));
    const itemFeatures = buildItemFeatures(bookRows, {
      itemFeatures: stored.setting.itemFeatures,
      termsPerBook: stored.setting.termsPerBook,
    });
    lightfm = new LightFMRecommender(stored.params, itemFeatures, bookGenres, {
      userFeatures: stored.setting.userFeatures,
      positiveMinRating: stored.setting.positiveMinRating,
    });
  }
  const lightfmInfo = stored ? { id: stored.id, trainedAt: stored.trainedAt } : null;

  return { content, collab, engine, lightfm, lightfmInfo, books, genreBooks, academicSubjects };
}

/** The fitted models. Built on first use; concurrent callers share one build. A failed build is not cached. */
export function getSnapshot(): Promise<Snapshot> {
  if (!globalForCache.librecSnapshot) {
    const pending = build();
    globalForCache.librecSnapshot = pending;
    pending.catch(() => {
      if (globalForCache.librecSnapshot === pending) globalForCache.librecSnapshot = null;
    });
  }
  return globalForCache.librecSnapshot;
}

/**
 * Drop the cache after the catalogue changes (admin add / edit / delete refits every TF-IDF vector), so the next
 * request rebuilds from the new BookFeature rows.
 */
export function invalidateRecommenderCache(): void {
  globalForCache.librecSnapshot = null;
}

/**
 * Keep the collaborative index current when a patron rates a book, without refitting anything. If the cache is
 * still building, the update is applied once it finishes (it is idempotent, so a rating the build already saw is fine).
 * Borrows need no update: a patron's own history is read from the database per request, and borrows never enter CF.
 */
export function noteRating(userId: number, bookId: number, value: number): void {
  const pending = globalForCache.librecSnapshot;
  if (!pending) return; // not built yet: the first build reads the rating from the database
  void pending.then((s) => s.collab.upsertRating(userId, bookId, value)).catch(() => {});
}
