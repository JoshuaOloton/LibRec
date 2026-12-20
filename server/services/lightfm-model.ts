import type { Prisma, PrismaClient } from "@prisma/client";
import { buildHistory } from "@/lib/recommender/history";
import {
  buildItemFeatures,
  buildTrainingSet,
  DEFAULT_LIGHTFM_FEATURES,
  type ItemFeatureSet,
  type LightFMHyperparameters,
  type LightFMModel,
  type LightFMTrainer,
  type UserFeatureSet,
} from "@/lib/recommender/lightfm";

/** How a stored model was trained; the app rebuilds book features with the same settings. */
export interface StoredLightFMSetting {
  itemFeatures: ItemFeatureSet;
  termsPerBook: number;
  userFeatures: UserFeatureSet;
  positiveMinRating: number;
  hyper: LightFMHyperparameters;
  epochs: number;
  seed: number;
  /** The sweep file the setting came from. */
  chosenBy: string;
}

/** Older models kept for comparison; anything beyond this is deleted on save. */
const KEEP = 3;

export async function saveLightFMModel(db: PrismaClient, setting: StoredLightFMSetting, params: LightFMModel): Promise<number> {
  const stored: LightFMModel = { ...params };
  delete stored.predictionCheck; // parity-check data only, not needed to serve
  const row = await db.trainedModel.create({
    data: {
      kind: "lightfm",
      setting: setting as unknown as Prisma.InputJsonValue,
      params: stored as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  const old = await db.trainedModel.findMany({
    where: { kind: "lightfm" },
    orderBy: { trainedAt: "desc" },
    skip: KEEP,
    select: { id: true },
  });
  if (old.length) await db.trainedModel.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  return row.id;
}

/**
 * Train on every patron interaction in the database (staff excluded, as in the evaluation) and store the model.
 * `trainer` is scripts/ml/lightfm-train.ts, injected so the server code never spawns Python itself.
 */
export async function trainAndStoreLightFM(
  db: PrismaClient,
  chosen: { itemFeatures: ItemFeatureSet; hyper: LightFMHyperparameters; epochs: number },
  seed: number,
  trainer: LightFMTrainer,
  chosenBy: string,
): Promise<{ id: number; patrons: number; books: number; positives: number }> {
  const [books, rows] = await Promise.all([
    db.book.findMany({ select: { id: true, genres: true, author: true, contentText: true }, orderBy: { id: "asc" } }),
    db.interaction.findMany({
      where: { user: { role: "PATRON" } },
      select: { userId: true, bookId: true, type: true, ratingValue: true },
    }),
  ]);
  const byUser = new Map<number, typeof rows>();
  for (const r of rows) {
    const list = byUser.get(r.userId);
    if (list) list.push(r);
    else byUser.set(r.userId, [r]);
  }
  const histories = new Map([...byUser].map(([u, list]) => [u, buildHistory(list)]));
  const bookGenres = new Map(books.map((b) => [b.id, b.genres]));
  const itemFeatures = buildItemFeatures(books, { ...DEFAULT_LIGHTFM_FEATURES, itemFeatures: chosen.itemFeatures });
  const set = buildTrainingSet(histories, bookGenres, DEFAULT_LIGHTFM_FEATURES);
  if (set.positives.length === 0) throw new Error("No positive interactions to train on.");

  const model = trainer(set, itemFeatures, chosen.hyper, [chosen.epochs], seed).get(chosen.epochs)!;
  const setting: StoredLightFMSetting = {
    itemFeatures: chosen.itemFeatures,
    termsPerBook: DEFAULT_LIGHTFM_FEATURES.termsPerBook,
    userFeatures: DEFAULT_LIGHTFM_FEATURES.userFeatures,
    positiveMinRating: DEFAULT_LIGHTFM_FEATURES.positiveMinRating,
    hyper: chosen.hyper,
    epochs: chosen.epochs,
    seed,
    chosenBy,
  };
  const id = await saveLightFMModel(db, setting, model);
  return { id, patrons: set.userFeatures.size, books: books.length, positives: set.positives.length };
}

/** The newest stored LightFM model, or null when none has been trained yet. */
export async function loadLightFMModel(
  db: PrismaClient,
): Promise<{ id: number; trainedAt: Date; setting: StoredLightFMSetting; params: LightFMModel } | null> {
  const row = await db.trainedModel.findFirst({ where: { kind: "lightfm" }, orderBy: { trainedAt: "desc" } });
  if (!row) return null;
  return {
    id: row.id,
    trainedAt: row.trainedAt,
    setting: row.setting as unknown as StoredLightFMSetting,
    params: row.params as unknown as LightFMModel,
  };
}
