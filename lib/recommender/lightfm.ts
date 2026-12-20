import { topN } from "./ranking";
import { tokenise } from "./text";
import { fit, transform } from "./tfidf";
import type { HistoryItem, RecommendContext, Recommender, ScoredItem } from "./types";

/**
 * LightFM (Kula, 2015) scoring with parameters learned by scripts/ml/train_lightfm.py (WARP loss). DECISIONS 2026-12-20.
 *
 * LightFM represents every patron and every book as the sum of the embeddings of its features:
 *   q_i = sum_f w_if * e_f   (book)          b_i = sum_f w_if * b_f
 *   p_u = sum_g w_ug * e_g   (patron)        b_u = sum_g w_ug * b_g
 *   score(u, i) = p_u . q_i + b_u + b_i
 * where each feature row is L1-normalised. Training happens in Python; this file only rebuilds the sums and scores,
 * so the app and the evaluation harness use the same code. Features the model has never seen are ignored, which is
 * how a book added after training is still scored from its genres, author and terms.
 */

/** One feature of a book or a patron, before normalisation. */
export interface FeatureWeight {
  feature: string;
  weight: number;
}

/** What train_lightfm.py writes. */
export interface LightFMModel {
  format: "librec-lightfm/1";
  loss: "warp";
  noComponents: number;
  epochs: number;
  learningRate: number;
  itemAlpha: number;
  userAlpha: number;
  maxSampled: number;
  seed: number;
  trainedOn: { users: number; items: number; positives: number };
  itemFeatures: string[];
  itemBiases: number[];
  itemEmbeddings: number[][];
  userFeatures: string[];
  userBiases: number[];
  userEmbeddings: number[][];
  /** Only when trained with --check-users: LightFM's own predict() scores, scores[k][j] for userIds[k], bookIds[j]. */
  predictionCheck?: { userIds: number[]; bookIds: number[]; scores: number[][] };
}

/** Training settings passed to train_lightfm.py. The number of epochs is chosen separately. */
export interface LightFMHyperparameters {
  components: number;
  learningRate: number;
  itemAlpha: number;
  userAlpha: number;
  maxSampled: number;
}

/**
 * Fixed values follow the LightFM documentation's WARP examples (learning rate 0.05, max_sampled 10, small L2);
 * `components`, the item feature set and the epoch count are tuned on validation (DECISIONS 2026-12-20).
 */
export const DEFAULT_HYPERPARAMETERS: LightFMHyperparameters = {
  components: 32,
  learningRate: 0.05,
  itemAlpha: 1e-6,
  userAlpha: 1e-6,
  maxSampled: 10,
};

/** Signature of the trainer (scripts/ml/lightfm-train.ts). Injected so this engine never spawns processes itself. */
export type LightFMTrainer = (
  set: LightFMTrainingSet,
  itemFeatures: Map<number, FeatureWeight[]>,
  hyper: LightFMHyperparameters,
  epochs: number[],
  seed: number,
) => Map<number, LightFMModel>;

/**
 * Which book features the model uses. `identity` alone is plain matrix factorisation on the item side. `metadata` adds
 * genres and author; `metadata+terms` also adds the book's top TF-IDF terms from its description.
 */
export type ItemFeatureSet = "identity" | "metadata" | "metadata+terms";
/**
 * How a patron is represented. `history`: the books they liked and those books' genres, so any patron (including
 * one created after training) is scored from their current history. `identity`: one learned vector per patron id,
 * the textbook set-up, which can only score patrons seen in training.
 */
export type UserFeatureSet = "history" | "identity";

export interface LightFMFeatureOptions {
  itemFeatures: ItemFeatureSet;
  userFeatures: UserFeatureSet;
  /** Most informative TF-IDF terms kept per book (hybrid item features only). */
  termsPerBook: number;
  /** A rated book counts as liked (a training positive and a history feature) from this rating up. */
  positiveMinRating: number;
}

