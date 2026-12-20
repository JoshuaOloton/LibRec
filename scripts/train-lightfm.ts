/**
 * Train the LightFM model the app serves and store it in trained_models (DECISIONS 2026-12-20).
 *   npx tsx scripts/train-lightfm.ts [--settings results/lightfm-sweep-validation.json] [--seed 42]
 *
 * Uses the setting chosen on the validation split by scripts/evaluate.ts (item feature set, components, epochs) and
 * every patron interaction in the database (staff accounts excluded, as in the evaluation). Rerun after a large batch
 * of new interactions or books. Between runs nothing goes stale in a way that matters: a patron's vector is rebuilt
 * from their current history on every request, and a new book is scored from its genres, author and terms.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { LightFMSetting } from "@/lib/evaluation/configs";
import { prisma } from "@/server/db";
import { trainAndStoreLightFM } from "@/server/services/lightfm-model";
import { trainLightFM } from "./ml/lightfm-train";

process.loadEnvFile?.(".env");

const ROOT = path.resolve(__dirname, "..");

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
  const settingsFile = arg("settings", "results/lightfm-sweep-validation.json");
  const seed = Number(arg("seed", "42"));
  const chosen: LightFMSetting = JSON.parse(readFileSync(path.resolve(ROOT, settingsFile), "utf8")).chosen.lightfm;

  console.log(
    `Training LightFM: ${chosen.itemFeatures} book features, ${chosen.hyper.components} components, ${chosen.epochs} epochs, seed ${seed}`,
  );
  const started = Date.now();
  const r = await trainAndStoreLightFM(prisma, chosen, seed, trainLightFM, settingsFile);
  console.log(
    `Stored trained_models row ${r.id}: ${r.patrons} patrons, ${r.books} books, ${r.positives} positives, ${((Date.now() - started) / 1000).toFixed(1)}s.`,
  );
  console.log("Restart the app (or let the next cache rebuild pick it up) to serve the new model.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
