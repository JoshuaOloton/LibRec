import { buildHistory } from "@/lib/recommender/history";
import type { LightFMRecommender } from "@/lib/recommender/lightfm";
import { topN } from "@/lib/recommender/ranking";
import type { HistoryItem } from "@/lib/recommender/types";
import { ALSO_RATED_MIN, reasonText, type Reason } from "@/lib/reason";
import { genreLabel } from "@/lib/utils";
import { prisma } from "@/server/db";
import { getSnapshot, type BookMeta, type Snapshot } from "@/server/services/recommender-cache";

export const SHELF_SIZE = 10;
export const MORE_LIKE_THIS_SIZE = 6;

/** HYBRID = produced by the LightFM model, which is one model and has no content / collaborative split. */
export type ServedSource = "CONTENT" | "COLLABORATIVE" | "HYBRID";

export interface ServedItem {
  book: BookMeta;
  reason: Reason;
  /**
   * Weighted path only: the CF prediction (>= ALSO_RATED_MIN) for a content-attributed item, shown as the slip's
   * second line. Display only: ranking, score, source and the rest of the reason are unaffected.
   */
  alsoRated?: number;
  source: ServedSource;
  score: number;
  /** Position in the served list, from 1. */
  rank: number;
}

/** `lightfm`: the served model. `content-only` / `weighted`: the TF-IDF + Pearson hybrid, used only without a model. */
export type ShelfPath = "genres" | "lightfm" | "content-only" | "weighted";

export type Shelf =
  /** Nothing to recommend from yet: the patron has no history and has picked no genres. */
  | { kind: "onboarding" }
  | {
      kind: "ready";
      path: ShelfPath;
      items: ServedItem[];
      /** Distinct books in the patron's history (0 on the genre path). */
      basedOn: number;
      /** Picked genres, on the genre path only. */
      genres: string[];
    };

/** The patron's history, one entry per distinct book (a rating wins over a borrow of the same book). */
export async function loadHistory(userId: number): Promise<HistoryItem[]> {
  const rows = await prisma.interaction.findMany({
    where: { userId },
    select: { bookId: true, type: true, ratingValue: true },
  });
  return buildHistory(rows);
}

/**
 * FR9 / TC11: one row per served item, written before the caller gets the list back.
 * `source` is the component that produced the item (the attribution rule), not the engine as a whole.
 */
async function logServed(userId: number, items: ServedItem[]) {
  if (items.length === 0) return;
  await prisma.recommendationLog.createMany({
    data: items.map((i) => ({
      userId,
      bookId: i.book.id,
      sourceComponent: i.source,
      score: i.score,
      rank: i.rank,
      reason: reasonText(i.reason, i.alsoRated),
    })),
  });
}

function interestReason(book: BookMeta, genres: string[] = []): Reason {
  const genre = genres.find((g) => book.genres.includes(g)) ?? book.genres[0] ?? "books like these";
  return { kind: "interest", genre: genreLabel(genre).toLowerCase() };
}

/** "Because you rated X" / "Similar to X you borrowed", where X is the patron's own book closest to the candidate. */
function contentReason(s: Snapshot, history: HistoryItem[], candidate: BookMeta): Reason {
  const closest = s.content.mostSimilarOwn(candidate.id, history.map((h) => h.bookId));
  const own = closest && s.books.get(closest.bookId);
  if (!closest || !own) return interestReason(candidate);
  const rated = history.find((h) => h.bookId === closest.bookId)?.ratingValue != null;
  return { kind: rated ? "rated" : "borrowed", book: own.title };
}

/**
 * Your shelf (FR6-FR9). With a trained LightFM model (DECISIONS 2026-12-20) it serves every patron: their vector is
 * built from their current history, or from their picked genres when they have none. Without a model (or for a
 * patron the model cannot represent) the TF-IDF + Pearson hybrid serves as before: its switching rule uses content
 * only below 3 distinct books and never calls CF. `pickedGenres` is only used while the patron has no history.
 */