export const DEFAULT_LIGHTFM_FEATURES: LightFMFeatureOptions = {
  itemFeatures: "metadata",
  userFeatures: "history",
  termsPerBook: 10,
  positiveMinRating: 4,
};

export interface FeatureBook {
  id: number;
  genres: string[];
  author: string;
  contentText: string;
}

/** Feature name prefixes. The identity feature is what makes LightFM collaborative; the rest is content. */
export const ITEM_ID = "item:";
const GENRE = "genre:";
const AUTHOR = "author:";
const TERM = "term:";
const LIKED = "liked:";
const LIKES_GENRE = "likes-genre:";
const USER_ID = "user:";

const authorKey = (a: string) => a.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Book features: the identity feature, plus (metadata) every genre and the author, plus (metadata+terms) the book's
 * top TF-IDF terms by weight. Identity, genres and author weigh 1 each and a term weighs its TF-IDF value (at most 1);
 * the row is normalised later. The TF-IDF vocabulary is fitted on the catalogue text passed in, as
 * precompute-features.ts does.
 */
export function buildItemFeatures(
  books: FeatureBook[],
  options: Pick<LightFMFeatureOptions, "itemFeatures" | "termsPerBook"> = DEFAULT_LIGHTFM_FEATURES,
): Map<number, FeatureWeight[]> {
  const out = new Map<number, FeatureWeight[]>();
  if (options.itemFeatures === "identity") {
    for (const b of books) out.set(b.id, [{ feature: `${ITEM_ID}${b.id}`, weight: 1 }]);
    return out;
  }
  const withTerms = options.itemFeatures === "metadata+terms";
  const tokens = withTerms ? books.map((b) => tokenise(b.contentText)) : [];
  const model = withTerms ? fit(tokens) : null;
  const termOf = new Array<string>(model?.vocab.size ?? 0);
  if (model) for (const [term, i] of model.vocab) termOf[i] = term;

  books.forEach((b, k) => {
    const features: FeatureWeight[] = [{ feature: `${ITEM_ID}${b.id}`, weight: 1 }];
    for (const g of new Set(b.genres)) features.push({ feature: `${GENRE}${g}`, weight: 1 });
    if (b.author.trim()) features.push({ feature: `${AUTHOR}${authorKey(b.author)}`, weight: 1 });
    out.set(b.id, features);
    if (!model) return;
    const vec = transform(tokens[k], model);
    const terms = Object.entries(vec)
      .map(([i, w]) => ({ term: termOf[Number(i)], w }))
      .sort((x, y) => y.w - x.w || x.term.localeCompare(y.term))
      .slice(0, options.termsPerBook);
    for (const t of terms) features.push({ feature: `${TERM}${t.term}`, weight: t.w });
  });
  return out;
}

/** True when a history entry counts as liked: borrowed without a rating, or rated at least `positiveMinRating`. */
export function isPositive(h: HistoryItem, positiveMinRating = DEFAULT_LIGHTFM_FEATURES.positiveMinRating): boolean {
  return h.ratingValue === null || h.ratingValue >= positiveMinRating;
}

/**
 * Patron features from history: `liked:<book>` for each liked book and `likes-genre:<g>` for their genres, the genres
 * together weighing as much as the books. If nothing is liked yet, every book in the history is used instead.
 * With no history, picked genres alone (onboarding) give a usable patron vector.
 */
export function buildHistoryUserFeatures(
  history: HistoryItem[],
  bookGenres: Map<number, string[]>,
  pickedGenres: string[] = [],
  positiveMinRating = DEFAULT_LIGHTFM_FEATURES.positiveMinRating,
): FeatureWeight[] {
  const liked = history.filter((h) => isPositive(h, positiveMinRating));
  const base = liked.length > 0 ? liked : history;
  const genreWeight = new Map<string, number>();
  const features: FeatureWeight[] = [];
  for (const h of base) {
    features.push({ feature: `${LIKED}${h.bookId}`, weight: 1 });
    const genres = [...new Set(bookGenres.get(h.bookId) ?? [])];
    for (const g of genres) genreWeight.set(g, (genreWeight.get(g) ?? 0) + 1 / genres.length);
  }
  for (const g of pickedGenres) genreWeight.set(g, (genreWeight.get(g) ?? 0) + 1);
  for (const [g, w] of [...genreWeight].sort((x, y) => x[0].localeCompare(y[0]))) {
    features.push({ feature: `${LIKES_GENRE}${g}`, weight: w });
  }
  return features;
}

