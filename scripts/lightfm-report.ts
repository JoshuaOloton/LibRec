/**
 * Input and output data of the LightFM model, for the report's results chapter (DECISIONS 2026-12-20).
 *   npx tsx scripts/lightfm-report.ts [--seed 1]
 * Trains LightFM with the setting recorded in results/eval-final.json on one seed's training partition (exactly as
 * the harness does) and writes results/lightfm-io.json and results/lightfm-io.md: what goes in (interaction matrix,
 * book and patron features), what comes out (embeddings, biases, scores), and worked examples for a warm patron, a
 * cold-start patron and a brand-new patron who only picked genres. Deterministic for a given seed.
 */
import { parse } from "csv-parse/sync";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LightFMSetting } from "@/lib/evaluation/configs";
import { RELEVANCE_THRESHOLD } from "@/lib/evaluation/runner";
import { splitInteractions, type EvalInteraction } from "@/lib/evaluation/split";
import { buildHistory } from "@/lib/recommender/history";
import {
  buildHistoryUserFeatures,
  buildItemFeatures,
  buildTrainingSet,
  DEFAULT_LIGHTFM_FEATURES,
  LightFMRecommender,
  type FeatureWeight,
} from "@/lib/recommender/lightfm";
import type { HistoryItem } from "@/lib/recommender/types";
import { trainLightFM } from "./ml/lightfm-train";

const ROOT = path.resolve(__dirname, "..");
const N = 10;

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const readCsv = (f: string) =>
  parse(readFileSync(path.join(ROOT, "data/processed", f)), { columns: true, skip_empty_lines: true }) as Record<string, string>[];

const prefix = (feature: string) => feature.slice(0, feature.indexOf(":"));
function countByPrefix(features: Iterable<string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of features) out[prefix(f)] = (out[prefix(f)] ?? 0) + 1;
  return out;
}