export async function getShelf(
  userId: number,
  pickedGenres: string[] = [],
  n: number = SHELF_SIZE,
  /** `log: false` is for analysis scripts (docs/ACADEMIC_SHELF.md): the shelf is computed but no log rows are written. */
  { log = true }: { log?: boolean } = {},
): Promise<Shelf> {
  const s = await getSnapshot();
  const history = await loadHistory(userId); // read once, before either component runs

  if (history.length === 0) {
    const genres = pickedGenres.filter((g) => s.genreBooks.has(g));
    if (genres.length === 0) return { kind: "onboarding" };
    const fromModel = s.lightfm ? serveGenresLightFM(s, genres, n) : [];
    const items = fromModel.length > 0 ? fromModel : serveGenres(s, genres, n);
    if (log) await logServed(userId, items);
    return { kind: "ready", path: "genres", items, basedOn: 0, genres };
  }

  if (s.lightfm) {
    const items = serveLightFM(s, s.lightfm, history, n, userId);
    if (items.length > 0) {
      if (log) await logServed(userId, items);
      return { kind: "ready", path: "lightfm", items, basedOn: history.length, genres: [] };
    }
  }

  const path = s.engine.path(history);
  const recs = s.engine.recommend(history, n, { userId });
  const collabIds = recs.filter((r) => r.source === "COLLABORATIVE").map((r) => r.bookId);
  const neighbourRatings = collabIds.length ? s.collab.neighbourRatings(history, collabIds, { userId }) : new Map();
  // Raw CF predictions, for the second slip line only (the engine already used them for the ranking).
  const predictions = path === "weighted" ? s.collab.score(history, { userId }) : new Map<number, number>();

  const items: ServedItem[] = [];
  for (const r of recs) {
    const book = s.books.get(r.bookId);
    if (!book) continue;
    const source: ServedSource = r.source ?? "CONTENT";
    const given = neighbourRatings.get(r.bookId);
    const reason: Reason =
      source === "COLLABORATIVE" && given
        ? { kind: "similar-readers", stars: Math.min(5, Math.max(1, Math.round(given.mean))) }
        : contentReason(s, history, book);
    // A collaborative-attributed item already says what similar readers rated it, so only content items get the line.
    const prediction = source === "CONTENT" ? predictions.get(r.bookId) : undefined;
    const alsoRated = prediction !== undefined && prediction >= ALSO_RATED_MIN ? prediction : undefined;
    items.push({ book, reason, alsoRated, source, score: r.score, rank: items.length + 1 });
  }
  if (log) await logServed(userId, items);
  return { kind: "ready", path, items, basedOn: history.length, genres: [] };
}

/**
 * LightFM picks with the model's own reason: the liked book or genre that contributed most to the score
 * ("Because you rated X" / "Similar to X, which you borrowed" / "Matches your interest in g").
 */
function serveLightFM(s: Snapshot, model: LightFMRecommender, history: HistoryItem[], n: number, userId: number): ServedItem[] {
  const items: ServedItem[] = [];
  for (const r of model.recommend(history, n, { userId })) {
    const book = s.books.get(r.bookId);
    if (!book) continue;
    items.push({ book, reason: lightfmReason(s, model, history, book), source: "HYBRID", score: r.score, rank: items.length + 1 });
  }
  return items;
}

function lightfmReason(s: Snapshot, model: LightFMRecommender, history: HistoryItem[], book: BookMeta): Reason {
  const why = model.explain(history, book.id);
  if (why?.kind === "book") {
    const own = s.books.get(why.bookId);
    if (own) {
      const rated = history.find((h) => h.bookId === why.bookId)?.ratingValue != null;
      return { kind: rated ? "rated" : "borrowed", book: own.title };
    }
  }
  if (why?.kind === "genre") return { kind: "interest", genre: genreLabel(why.genre).toLowerCase() };
  return contentReason(s, history, book);
}

