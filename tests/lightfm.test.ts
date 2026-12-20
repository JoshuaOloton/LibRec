import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildHistoryUserFeatures,
  buildItemFeatures,
  buildTrainingSet,
  DEFAULT_HYPERPARAMETERS,
  LightFMRecommender,
  type FeatureWeight,
  type LightFMModel,
} from "@/lib/recommender/lightfm";
import type { HistoryItem } from "@/lib/recommender/types";
import { PYTHON, trainLightFM } from "@/scripts/ml/lightfm-train";

/** A hand-made 2-component model: item features item:1..3 and genre:a / genre:b; user features liked:* and likes-genre:*. */
function tinyModel(): LightFMModel {
  return {
    format: "librec-lightfm/1",
    loss: "warp",
    noComponents: 2,
    epochs: 1,
    learningRate: 0.05,
    itemAlpha: 0,
    userAlpha: 0,
    maxSampled: 10,
    seed: 1,
    trainedOn: { users: 0, items: 0, positives: 0 },
    itemFeatures: ["genre:a", "genre:b", "item:1", "item:2", "item:3"],
    itemBiases: [0.1, -0.1, 0, 0.5, 0],
    itemEmbeddings: [
      [1, 0],
      [0, 1],
      [1, 1],
      [2, 0],
      [0, 2],
    ],
    userFeatures: ["liked:1", "liked:2", "likes-genre:a", "likes-genre:b"],
    userBiases: [0, 0, 0, 0],
    userEmbeddings: [
      [1, 0],
      [2, 0],
      [1, 0],
      [0, 1],
    ],
  };
}

const genres = new Map<number, string[]>([
  [1, ["a"]],
  [2, ["a"]],
  [3, ["b"]],
  [4, ["b"]],
]);
const itemFeatures = new Map<number, FeatureWeight[]>([
  [1, [{ feature: "item:1", weight: 1 }, { feature: "genre:a", weight: 1 }]],
  [2, [{ feature: "item:2", weight: 1 }, { feature: "genre:a", weight: 1 }]],
  [3, [{ feature: "item:3", weight: 1 }, { feature: "genre:b", weight: 1 }]],
  // Added after training: no identity feature in the model, scored from its genre alone.
  [4, [{ feature: "item:4", weight: 1 }, { feature: "genre:b", weight: 1 }]],
]);

describe("LightFM features", () => {
  it("weights liked books 1 each and their genres as much as the books together", () => {
    const f = buildHistoryUserFeatures(
      [
        { bookId: 1, ratingValue: 5 },
        { bookId: 3, ratingValue: null },
        { bookId: 2, ratingValue: 2 }, // not liked: left out
      ],
      genres,
    );
    expect(f).toEqual([
      { feature: "liked:1", weight: 1 },
      { feature: "liked:3", weight: 1 },
      { feature: "likes-genre:a", weight: 1 },
      { feature: "likes-genre:b", weight: 1 },
    ]);
  });

  it("falls back to the whole history when nothing is liked, and uses picked genres with no history", () => {
    expect(buildHistoryUserFeatures([{ bookId: 2, ratingValue: 2 }], genres).map((f) => f.feature)).toEqual([
      "liked:2",
      "likes-genre:a",
    ]);
    expect(buildHistoryUserFeatures([], genres, ["b"])).toEqual([{ feature: "likes-genre:b", weight: 1 }]);
  });

  it("builds book features: identity, genres, author, and top terms only for metadata+terms", () => {
    const books = [
      { id: 7, genres: ["fantasy"], author: "Ann  Writer", contentText: "dragons dragons castle" },
      { id: 8, genres: ["fantasy"], author: "Ann Writer", contentText: "dragons castle sea" },
    ];
    const meta = buildItemFeatures(books, { itemFeatures: "metadata", termsPerBook: 2 });
    expect(meta.get(7)!.map((f) => f.feature)).toEqual(["item:7", "genre:fantasy", "author:ann writer"]);
    const terms = buildItemFeatures(books, { itemFeatures: "metadata+terms", termsPerBook: 2 });
    expect(terms.get(7)!.length).toBe(5);
    expect(terms.get(7)!.slice(3).every((f) => f.feature.startsWith("term:") && f.weight > 0 && f.weight <= 1)).toBe(true);
    expect(buildItemFeatures(books, { itemFeatures: "identity", termsPerBook: 2 }).get(8)).toEqual([{ feature: "item:8", weight: 1 }]);
  });

  it("makes a positive of every liked training book", () => {
    const histories = new Map<number, HistoryItem[]>([
      [10, [{ bookId: 1, ratingValue: 4 }, { bookId: 2, ratingValue: 3 }]],
      [11, [{ bookId: 3, ratingValue: null }]],
    ]);
    const set = buildTrainingSet(histories, genres);
    expect(set.positives).toEqual([
      { userId: 10, bookId: 1 },
      { userId: 11, bookId: 3 },
    ]);
    expect([...set.userFeatures.keys()]).toEqual([10, 11]);
  });
});