export function identityUserFeatures(userId: number): FeatureWeight[] {
  return [{ feature: `${USER_ID}${userId}`, weight: 1 }];
}

/** What the trainer needs: the positive pairs and every patron's features. */
export interface LightFMTrainingSet {
  positives: { userId: number; bookId: number }[];
  userFeatures: Map<number, FeatureWeight[]>;
}

/**
 * Training data from each patron's (training) history: a positive for every liked book, and the patron's features
 * built exactly as they will be at scoring time.
 */
export function buildTrainingSet(
  histories: Map<number, HistoryItem[]>,
  bookGenres: Map<number, string[]>,
  options: Pick<LightFMFeatureOptions, "userFeatures" | "positiveMinRating"> = DEFAULT_LIGHTFM_FEATURES,
): LightFMTrainingSet {
  const positives: { userId: number; bookId: number }[] = [];
  const userFeatures = new Map<number, FeatureWeight[]>();
  for (const [userId, history] of [...histories].sort((a, b) => a[0] - b[0])) {
    const features =
      options.userFeatures === "identity"
        ? identityUserFeatures(userId)
        : buildHistoryUserFeatures(history, bookGenres, [], options.positiveMinRating);
    if (features.length === 0) continue;
    userFeatures.set(userId, features);
    for (const h of history) if (isPositive(h, options.positiveMinRating)) positives.push({ userId, bookId: h.bookId });
  }
  return { positives, userFeatures };
}

interface Composed {
  vector: Float64Array;
  bias: number;
}

/** sum_f w_f * (e_f, b_f) over the L1-normalised known features; null when no feature is known to the model. */
function compose(
  features: FeatureWeight[],
  index: Map<string, number>,
  embeddings: number[][],
  biases: number[],
  dim: number,
): Composed | null {
  let total = 0;
  for (const f of features) total += f.weight; // normalise over ALL features, as training did
  const vector = new Float64Array(dim);
  let bias = 0;
  let known = 0;
  if (total <= 0) return null;
  for (const f of features) {
    const k = index.get(f.feature);
    if (k === undefined) continue;
    known++;
    const w = f.weight / total;
    const e = embeddings[k];
    for (let d = 0; d < dim; d++) vector[d] += w * e[d];
    bias += w * biases[k];
  }
  return known === 0 ? null : { vector, bias };
}

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let d = 0; d < a.length; d++) s += a[d] * b[d];
  return s;
}

export interface LightFMRecommenderOptions {
  userFeatures: UserFeatureSet;
  positiveMinRating: number;
}

interface IndexedBook {
  id: number;
  vector: Float64Array;
  bias: number;
}

/** The patron feature that contributed most to a recommendation's score (history user features only). */
export type LightFMExplanation = { kind: "book"; bookId: number } | { kind: "genre"; genre: string };

/**
 * LightFM scorer. Ranks every catalogue book the patron has not interacted with by p_u . q_i + b_i (the patron bias b_u
 * is the same for every candidate, so it does not change the ranking and is left out).
 *
 * LightFM is one model, so its items carry no CONTENT / COLLABORATIVE attribution (`source` is left unset); the app
 * logs them as HYBRID. The "why" comes from `explain`.
 */
export class LightFMRecommender implements Recommender {
  readonly name = "lightfm";
  private readonly books: IndexedBook[] = [];
  private readonly bookById = new Map<number, IndexedBook>();
  private readonly userIndex: Map<string, number>;
  private readonly dim: number;
  private readonly options: LightFMRecommenderOptions;