function main() {
  const seed = Number(arg("seed", "1"));
  const final = JSON.parse(readFileSync(path.join(ROOT, "results/eval-final.json"), "utf8"));
  const setting: LightFMSetting = final.lightfm.chosen.lightfm;

  const bookRows = readCsv("books_clean.csv");
  const books = bookRows.map((b) => ({
    id: Number(b.book_id),
    title: b.title,
    author: b.author,
    genres: b.genres.split("|").filter(Boolean),
    contentText: b.content_text,
  }));
  const byId = new Map(books.map((b) => [b.id, b]));
  const interactions: EvalInteraction[] = readCsv("interactions_clean.csv").map((r) => ({
    userId: Number(r.user_id),
    bookId: Number(r.book_id),
    type: r.type as "BORROW" | "RATE",
    ratingValue: r.rating_value === "" ? null : Number(r.rating_value),
  }));

  const { train, test } = splitInteractions(interactions, seed);
  const rowsByUser = new Map<number, EvalInteraction[]>();
  for (const r of train) (rowsByUser.get(r.userId) ?? rowsByUser.set(r.userId, []).get(r.userId)!).push(r);
  const histories = new Map([...rowsByUser].map(([u, rows]) => [u, buildHistory(rows)]));
  const bookGenres = new Map(books.map((b) => [b.id, b.genres]));
  const itemFeatures = buildItemFeatures(books, { ...DEFAULT_LIGHTFM_FEATURES, itemFeatures: setting.itemFeatures });
  const set = buildTrainingSet(histories, bookGenres, DEFAULT_LIGHTFM_FEATURES);

  const started = Date.now();
  const model = trainLightFM(set, itemFeatures, setting.hyper, [setting.epochs], seed).get(setting.epochs)!;
  const trainSeconds = (Date.now() - started) / 1000;
  const rec = new LightFMRecommender(model, itemFeatures, bookGenres, DEFAULT_LIGHTFM_FEATURES);

  const relevant = new Map<number, Set<number>>();
  for (const r of test) {
    if (r.type === "RATE" && r.ratingValue !== null && r.ratingValue >= RELEVANCE_THRESHOLD) {
      (relevant.get(r.userId) ?? relevant.set(r.userId, new Set()).get(r.userId)!).add(r.bookId);
    }
  }

  // ---- input data
  const distinctItemFeatures = new Set<string>();
  let itemFeatureRows = 0;
  for (const list of itemFeatures.values()) {
    for (const f of list) distinctItemFeatures.add(f.feature);
    itemFeatureRows += list.length;
  }
  const distinctUserFeatures = new Set<string>();
  let userFeatureRows = 0;
  for (const list of set.userFeatures.values()) {
    for (const f of list) distinctUserFeatures.add(f.feature);
    userFeatureRows += list.length;
  }
  const usersWithPositives = new Set(set.positives.map((p) => p.userId)).size;

  const sampleBook = books.find((b) => b.id === 1)!;
  const normalise = (list: FeatureWeight[]) => {
    const total = list.reduce((s, f) => s + f.weight, 0);
    return list.map((f) => ({ feature: f.feature, weight: Math.round((f.weight / total) * 10000) / 10000 }));
  };

  // ---- worked examples
  const explainText = (history: HistoryItem[], bookId: number, picked: string[] = []) => {
    const why = rec.explain(history, bookId, picked);
    if (!why) return "(no reason)";
    if (why.kind === "genre") return `Matches your interest in ${why.genre}`;
    const own = byId.get(why.bookId)!;
    const rated = history.find((h) => h.bookId === why.bookId)?.ratingValue != null;
    return rated ? `Because you rated ${own.title}` : `Similar to ${own.title}, which you borrowed`;
  };
  const example = (userId: number) => {
    const history = histories.get(userId)!;
    const hits = relevant.get(userId) ?? new Set<number>();
    const recs = rec.recommend(history, N, { userId });
    return {
      userId,
      trainingHistory: history.map((h) => ({ bookId: h.bookId, title: byId.get(h.bookId)!.title, rating: h.ratingValue, genres: byId.get(h.bookId)!.genres })),
      patronFeatures: normalise(buildHistoryUserFeatures(history, bookGenres)),
      heldOutRelevant: [...hits].sort((a, b) => a - b).map((id) => ({ bookId: id, title: byId.get(id)!.title })),
      recommendations: recs.map((r, i) => ({
        rank: i + 1,
        bookId: r.bookId,
        title: byId.get(r.bookId)!.title,
        author: byId.get(r.bookId)!.author,
        score: Math.round(r.score * 10000) / 10000,
        reason: explainText(history, r.bookId),
        hit: hits.has(r.bookId),
      })),
    };
  };
  const evaluated = [...relevant.keys()].sort((a, b) => a - b);
  const pick = (ok: (h: HistoryItem[], hits: number) => boolean) =>
    evaluated.find((u) => {
      const h = histories.get(u);
      if (!h) return false;
      const recs = rec.recommend(h, N, { userId: u });
      return ok(h, recs.filter((r) => relevant.get(u)!.has(r.bookId)).length);
    })!;
  // First evaluated patron (by id) with 6-10 training books and at least one hit; then the first cold patron with a hit.
  const warmId = pick((h, hits) => h.length >= 6 && h.length <= 10 && hits >= 1);
  const coldId = pick((h, hits) => h.length < 3 && hits >= 1);
  const picked = ["fantasy", "young-adult"];
  const onboarding = rec
    .recommend([], N, { pickedGenres: picked })
    .filter((r) => byId.get(r.bookId)!.genres.some((g) => picked.includes(g)))
    .slice(0, 5)
    .map((r, i) => ({ rank: i + 1, bookId: r.bookId, title: byId.get(r.bookId)!.title, score: Math.round(r.score * 10000) / 10000 }));

  const out = {
    generatedAt: new Date().toISOString(),
    seed,
    setting,
    input: {
      trainingRows: train.length,
      patrons: set.userFeatures.size,
      patronsWithPositives: usersWithPositives,
      books: books.length,
      positives: set.positives.length,
      positiveRule: `rated >= ${DEFAULT_LIGHTFM_FEATURES.positiveMinRating}, or borrowed without a rating`,
      interactionMatrixDensityPct: (set.positives.length / (set.userFeatures.size * books.length)) * 100,
      itemFeatures: { distinct: distinctItemFeatures.size, byType: countByPrefix(distinctItemFeatures), meanPerBook: itemFeatureRows / books.length },
      userFeatures: { distinct: distinctUserFeatures.size, byType: countByPrefix(distinctUserFeatures), meanPerPatron: userFeatureRows / set.userFeatures.size },
      sampleBook: { bookId: sampleBook.id, title: sampleBook.title, features: normalise(itemFeatures.get(sampleBook.id)!) },
    },
    output: {
      trainSeconds,
      itemFeatureEmbeddings: [model.itemFeatures.length, model.noComponents],
      userFeatureEmbeddings: [model.userFeatures.length, model.noComponents],
      parameters: (model.itemFeatures.length + model.userFeatures.length) * (model.noComponents + 1),
      scoreFormula: "score(u, i) = p_u . q_i + b_i  (+ b_u, constant per patron)",
    },
    examples: { warm: example(warmId), cold: example(coldId), onboarding: { pickedGenres: picked, top5: onboarding } },
  };
  writeFileSync(path.join(ROOT, "results/lightfm-io.json"), JSON.stringify(out, null, 2) + "\n");

  // ---- markdown
  const num = (x: number) => x.toLocaleString("en-GB");
  const L: string[] = [
    "# LightFM: input and output data",
    "",
    `Generated by \`scripts/lightfm-report.ts\` from seed ${seed}'s training partition with the setting chosen on validation (${setting.itemFeatures} book features, ${setting.hyper.components} components, ${setting.epochs} epochs, learning rate ${setting.hyper.learningRate}, WARP). Every number is read from the run.`,
    "",
    "## Input",
    "",
    "| Input | Value |",
    "|---|---|",
    `| Training interaction rows (ratings + borrows) | ${num(out.input.trainingRows)} |`,
    `| Patrons | ${num(out.input.patrons)} (${num(usersWithPositives)} with at least one positive) |`,
    `| Books | ${num(out.input.books)} |`,
    `| Positive (patron, book) pairs | ${num(out.input.positives)} (${out.input.positiveRule}) |`,
    `| Density of the positive matrix | ${out.input.interactionMatrixDensityPct.toFixed(3)}% |`,
    `| Distinct book features | ${num(out.input.itemFeatures.distinct)} (${Object.entries(out.input.itemFeatures.byType).map(([k, v]) => `${k}: ${num(v)}`).join(", ")}); ${out.input.itemFeatures.meanPerBook.toFixed(1)} per book |`,
    `| Distinct patron features | ${num(out.input.userFeatures.distinct)} (${Object.entries(out.input.userFeatures.byType).map(([k, v]) => `${k}: ${num(v)}`).join(", ")}); ${out.input.userFeatures.meanPerPatron.toFixed(1)} per patron |`,
    "",
    `Feature row of *${sampleBook.title}* after L1 normalisation: ${out.input.sampleBook.features.map((f) => `\`${f.feature}\` ${f.weight}`).join(", ")}.`,
    "",
    "## Output",
    "",
    `- Book-feature embedding matrix ${out.output.itemFeatureEmbeddings.join(" × ")} and patron-feature embedding matrix ${out.output.userFeatureEmbeddings.join(" × ")}, plus one bias per feature: ${num(out.output.parameters)} learned parameters.`,
    `- Training time: ${trainSeconds.toFixed(1)} s (single thread).`,
    `- ${out.output.scoreFormula}; the top ${N} unseen books by score are the recommendation list.`,
    "",
  ];
  const exampleMd = (title: string, e: ReturnType<typeof example>) => {
    L.push(`### ${title} (patron ${e.userId})`, "", "Training history:", "");
    for (const h of e.trainingHistory) L.push(`- *${h.title}*: ${h.rating === null ? "borrowed" : `rated ${h.rating}`} (${h.genres.join(", ")})`);
    L.push("", `Held-out books rated 4 or 5 (the answers): ${e.heldOutRelevant.map((b) => `*${b.title}*`).join(", ")}.`, "");
    L.push("| Rank | Book | Score | Reason shown | Hit |", "|---|---|---|---|---|");
    for (const r of e.recommendations) L.push(`| ${r.rank} | *${r.title}* (${r.author}) | ${r.score.toFixed(4)} | ${r.reason} | ${r.hit ? "yes" : ""} |`);
    const hits = e.recommendations.filter((r) => r.hit).length;
    L.push("", `Precision@${N} = ${hits}/${N} = ${(hits / N).toFixed(2)}; recall@${N} = ${hits}/${e.heldOutRelevant.length} = ${(hits / e.heldOutRelevant.length).toFixed(2)}.`, "");
  };
  L.push("## Worked examples", "");
  exampleMd("A warm patron", out.examples.warm);
  exampleMd("A cold-start patron", out.examples.cold);
  L.push(`### A brand-new patron who picked ${picked.join(" and ")}`, "", "No history: the patron vector is built from the picked genres only.", "", "| Rank | Book | Score |", "|---|---|---|");
  for (const r of onboarding) L.push(`| ${r.rank} | *${r.title}* | ${r.score.toFixed(4)} |`);
  L.push("");
  writeFileSync(path.join(ROOT, "results/lightfm-io.md"), L.join("\n"));
  console.log(`Wrote results/lightfm-io.json and results/lightfm-io.md (warm patron ${warmId}, cold patron ${coldId})`);
}

main();