/** A brand-new patron's picks from LightFM, using their picked genres as features, limited to those genres. */
function serveGenresLightFM(s: Snapshot, genres: string[], n: number): ServedItem[] {
  const inGenres = new Set(genres.flatMap((g) => s.genreBooks.get(g) ?? []));
  const scores = s.lightfm!.score([], { pickedGenres: genres });
  for (const id of [...scores.keys()]) if (!inGenres.has(id)) scores.delete(id);
  const items: ServedItem[] = [];
  for (const r of topN(scores, n)) {
    const book = s.books.get(r.bookId);
    if (book) items.push({ book, reason: interestReason(book, genres), source: "HYBRID", score: r.score, rank: items.length + 1 });
  }
  return items;
}

/** Content-based picks from the centroid of the picked genres' books, limited to books that have a picked genre. */
function serveGenres(s: Snapshot, genres: string[], n: number): ServedItem[] {
  const groups = genres.map((g) => s.genreBooks.get(g) ?? []);
  const centroid = s.content.groupCentroid(groups);
  if (!centroid) return [];
  const inGenres = new Set(groups.flat());
  const scores = s.content.scoreProfile(centroid);
  for (const id of [...scores.keys()]) if (!inGenres.has(id)) scores.delete(id);

  const items: ServedItem[] = [];
  for (const r of topN(scores, n)) {
    const book = s.books.get(r.bookId);
    if (book) items.push({ book, reason: interestReason(book, genres), source: "CONTENT", score: r.score, rank: items.length + 1 });
  }
  return items;
}

/**
 * "More like this" on the book page: the books closest to this one by TF-IDF cosine. Signed-in patrons do not see
 * books they already have, and their list is logged (a logged-out visitor's cannot be: the log is keyed by patron).
 */
export async function getMoreLikeThis(bookId: number, userId: number | null, n: number = MORE_LIKE_THIS_SIZE): Promise<ServedItem[]> {
  const s = await getSnapshot();
  const here = s.books.get(bookId);
  if (!here) return [];
  const own = userId ? new Set((await loadHistory(userId)).map((h) => h.bookId)) : new Set<number>();

  const items: ServedItem[] = [];
  for (const r of s.content.similarTo(bookId, n + own.size)) {
    const book = s.books.get(r.bookId);
    if (!book || own.has(r.bookId)) continue;
    items.push({ book, reason: { kind: "similar-to", book: here.title }, source: "CONTENT", score: r.score, rank: items.length + 1 });
    if (items.length === n) break;
  }
  if (userId) await logServed(userId, items);
  return items;
}

/**
 * Onboarding choices: the most common genres, the academic subjects, and the books with the most raters.
 * A subject on the academic shelf is listed once, in `academic` (so "programming" moves there), and the general
 * genres are the most common of the rest. Picking an academic subject still draws on every book that has it.
 */
export async function getOnboardingChoices(genreCount = 24, bookCount = 8) {
  const s = await getSnapshot();
  const bySize = (a: { slug: string; count: number }, b: { slug: string; count: number }) =>
    b.count - a.count || a.slug.localeCompare(b.slug);
  const genres = [...s.genreBooks]
    .filter(([slug]) => !s.academicSubjects.has(slug))
    .map(([slug, ids]) => ({ slug, count: ids.length }))
    .sort(bySize)
    .slice(0, genreCount);
  const academic = [...s.academicSubjects].map(([slug, count]) => ({ slug, count })).sort(bySize);
  const popular = topN(s.collab.raterCounts(), bookCount)
    .map((r) => s.books.get(r.bookId))
    .filter((b): b is BookMeta => !!b);
  return { genres, academic, popular };
}

/** Keep only picks that are real catalogue genres. */
export async function validGenres(picks: string[]): Promise<string[]> {
  const s = await getSnapshot();
  return [...new Set(picks)].filter((g) => s.genreBooks.has(g));
}