describe("LightFMRecommender scoring (hand-computed)", () => {
  const r = new LightFMRecommender(tinyModel(), itemFeatures, genres);

  it("scores p_u . q_i + b_i with L1-normalised feature rows, skipping the patron's own books", () => {
    // Patron liked book 1 (genre a): features liked:1 (1) + likes-genre:a (1) -> p = 0.5*(1,0) + 0.5*(1,0) = (1, 0).
    const scores = r.score([{ bookId: 1, ratingValue: 5 }]);
    // q_2 = 0.5*(2,0) + 0.5*(1,0) = (1.5, 0), b_2 = 0.5*0.5 + 0.5*0.1 = 0.3 -> 1.5 + 0.3
    expect(scores.get(2)).toBeCloseTo(1.8, 12);
    // q_3 = 0.5*(0,2) + 0.5*(0,1) = (0, 1.5), b_3 = 0.5*0 + 0.5*(-0.1) = -0.05
    expect(scores.get(3)).toBeCloseTo(-0.05, 12);
    // Book 4 has no identity embedding: q_4 = 0.5*(0,1) (normalised over both features), b_4 = -0.05
    expect(scores.get(4)).toBeCloseTo(-0.05, 12);
    expect(scores.has(1)).toBe(false);
    expect(r.recommend([{ bookId: 1, ratingValue: 5 }], 1)[0].bookId).toBe(2);
  });

  it("serves a brand-new patron from picked genres alone", () => {
    const recs = r.recommend([], 2, { pickedGenres: ["b"] });
    // p = (0, 1). Book 3: 1.5 - 0.05; book 1: q = (1, 0.5), 0.5 + 0.05; book 4: 0.5 - 0.05; book 2: 0 + 0.3.
    expect(recs.map((x) => x.bookId)).toEqual([3, 1]);
  });

  it("returns nothing when no patron feature is known to the model", () => {
    expect(r.recommend([], 5)).toEqual([]);
  });

  it("explains a pick by the patron feature with the largest share of its score", () => {
    // Liked 1 (genre a) and 3 (genre b). For book 4 (q = (0, 0.5)) only liked:3 and likes-genre:b point its way;
    // liked:3 is unknown to the model, so the genre wins.
    const history = [
      { bookId: 1, ratingValue: 5 },
      { bookId: 3, ratingValue: 5 },
    ];
    expect(r.explain(history, 4)).toEqual({ kind: "genre", genre: "b" });
    // Liked 2 and 3; for book 1 (q = (1, 0.5)): liked:2 gives 0.25 * 2 = 0.5, likes-genre:a 0.25, likes-genre:b 0.125.
    expect(r.explain([{ bookId: 2, ratingValue: 5 }, { bookId: 3, ratingValue: 5 }], 1)).toEqual({ kind: "book", bookId: 2 });
  });
});

describe.skipIf(!existsSync(PYTHON))("LightFM parity with the Python library", () => {
  it("scores exactly as LightFM's predict(), up to the constant patron bias", () => {
    const books = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      genres: [i % 2 === 0 ? "even" : "odd", i < 6 ? "low" : "high"],
      author: `Author ${i % 4}`,
      contentText: `book ${i % 3} story`,
    }));
    const bookGenres = new Map(books.map((b) => [b.id, b.genres]));
    const histories = new Map<number, HistoryItem[]>();
    for (let u = 1; u <= 20; u++) {
      const h: HistoryItem[] = [];
      for (let k = 0; k < 4; k++) h.push({ bookId: ((u * 5 + k * 3) % 12) + 1, ratingValue: k === 3 ? 2 : 5 });
      histories.set(u, [...new Map(h.map((x) => [x.bookId, x])).values()].sort((a, b) => a.bookId - b.bookId));
    }
    const items = buildItemFeatures(books, { itemFeatures: "metadata", termsPerBook: 0 });
    const set = buildTrainingSet(histories, bookGenres);
    const model = trainLightFM(set, items, { ...DEFAULT_HYPERPARAMETERS, components: 8 }, [5], 7, 3).get(5)!;
    const check = model.predictionCheck!;
    const r = new LightFMRecommender(model, items, bookGenres);

    for (const [k, userId] of check.userIds.entries()) {
      const history = histories.get(userId)!;
      const ts = r.score(history); // excludes own books and the patron bias
      const diffs: number[] = [];
      check.bookIds.forEach((bookId, j) => {
        if (ts.has(bookId)) diffs.push(check.scores[k][j] - ts.get(bookId)!);
      });
      expect(diffs.length).toBeGreaterThan(5);
      // The difference is the patron bias b_u, the same for every book (float32 vs float64 rounding aside).
      expect(Math.max(...diffs) - Math.min(...diffs)).toBeLessThan(1e-4);
    }
  });
});