  constructor(
    private readonly model: LightFMModel,
    itemFeatures: Map<number, FeatureWeight[]>,
    private readonly bookGenres: Map<number, string[]>,
    options: Partial<LightFMRecommenderOptions> = {},
  ) {
    this.options = {
      userFeatures: options.userFeatures ?? DEFAULT_LIGHTFM_FEATURES.userFeatures,
      positiveMinRating: options.positiveMinRating ?? DEFAULT_LIGHTFM_FEATURES.positiveMinRating,
    };
    this.dim = model.noComponents;
    const itemIndex = new Map(model.itemFeatures.map((f, i) => [f, i]));
    this.userIndex = new Map(model.userFeatures.map((f, i) => [f, i]));
    for (const [id, features] of [...itemFeatures].sort((a, b) => a[0] - b[0])) {
      const all = compose(features, itemIndex, model.itemEmbeddings, model.itemBiases, this.dim);
      if (!all) continue; // nothing about this book is known to the model
      const book: IndexedBook = { id, vector: all.vector, bias: all.bias };
      this.books.push(book);
      this.bookById.set(id, book);
    }
  }

  get bookCount(): number {
    return this.books.length;
  }

  /** The patron vector, or null when none of their features is known to the model. */
  userVector(history: HistoryItem[], context: RecommendContext & { pickedGenres?: string[] } = {}): Float64Array | null {
    const features =
      this.options.userFeatures === "identity"
        ? context.userId === undefined
          ? []
          : identityUserFeatures(context.userId)
        : buildHistoryUserFeatures(history, this.bookGenres, context.pickedGenres ?? [], this.options.positiveMinRating);
    return compose(features, this.userIndex, this.model.userEmbeddings, this.model.userBiases, this.dim)?.vector ?? null;
  }

  /** Scores for every candidate the patron has not interacted with; empty when the patron cannot be represented. */
  score(history: HistoryItem[], context: RecommendContext & { pickedGenres?: string[] } = {}): Map<number, number> {
    const out = new Map<number, number>();
    const u = this.userVector(history, context);
    if (!u) return out;
    const own = new Set(history.map((h) => h.bookId));
    for (const b of this.books) if (!own.has(b.id)) out.set(b.id, dot(u, b.vector) + b.bias);
    return out;
  }

  recommend(history: HistoryItem[], n: number, context: RecommendContext & { pickedGenres?: string[] } = {}): ScoredItem[] {
    return topN(this.score(history, context), n);
  }

  /**
   * Why a book was recommended: the patron feature with the largest share of p_u . q_i, i.e. the liked book or genre g
   * maximising w_g * (e_g . q_i). Exact, because p_u is a weighted sum of feature embeddings. Null for identity users
   * or when the book or patron is unknown.
   */
  explain(history: HistoryItem[], bookId: number, pickedGenres: string[] = []): LightFMExplanation | null {
    const book = this.bookById.get(bookId);
    if (!book || this.options.userFeatures !== "history") return null;
    const features = buildHistoryUserFeatures(history, this.bookGenres, pickedGenres, this.options.positiveMinRating);
    let total = 0;
    for (const f of features) total += f.weight;
    let best: { feature: string; value: number } | null = null;
    for (const f of features) {
      const k = this.userIndex.get(f.feature);
      if (k === undefined) continue;
      const e = this.model.userEmbeddings[k];
      let v = 0;
      for (let d = 0; d < this.dim; d++) v += e[d] * book.vector[d];
      v *= f.weight / total;
      if (!best || v > best.value) best = { feature: f.feature, value: v };
    }
    if (!best) return null;
    if (best.feature.startsWith(LIKED)) return { kind: "book", bookId: Number(best.feature.slice(LIKED.length)) };
    return { kind: "genre", genre: best.feature.slice(LIKES_GENRE.length) };
  }
}
