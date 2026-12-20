import { CollaborativeRecommender, DEFAULT_COLLABORATIVE_OPTIONS } from "../recommender/collaborative";
import { buildItemVectors, ContentRecommender, DEFAULT_CONTENT_OPTIONS } from "../recommender/content";
import { buildHistory } from "../recommender/history";
import { HybridEngine, INITIAL_HYBRID_OPTIONS, type Scorer } from "../recommender/hybrid";
import {
  buildItemFeatures,
  buildTrainingSet,
  DEFAULT_LIGHTFM_FEATURES,
  LightFMRecommender,
  type FeatureBook,
  type FeatureWeight,
  type ItemFeatureSet,
  type LightFMHyperparameters,
  type LightFMTrainer,
} from "../recommender/lightfm";
import type { HistoryItem } from "../recommender/types";
import { PopularRecommender } from "../recommender/popular";
import type { EvalConfig } from "./runner";
import type { EvalInteraction } from "./split";

/** Cache the last patron's scores: hybrid configurations on one partition share per-patron scoring work. */
function lastPatron(scorer: Scorer): Scorer {
  let key: number | undefined;
  let value: Map<number, number> | undefined;
  return {
    score(history, context) {
      if (context?.userId === undefined) return scorer.score(history, context);
      if (key !== context.userId || !value) {
        value = scorer.score(history, context);
        key = context.userId;
      }
      return value;
    },
  };
}

/**
 * The configurations the harness compares, built from the same engine code as the app. TF-IDF is fitted once over the
 * catalogue text (no interaction information; DECISIONS 2026-10-13). Shared by scripts/evaluate.ts and
 * scripts/significance.ts so both always evaluate exactly the same thing.
 */
export function createEvalConfigs(
  books: { id: number; contentText: string; genres?: string[]; author?: string }[],
  /** Needed only by the LightFM configurations (scripts/ml/lightfm-train.ts); the others never call it. */
  lightfmTrainer?: LightFMTrainer,
) {
  const { model, vectors } = buildItemVectors(books);
  const content = new ContentRecommender(vectors, DEFAULT_CONTENT_OPTIONS);

  // Per training partition: one CF model (fitted on training explicit ratings only; borrows never enter CF,
  // DECISIONS 2026-10-13) and per-patron score caches shared by every hybrid configuration on that partition.
  const sharedByTrain = new WeakMap<EvalInteraction[], { cf: CollaborativeRecommender; content: Scorer; collab: Scorer }>();
  const shared = (train: EvalInteraction[]) => {
    let s = sharedByTrain.get(train);
    if (!s) {
      const cf = new CollaborativeRecommender(
        train
          .filter((r) => r.type === "RATE" && r.ratingValue !== null)
          .map((r) => ({ userId: r.userId, bookId: r.bookId, ratingValue: r.ratingValue! })),
        DEFAULT_COLLABORATIVE_OPTIONS,
      );
      sharedByTrain.set(train, (s = { cf, content: lastPatron(content), collab: lastPatron(cf) }));
    }
    return s;
  };

  const hybridConfig = (name: string, label: string, contentWeight: number): EvalConfig => ({
    name,
    label,
    baseline: false,
    build: (train) => {
      const s = shared(train);
      const collabWeight = Math.round((1 - contentWeight) * 1000) / 1000; // collabWeight = 1 - contentWeight, no float noise
      return new HybridEngine(s.content, s.collab, { contentWeight, collabWeight });
    },
  });

  const available: Record<string, EvalConfig> = {
    content: { name: "content", label: "Content-based (TF-IDF + cosine)", baseline: false, build: () => content },
    collab: {
      name: "collab",
      label: "Collaborative (user-user Pearson)",
      baseline: false,
      build: (train) => shared(train).cf,
    },
    hybrid: hybridConfig(
      "hybrid",
      `Hybrid, initial weights (${INITIAL_HYBRID_OPTIONS.contentWeight} content / ${INITIAL_HYBRID_OPTIONS.collabWeight} collab)`,
      INITIAL_HYBRID_OPTIONS.contentWeight,
    ),
    popular: {
      name: "popular",
      label: "Most popular (sanity check, NOT part of the hypothesis)",
      baseline: true,
      build: (train) => {
        const readers = new Map<number, Set<number>>();
        for (const row of train) {
          let set = readers.get(row.bookId);
          if (!set) readers.set(row.bookId, (set = new Set()));
          set.add(row.userId);
        }
        return new PopularRecommender(new Map([...readers].map(([id, users]) => [id, users.size])));
      },
    },
  };

  // LightFM: book features are fitted on the catalogue only (like TF-IDF), patron features and positives on the
  // training partition only. One feature map per item feature set, shared across seeds.
  const bookGenres = new Map(books.map((b) => [b.id, b.genres ?? []]));
  const featureBooks: FeatureBook[] = books.map((b) => ({
    id: b.id,
    genres: b.genres ?? [],
    author: b.author ?? "",
    contentText: b.contentText,
  }));
  const itemFeatureCache = new Map<ItemFeatureSet, Map<number, FeatureWeight[]>>();
  const itemFeatures = (set: ItemFeatureSet) => {
    let f = itemFeatureCache.get(set);
    if (!f) itemFeatureCache.set(set, (f = buildItemFeatures(featureBooks, { ...DEFAULT_LIGHTFM_FEATURES, itemFeatures: set })));
    return f;
  };

  /** Train on one partition and return a recommender per checkpoint epoch (the sweep evaluates them all). */
  const trainLightFMModels = (train: EvalInteraction[], seed: number, setting: Omit<LightFMSetting, "epochs">, epochs: number[]) => {
    if (!lightfmTrainer) throw new Error("LightFM configurations need a trainer: pass scripts/ml/lightfm-train.ts");
    const items = itemFeatures(setting.itemFeatures);
    const set = buildTrainingSet(trainHistories(train), bookGenres, DEFAULT_LIGHTFM_FEATURES);
    const models = lightfmTrainer(set, items, setting.hyper, epochs, seed);
    return new Map([...models].map(([e, m]) => [e, new LightFMRecommender(m, items, bookGenres, DEFAULT_LIGHTFM_FEATURES)]));
  };

  const lightfmConfig = (name: string, label: string, setting: LightFMSetting): EvalConfig => ({
    name,
    label,
    baseline: false,
    build: (train, seed) => trainLightFMModels(train, seed, setting, [setting.epochs]).get(setting.epochs)!,
  });

  return { model, available, hybridConfig, lightfmConfig, trainLightFMModels };
}

/** A LightFM configuration: item feature set, training hyperparameters and the epoch count. */
export interface LightFMSetting {
  itemFeatures: ItemFeatureSet;
  hyper: LightFMHyperparameters;
  epochs: number;
}

/** Each patron's history on a training partition, built exactly as the runner builds it for scoring. */
function trainHistories(train: EvalInteraction[]): Map<number, HistoryItem[]> {
  const rows = new Map<number, EvalInteraction[]>();
  for (const r of train) {
    const list = rows.get(r.userId);
    if (list) list.push(r);
    else rows.set(r.userId, [r]);
  }
  return new Map([...rows].map(([u, list]) => [u, buildHistory(list)]));
}
