/**
 * Bridge from TypeScript to the Python LightFM trainer (scripts/ml/train_lightfm.py). Used by the evaluation harness
 * and by scripts/train-lightfm.ts; never by the running app, which only reads the stored model.
 *
 * Writes the training CSVs to a temporary directory, runs the trainer once (one run yields every checkpoint epoch),
 * reads the JSON models back and removes the directory.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  FeatureWeight,
  LightFMHyperparameters,
  LightFMModel,
  LightFMTrainer,
  LightFMTrainingSet,
} from "@/lib/recommender/lightfm";

const ROOT = path.resolve(__dirname, "../..");
export const PYTHON = process.env.LIGHTFM_PYTHON ?? path.join(ROOT, "scripts/ml/.venv/bin/python");
const TRAINER = path.join(ROOT, "scripts/ml/train_lightfm.py");

function csvField(s: string | number): string {
  const t = String(s);
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

function writeFeatures(file: string, key: string, features: Map<number, FeatureWeight[]>) {
  const lines = [`${key},feature,weight`];
  for (const [id, list] of features) for (const f of list) lines.push(`${id},${csvField(f.feature)},${f.weight}`);
  writeFileSync(file, lines.join("\n") + "\n");
}

/** Train once and return the model at each checkpoint epoch. Throws with the trainer's output if it fails. */
export const trainLightFM = (
  set: LightFMTrainingSet,
  itemFeatures: Map<number, FeatureWeight[]>,
  hyper: LightFMHyperparameters,
  epochs: number[],
  seed: number,
  /** Parity check only: store LightFM's own predict() for the first N patrons in `predictionCheck`. */
  checkUsers = 0,
): Map<number, LightFMModel> => {
  if (!existsSync(PYTHON)) {
    throw new Error(`LightFM Python not found at ${PYTHON}. Set it up as described in scripts/ml/README.md.`);
  }
  const dir = mkdtempSync(path.join(os.tmpdir(), "librec-lightfm-"));
  try {
    const data = path.join(dir, "data");
    const out = path.join(dir, "out");
    mkdirSync(data);
    writeFileSync(
      path.join(data, "interactions.csv"),
      ["user_id,book_id", ...set.positives.map((p) => `${p.userId},${p.bookId}`)].join("\n") + "\n",
    );
    writeFeatures(path.join(data, "item_features.csv"), "book_id", itemFeatures);
    writeFeatures(path.join(data, "user_features.csv"), "user_id", set.userFeatures);

    const args = [
      TRAINER,
      "--data", data,
      "--out", out,
      "--components", String(hyper.components),
      "--epochs", epochs.join(","),
      "--learning-rate", String(hyper.learningRate),
      "--item-alpha", String(hyper.itemAlpha),
      "--user-alpha", String(hyper.userAlpha),
      "--max-sampled", String(hyper.maxSampled),
      "--seed", String(seed),
      "--check-users", String(checkUsers),
    ];
    const run = spawnSync(PYTHON, ["-I", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (run.status !== 0) throw new Error(`train_lightfm.py failed (${run.status}):\n${run.stderr || run.stdout}`);

    return new Map(
      epochs.map((e) => [e, JSON.parse(readFileSync(path.join(out, `epoch-${e}.json`), "utf8")) as LightFMModel]),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

// Compile-time check that the bridge fits wherever the engine expects a trainer.
export const lightfmTrainer: LightFMTrainer = trainLightFM;
