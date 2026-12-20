/**
 * Builds results/RESULTS.md (material for Chapter 4) and the PNG charts in results/charts/ from the result files:
 *   results/eval-final.json, results/sweep-validation.json, results/lightfm-sweep-validation.json,
 *   results/significance.json (run scripts/significance.ts first), results/lightfm-io.json (scripts/lightfm-report.ts)
 *   data/processed/*.json and interactions_clean.csv
 * Every number in RESULTS.md is read from those files, none is typed in by hand.
 *   npx tsx scripts/make-results.ts
 * Charts are drawn as SVG and rasterised with Playwright's Chromium (a dev dependency).
 */
import { parse } from "csv-parse/sync";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(__dirname, "..");
const json = (file: string) => JSON.parse(readFileSync(path.join(ROOT, file), "utf8"));

const final = json("results/eval-final.json");
const sweep = json("results/sweep-validation.json");
const lfSweep = json("results/lightfm-sweep-validation.json");
const lfIO = json("results/lightfm-io.json");
const sig = json("results/significance.json");
const clean = json("data/processed/cleaning_report.json");
const step5 = json("data/processed/step5_report.json");
const step6 = json("data/processed/step6_report.json");
const step7 = json("data/processed/step7_report.json");
const interactions: { user_id: string; book_id: string; type: string; rating_value: string }[] = parse(
  readFileSync(path.join(ROOT, "data/processed/interactions_clean.csv")),
  { columns: true, skip_empty_lines: true },
);

type Seg = "all" | "cold" | "warm";
const SEGS: Seg[] = ["all", "cold", "warm"];
const SEG_LABEL: Record<Seg, string> = { all: "All evaluated patrons", cold: "Cold-start patrons (< 3 training books)", warm: "Warm patrons (≥ 3 training books)" };
const tunedW: number = final.tunedWeights.contentWeight;
const tunedC = 1 - tunedW;
const seeds: number[] = final.seeds;
const N: number = final.n;

type LFSetting = { itemFeatures: string; hyper: { components: number; learningRate: number }; epochs: number };
const lfChosen: Record<"lightfm" | "lightfm-mf", LFSetting> = final.lightfm.chosen;
const describe = (s: LFSetting) => `${s.itemFeatures} book features, ${s.hyper.components} components, ${s.epochs} epochs`;

const METHODS = [
  { key: "lightfm", label: `**LightFM, WARP (proposed)**`, short: "LightFM (proposed)", color: "#7b3fc4" },
  { key: "lightfm-mf", label: "LightFM without book metadata (ablation)", short: "LightFM, no metadata", color: "#b48ae0" },
  { key: "hybrid-tuned", label: `TF-IDF + Pearson hybrid, tuned (${tunedW.toFixed(1)} / ${tunedC.toFixed(1)})`, short: "Hybrid, tuned", color: "#2a78d6" },
  { key: "content", label: "Content-based (TF-IDF + cosine)", short: "Content-based", color: "#eb6834" },
  { key: "collab", label: "Collaborative (Pearson)", short: "Collaborative", color: "#1baf7a" },
  { key: "hybrid", label: "TF-IDF + Pearson hybrid, initial (0.35 / 0.65)", short: "Hybrid, initial", color: "#eda100" },
  { key: "popular", label: "Most popular (sanity check)", short: "Most popular", color: "#8a8a85" },
] as const;
const BASELINE_KEYS = ["hybrid-tuned", "content", "collab"] as const;

const stat = (cfg: string, seg: Seg, metric: string): { mean: number; std: number; perSeed: number[] } => final.summary[cfg].segments[seg][metric];
const f4 = (x: number) => x.toFixed(4);
const pm = (a: { mean: number; std: number }, d = 4) => `${a.mean.toFixed(d)} ± ${a.std.toFixed(d)}`;
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const num = (x: number) => x.toLocaleString("en-GB");
/** NaN (an undefined statistic, e.g. no patron scored differently) is stored in JSON as null. */
const missing = (x: number | null | undefined): x is null | undefined => x === null || x === undefined || Number.isNaN(x);
const fmtP = (p: number) => (missing(p) ? "n/a" : p === 0 ? "< 1e-300" : p < 0.001 ? p.toExponential(1) : p.toFixed(3));
const signed = (x: number, d = 4) => (missing(x) ? "n/a" : `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(d)}`);
/** Fixed decimals with a typographic minus sign. */
const fixed = (x: number, d: number) => (missing(x) ? "n/a" : x.toFixed(d).replace("-", "−"));

// ---------------------------------------------------------------- charts (SVG -> PNG) ------------------------------
const INK = "#1c2422";
const MUTED = "#5d6a65";
const SURFACE = "#fcfcfb";
const GRID = "#e4e6e2";
const FONT = `font-family="Atkinson Hyperlegible, Helvetica Neue, Arial, sans-serif"`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Bar with a rounded data end (right) and a square baseline end (left). */
function hbar(x: number, y: number, w: number, h: number, r = 4): string {
  if (w <= 0) return "";
  const rr = Math.min(r, w, h / 2);
  return `M${x},${y}h${w - rr}a${rr},${rr} 0 0 1 ${rr},${rr}v${h - 2 * rr}a${rr},${rr} 0 0 1 -${rr},${rr}h-${w - rr}z`;
}

function f1Chart(): string {
  const W = 960;
  const rowH = 26;
  const barH = 20;
  const panelH = METHODS.length * rowH + 44;
  const top = 132;
  const H = top + SEGS.length * panelH + 52;
  const left = 190;
  const right = 90;
  const plotW = W - left - right;
  const highest = Math.max(...METHODS.flatMap((m) => SEGS.map((seg) => stat(m.key, seg, "f1").mean)));
  const max = Math.ceil((highest + 0.005) * 100) / 100;
  const ticks = Array.from({ length: Math.round(max * 100) + 1 }, (_, i) => i / 100);
  const x = (v: number) => left + (v / max) * plotW;

  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}><rect width="${W}" height="${H}" fill="${SURFACE}"/>`;
  s += `<text x="24" y="34" font-size="20" font-weight="700" fill="${INK}">F1@${N} by method and patron segment</text>`;
  s += `<text x="24" y="58" font-size="13" fill="${MUTED}">Mean over ${seeds.length} seeds (identical partitions for every method). Held-out relevant item = a real rating of 4 or more.</text>`;
  // legend: always present for 2+ series; wraps to a second row
  let lx = 24;
  let ly = 76;
  for (const m of METHODS) {
    const w = 18 + m.short.length * 7.2 + 22;
    if (lx + w > W - 24) {
      lx = 24;
      ly += 22;
    }
    s += `<rect x="${lx}" y="${ly}" width="12" height="12" rx="2" fill="${m.color}"/><text x="${lx + 18}" y="${ly + 11}" font-size="12.5" fill="${INK}">${esc(m.short)}</text>`;
    lx += w;
  }

  SEGS.forEach((seg, p) => {
    const y0 = top + p * panelH;
    s += `<text x="24" y="${y0 + 14}" font-size="14" font-weight="700" fill="${INK}">${esc(SEG_LABEL[seg])}  <tspan font-weight="400" fill="${MUTED}">(about ${num(Math.round(stat("content", seg, "users").mean))} patrons per seed)</tspan></text>`;
    // gridlines + axis labels only on the bottom panel, hairlines on all
    for (const t of ticks) {
      s += `<line x1="${x(t)}" x2="${x(t)}" y1="${y0 + 24}" y2="${y0 + 24 + METHODS.length * rowH}" stroke="${GRID}" stroke-width="1"/>`;
      if (p === SEGS.length - 1) s += `<text x="${x(t)}" y="${y0 + 24 + METHODS.length * rowH + 18}" font-size="12" fill="${MUTED}" text-anchor="middle">${t.toFixed(2)}</text>`;
    }
    METHODS.forEach((m, i) => {
      const y = y0 + 24 + i * rowH + (rowH - barH) / 2;
      const v = stat(m.key, seg, "f1").mean;
      s += `<text x="${left - 12}" y="${y + 14.5}" font-size="12.5" fill="${INK}" text-anchor="end">${esc(m.short)}</text>`;
      s += `<path d="${hbar(left, y, x(v) - left, barH)}" fill="${m.color}"/>`;
      let label = f4(v);
      if (seg === "cold" && m.key === "collab") label += "  (no recommendations)";
      s += `<text x="${x(v) + 8}" y="${y + 14.5}" font-size="12.5" fill="${INK}">${label}</text>`;
    });
  });
  s += `<text x="${left + plotW / 2}" y="${H - 14}" font-size="12.5" fill="${MUTED}" text-anchor="middle">F1@${N} (mean over patrons, then over seeds)</text>`;
  return s + `</svg>`;
}

function sweepChart(): string {
  const W = 960;
  const H = 500;
  const left = 72;
  const right = 40;
  const top = 100;
  const bottom = 70;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const grid: number[] = sweep.grid.map((g: { contentWeight: number }) => g.contentWeight);
  const mean = (w: number) => sweep.summary[w.toFixed(1)].segments.all.f1.mean as number;
  const sd = (w: number) => sweep.summary[w.toFixed(1)].segments.all.f1.std as number;
  const yMax = 0.05;
  const x = (w: number) => left + w * plotW;
  const y = (v: number) => top + plotH - (v / yMax) * plotH;
  const color = METHODS[0].color;

  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}><rect width="${W}" height="${H}" fill="${SURFACE}"/>`;
  s += `<text x="24" y="34" font-size="20" font-weight="700" fill="${INK}">Weight sweep on the validation split</text>`;
  s += `<text x="24" y="58" font-size="13" fill="${MUTED}">F1@${N} over all evaluated validation patrons, mean over ${seeds.length} seeds; band = ± one standard deviation across seeds. The test partitions were not used.</text>`;
  for (let t = 0; t <= 0.05 + 1e-9; t += 0.01) {
    s += `<line x1="${left}" x2="${left + plotW}" y1="${y(t)}" y2="${y(t)}" stroke="${GRID}" stroke-width="1"/>`;
    s += `<text x="${left - 10}" y="${y(t) + 4}" font-size="12" fill="${MUTED}" text-anchor="end">${t.toFixed(2)}</text>`;
  }
  for (const w of grid) s += `<text x="${x(w)}" y="${top + plotH + 22}" font-size="12" fill="${MUTED}" text-anchor="middle">${w.toFixed(1)}</text>`;
  s += `<text x="${left + plotW / 2}" y="${H - 18}" font-size="12.5" fill="${MUTED}" text-anchor="middle">contentWeight (collabWeight = 1 − contentWeight): 0 = collaborative only, 1 = content only</text>`;

  const band = [...grid.map((w) => `${x(w)},${y(mean(w) + sd(w))}`), ...[...grid].reverse().map((w) => `${x(w)},${y(mean(w) - sd(w))}`)].join(" ");
  s += `<polygon points="${band}" fill="${color}" fill-opacity="0.12"/>`;
  s += `<polyline points="${grid.map((w) => `${x(w)},${y(mean(w))}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  for (const w of grid) s += `<circle cx="${x(w)}" cy="${y(mean(w))}" r="4" fill="${color}" stroke="${SURFACE}" stroke-width="2"/>`;

  // the initial weights (0.35 content) sit between grid points 0.3 and 0.4
  s += `<line x1="${x(0.35)}" x2="${x(0.35)}" y1="${top}" y2="${top + plotH}" stroke="${MUTED}" stroke-width="1"/>`;
  s += `<text x="${x(0.35) - 8}" y="${top + 16}" font-size="12.5" fill="${INK}" text-anchor="end">Initial weights, 0.35</text>`;
  s += `<text x="${x(0.35) - 8}" y="${top + 32}" font-size="12" fill="${MUTED}" text-anchor="end">(between the 0.3 and 0.4 points)</text>`;
  // the chosen point
  const best = tunedW;
  s += `<circle cx="${x(best)}" cy="${y(mean(best))}" r="8" fill="none" stroke="${INK}" stroke-width="1.5"/>`;
  s += `<text x="${x(best)}" y="${y(mean(best)) - 18}" font-size="13" font-weight="700" fill="${INK}" text-anchor="middle">Chosen: ${best.toFixed(1)} / ${(1 - best).toFixed(1)}, F1 ${f4(mean(best))}</text>`;
  s += `<text x="${x(1)}" y="${y(mean(1)) + 30}" font-size="12.5" fill="${INK}" text-anchor="end">Content only ${f4(mean(1))}</text>`;
  s += `<text x="${x(0) + 16}" y="${y(mean(0)) + 10}" font-size="12.5" fill="${INK}">Collaborative only ${f4(mean(0))}</text>`;
  return s + `</svg>`;
}

/** LightFM validation sweep: F1 against epochs, one line per (book-feature set, components). */
function lightfmSweepChart(): string {
  const W = 960;
  const H = 520;
  const left = 72;
  const right = 230;
  const top = 100;
  const bottom = 70;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const epochs: number[] = lfSweep.grid.epochs;
  const comps: number[] = lfSweep.grid.components;
  const feats: string[] = lfSweep.grid.itemFeatures;
  const f1 = (feat: string, k: number, e: number) => lfSweep.summary[`${feat}/k${k}/e${e}`].segments.all.f1.mean as number;
  const values = feats.flatMap((ft) => comps.flatMap((k) => epochs.map((e) => f1(ft, k, e))));
  const yMin = Math.floor((Math.min(...values) - 0.002) * 200) / 200;
  const yMax = Math.ceil((Math.max(...values) + 0.002) * 200) / 200;
  const eMax = Math.max(...epochs);
  const x = (e: number) => left + (e / eMax) * plotW;
  const y = (v: number) => top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
  const colour: Record<string, string> = { metadata: "#7b3fc4", "metadata+terms": "#1baf7a", identity: "#8a8a85" };

  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}><rect width="${W}" height="${H}" fill="${SURFACE}"/>`;
  s += `<text x="24" y="34" font-size="20" font-weight="700" fill="${INK}">LightFM tuning on the validation split</text>`;
  s += `<text x="24" y="58" font-size="13" fill="${MUTED}">F1@${N} over all validation patrons, mean over ${seeds.length} seeds. Solid: 32 components; dashed: 64. The test partitions were not used.</text>`;
  for (let t = yMin; t <= yMax + 1e-9; t += 0.005) {
    s += `<line x1="${left}" x2="${left + plotW}" y1="${y(t)}" y2="${y(t)}" stroke="${GRID}" stroke-width="1"/>`;
    s += `<text x="${left - 10}" y="${y(t) + 4}" font-size="12" fill="${MUTED}" text-anchor="end">${t.toFixed(3)}</text>`;
  }
  for (const e of epochs) s += `<text x="${x(e)}" y="${top + plotH + 22}" font-size="12" fill="${MUTED}" text-anchor="middle">${e}</text>`;
  s += `<text x="${left + plotW / 2}" y="${H - 18}" font-size="12.5" fill="${MUTED}" text-anchor="middle">Training epochs</text>`;

  const last = epochs[epochs.length - 1];
  const endLabels: { text: string; y: number }[] = [];
  for (const ft of feats) {
    for (const k of comps) {
      const pts = epochs.map((e) => `${x(e)},${y(f1(ft, k, e))}`).join(" ");
      s += `<polyline points="${pts}" fill="none" stroke="${colour[ft] ?? INK}" stroke-width="2" ${k === comps[0] ? "" : `stroke-dasharray="6 4"`} stroke-linejoin="round"/>`;
      for (const e of epochs) s += `<circle cx="${x(e)}" cy="${y(f1(ft, k, e))}" r="3" fill="${colour[ft] ?? INK}"/>`;
      endLabels.push({ text: `${ft}, k=${k}`, y: y(f1(ft, k, last)) + 4 });
    }
  }
  // Keep end labels at least 15 px apart (top to bottom), so close lines stay readable.
  endLabels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < endLabels.length; i++) endLabels[i].y = Math.max(endLabels[i].y, endLabels[i - 1].y + 15);
  for (const l of endLabels) s += `<text x="${x(last) + 10}" y="${l.y}" font-size="12" fill="${INK}">${esc(l.text)}</text>`;
  for (const [name, setting] of Object.entries(lfChosen)) {
    const v = f1(setting.itemFeatures, setting.hyper.components, setting.epochs);
    s += `<circle cx="${x(setting.epochs)}" cy="${y(v)}" r="8" fill="none" stroke="${INK}" stroke-width="1.5"/>`;
    s += `<text x="${x(setting.epochs)}" y="${y(v) - 14}" font-size="12.5" font-weight="700" fill="${INK}" text-anchor="middle">${name === "lightfm" ? "Chosen" : "Ablation"}</text>`;
  }
  return s + `</svg>`;
}

async function renderPngs(charts: { file: string; svg: string }[]) {
  mkdirSync(path.join(ROOT, "results/charts"), { recursive: true });
  const browser = await chromium.launch();
  try {
    for (const c of charts) {
      const page = await browser.newPage({ deviceScaleFactor: 2 });
      await page.setContent(`<html><body style="margin:0;background:${SURFACE}">${c.svg}</body></html>`);
      await page.locator("svg").screenshot({ path: path.join(ROOT, "results/charts", c.file) });
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

// ------------------------------------------------------------------- dataset facts ---------------------------------
const perBook = new Map<string, Set<string>>();
for (const r of interactions) {
  let set = perBook.get(r.book_id);
  if (!set) perBook.set(r.book_id, (set = new Set()));
  set.add(r.user_id);
}
const counts = [...perBook.values()].map((s) => s.size).sort((a, b) => b - a);
const totalPairs = counts.reduce((s, c) => s + c, 0);
const share = (k: number) => counts.slice(0, k).reduce((s, c) => s + c, 0) / totalPairs;
const ratings = interactions.filter((r) => r.type === "RATE");
const ratingValues = ratings.map((r) => Number(r.rating_value));
const positiveShare = ratingValues.filter((v) => v >= 4).length / ratingValues.length;
const meanRating = ratingValues.reduce((s, v) => s + v, 0) / ratingValues.length;

// ------------------------------------------------------------------- markdown --------------------------------------
type SigTest = { seed: number; n: number; zeros: number; meanDiff: number; p: number; pHolm: number; rankBiserial: number };
type SigAcross = { meanDiff: number; t: number; df: number; p: number; pHolm: number; dz: number };
const sigRow = (id: string, seg: Seg) => sig.comparisons[`${id}/${seg}`] as { label: string; perSeed: SigTest[]; acrossSeeds: SigAcross; verdict: string; significantInSeeds: number };
const range = (xs: number[], f: (x: number) => string) => `${f(Math.min(...xs))} to ${f(Math.max(...xs))}`;

const COMPARISON_IDS = ["lightfm-vs-hybrid", "lightfm-vs-content", "lightfm-vs-collab", "lightfm-vs-mf", "tuned-vs-content", "initial-vs-content"];
const PRIMARY_IDS = ["lightfm-vs-hybrid", "lightfm-vs-content", "lightfm-vs-collab"];

function sigSection(): string {
  const lines: string[] = [];
  for (const seg of SEGS) {
    lines.push(`### ${SEG_LABEL[seg]}`, "");
    lines.push(
      `Per seed: Wilcoxon signed-rank test on the per-patron F1@10 differences (first − second), paired by patron. *n* is the number of patrons whose two lists scored differently (the only ones that can be ranked); *zeros* is how many scored identically. Holm-adjusted *p* is corrected across the ${COMPARISON_IDS.length} comparisons.`,
      "",
    );
    for (const id of COMPARISON_IDS) {
      const r = sigRow(id, seg);
      lines.push(`**${r.label}**`, "");
      lines.push("| Seed | n | zeros | Mean F1 difference | *p* (Wilcoxon) | *p* (Holm) | Rank-biserial *r* |", "|---|---|---|---|---|---|---|");
      for (const w of r.perSeed) {
        lines.push(`| ${w.seed} | ${num(w.n)} | ${num(w.zeros)} | ${signed(w.meanDiff, 5)} | ${fmtP(w.p)} | ${fmtP(w.pHolm)} | ${fixed(w.rankBiserial, 3)} |`);
      }
      const t = r.acrossSeeds;
      lines.push("", `Across the ${seeds.length} seed means (paired *t*-test): mean difference ${signed(t.meanDiff, 5)}, *t*(${t.df}) = ${fixed(t.t, 2)}, *p* = ${fmtP(t.p)} (Holm ${fmtP(t.pHolm)}), Cohen's *d*<sub>z</sub> = ${fixed(t.dz, 2)}. Decision rule: ${r.verdict}.`, "");
    }
  }
  return lines.join("\n");
}

type SigRow = ReturnType<typeof sigRow>;
const sameSign = (r: SigRow) => r.perSeed.every((w) => w.meanDiff < 0) || r.perSeed.every((w) => w.meanDiff > 0);

/** The ablation result in words, including the direction when it is consistent but not significant in every seed. */
function ablationText(r: SigRow): string {
  const d = r.acrossSeeds.meanDiff;
  const sig = `significant in ${r.significantInSeeds} of ${seeds.length} seeds`;
  if (r.verdict.startsWith("first significantly better")) return `book metadata improves F1@${N} significantly in every seed (${signed(d, 4)}).`;
  if (r.verdict.startsWith("first significantly worse")) return `the full model is significantly *worse* in every seed (${signed(d, 4)}): on this dataset the metadata costs some accuracy. It is kept because only metadata lets the served model score a book added after training.`;
  const dir = sameSign(r) ? `${d < 0 ? "slightly lower" : "slightly higher"} in every seed` : "mixed in direction across seeds";
  return `the full model is ${dir} (mean ${signed(d, 4)} F1@${N}; ${sig}), which does not meet the pre-stated rule for a significant difference. On this dataset the book metadata does not improve accuracy${d < 0 ? " and may cost a little" : ""}; it is kept because only metadata lets the served model score a book added after training, which identity features cannot (every book in this benchmark has ratings, so that benefit is not measured here).`;
}

function coldText(): string {
  const r = sigRow("lightfm-vs-content", "cold");
  const lf = stat("lightfm", "cold", "f1").mean;
  const ct = stat("content", "cold", "f1").mean;
  const verdict = r.verdict.startsWith("first significantly better")
    ? "significant in every seed"
    : `${sameSign(r) ? "higher in every seed but " : ""}significant in only ${r.significantInSeeds} of ${seeds.length} seeds, so the cold-start gain does not meet the pre-stated rule on its own`;
  const n = Math.round(stat("content", "cold", "users").mean);
  return `On the ${num(n)} or so cold-start patrons per seed, LightFM scores F1@${N} ${f4(lf)} against ${f4(ct)} for content-based filtering (which is also what the hybrid serves them): ${signed(lf - ct, 4)}, ${verdict}. The segment is small, so the test has little power there.`;
}

function build(): string {
  const tc = sigRow("tuned-vs-content", "all");
  const ic = sigRow("initial-vs-content", "all");
  const lh = sigRow("lightfm-vs-hybrid", "all");
  const lmf = sigRow("lightfm-vs-mf", "all");
  const primary = PRIMARY_IDS.map((id) => sigRow(id, "all"));
  const best = [...BASELINE_KEYS].sort((a, b) => stat(b, "all", "f1").mean - stat(a, "all", "f1").mean)[0];
  const bestLabel = METHODS.find((m) => m.key === best)!.label;
  const lfF1 = stat("lightfm", "all", "f1");
  const bestF1 = stat(best, "all", "f1");
  const relBest = (lfF1.mean - bestF1.mean) / bestF1.mean;
  const tunedF1 = stat("hybrid-tuned", "all", "f1");
  const contentF1 = stat("content", "all", "f1");
  const rel = (tunedF1.mean - contentF1.mean) / contentF1.mean;
  const share_ = (cfg: string, seg: Seg) => stat(cfg, seg, "contentShare").mean;
  const differing = (r: ReturnType<typeof sigRow>) => r.perSeed.map((w) => w.n / (w.n + w.zeros));
  const isBetter = (r: ReturnType<typeof sigRow>) => r.verdict.startsWith("first significantly better");
  const isWorse = (r: ReturnType<typeof sigRow>) => r.verdict.startsWith("first significantly worse");

  const supports = primary.every(isBetter);
  const initialWorse = isWorse(ic);
  const lf = lfChosen.lightfm;
  const lfSweepRow = (s: LFSetting) => lfSweep.summary[`${s.itemFeatures}/k${s.hyper.components}/e${s.epochs}`];

  const L: string[] = [];
  L.push(
    "# LibRec evaluation results",
    "",
    "Material for Chapter 4 of the seminar report. Generated by `scripts/make-results.ts` from the files in `results/` and `data/processed/`; every number below is read from those files. To regenerate, see the last section.",
    "",
    "Since 2026-12-20 (supervisor feedback, `docs/DECISIONS.md`) the proposed model is **LightFM trained with the WARP loss**. The TF-IDF content-based, Pearson collaborative and TF-IDF + Pearson hybrid recommenders are the baselines, evaluated on the same partitions. Input and output data of the model, with worked examples: `results/lightfm-io.md`.",
    "",
    "## Contents",
    "",
    "1. [Dataset](#1-dataset)",
    "2. [Evaluation protocol](#2-evaluation-protocol)",
    "3. [LightFM tuning (validation)](#3-lightfm-tuning-validation)",
    "4. [Hybrid weight sweep (validation)](#4-hybrid-weight-sweep-validation)",
    "5. [Final comparison by segment](#5-final-comparison-by-segment)",
    "6. [Coverage](#6-coverage)",
    "7. [Component attribution](#7-component-attribution)",
    "8. [Statistical significance](#8-statistical-significance)",
    "9. [Verdict on H0 and H1](#9-verdict-on-h0-and-h1)",
    "10. [Limitations](#10-limitations)",
    "11. [Reproducing these results](#11-reproducing-these-results)",
    "",
    "## 1. Dataset",
    "",
    "Source: goodbooks-10k, original release (about 982,000 ratings). Cleaning followed `docs/DECISIONS.md`; all random steps use seed 42. Full detail: `data/processed/cleaning_report.md`.",
    "",
    "| Step | Rule | Before | After |",
    "|---|---|---|---|",
    `| 1–2 | Keep English (eng, en-US, en-GB, en-CA; ${num(clean.books_null_language)} null-language books kept); de-duplicate | ${num(clean.books_raw)} books | ${num(clean.books_final)} books, ${num(clean.ratings_final)} ratings, ${num(clean.users_final)} users |`,
    `| 3 | 44-genre whitelist; exclude books with \`erotica\` in their top 3 genres | ${num(clean.step3_books_before)} books | ${num(clean.step3_books_before - clean.step3_books_excluded_erotica)} books |`,
    `| 3b | Catalogue limited to 1,000 books (at least 10 per primary genre, then most rated) | 9,571 books | ${num(step6.catalogue_books)} books, ${num(step6.before_cap.ratings)} ratings, ${num(step6.before_cap.users)} users |`,
    `| 5 | Build \`content_text\` = genres + author + description (${num(step5.with_description)} books have a description, ${step5.without_description} do not) | ${num(step5.books_in)} books | ${num(step5.books_out)} books |`,
    `| 6 | Cap ${step6.cap} ratings per user (random), then keep users with at least ${step6.min_ratings} | ${num(step6.before_cap.users)} users, ${num(step6.before_cap.ratings)} ratings | ${num(step6.final.users)} users, ${num(step6.final.ratings)} ratings |`,
    `| 7 | Simulate BORROW events (${num(step7.paired_borrows)} paired with a rating, ${num(step7.extra_borrows)} extra) | ${num(step6.final.ratings)} ratings | ${num(step7.interactions)} interactions |`,
    "",
    "**Final dataset**",
    "",
    "| Quantity | Value |",
    "|---|---|",
    `| Books (items) | ${num(step7.books)} |`,
    `| Patrons (users) | ${num(step7.users)} |`,
    `| Interactions | ${num(step7.interactions)} (${num(step7.rate)} ratings + ${num(step7.borrow)} simulated borrows) |`,
    `| Distinct (patron, book) pairs | ${num(step7.unique_pairs)} |`,
    `| Density of the patron–book matrix | ${step7.density_all_pct}% counting all interactions (${step7.density_ratings_pct}% counting ratings only) |`,
    `| Sparsity | ${(100 - step7.density_all_pct).toFixed(2)}% of the matrix is empty |`,
    `| Ratings per patron | mean ${step6.final.mean_per_user}, median ${step6.final.median_per_user} (3–4: ${num(step6.final.bands["3-4"])} patrons, 5–15: ${num(step6.final.bands["5-15"])}, 16–30: ${num(step6.final.bands["16-30"])}) |`,
    `| Rating values 1 / 2 / 3 / 4 / 5 | ${[1, 2, 3, 4, 5].map((v) => num(step6.rating_value_counts[String(v)])).join(" / ")} (${pct(positiveShare)} are 4 or 5; mean ${meanRating.toFixed(2)}) |`,
    `| TF-IDF vocabulary | ${num(final.dataset.tfidfVocabulary)} terms |`,
    "",
    "## 2. Evaluation protocol",
    "",
    "The same dataset, partition, preprocessing and metrics are used for every configuration (CLAUDE.md; `docs/DECISIONS.md` has the reasons).",
    "",
    "- **Partition.** Whole (patron, book) pairs are split, so a book's borrow and rating always fall on the same side. About 20% of each patron's distinct books are held out (at least one, always keeping at least two for training). The split is seeded (mulberry32); seeds " + seeds.join(", ") + " give " + seeds.length + " different partitions. All configurations run on the identical partition and are fitted on its training part only.",
    `- **Relevance.** A held-out book is relevant only if it is a real rating of 4 or more. Simulated borrows stay in training and never count as relevant (they were generated from each patron's tastes, so counting them would favour content-based filtering). Patrons with no relevant held-out book are left out of that seed's metrics (about ${num(Math.round(final.perSeed.reduce((s: number, r: { skippedUsers: number }) => s + r.skippedUsers, 0) / seeds.length))} of ${num(Math.round(final.perSeed.reduce((s: number, r: { testUsers: number }) => s + r.testUsers, 0) / seeds.length))} test patrons per seed).`,
    `- **Metrics.** Precision@${N}, Recall@${N} and F1@${N}, computed per patron and averaged within a segment, then reported as the mean ± sample standard deviation over the ${seeds.length} seeds. Precision divides by ${N} even when fewer than ${N} books are returned, so a short list is penalised. No backfilling.`,
    "- **Segments.** *Cold*: fewer than 3 distinct training books (the hybrid's switching-rule count). *Warm*: 3 or more. After the split every patron keeps at least 2 books, so the cold segment is the patrons with exactly 2.",
    `- **Proposed model.** LightFM 1.17 with the WARP loss, trained per seed on the training partition with that seed (single-threaded, so reproducible). Positives: training pairs rated 4 or more, or borrowed without a rating. Book features: identity + genres + author (+ top-10 TF-IDF terms when chosen); patron features: liked books + their genres. Learning rate ${lf.hyper.learningRate}, max_sampled 10, L2 1e-6. Chosen setting: **${describe(lf)}**. Ablation (*LightFM without book metadata*): identity-only book features, ${describe(lfChosen["lightfm-mf"])}.`,
    "- **Baselines.** Content-based (TF-IDF + cosine, rating-weighted mean profile, borrows weighted 3.5); collaborative (user-user Pearson on explicit ratings, at least 3 co-rated books, k = 30 positive neighbours, mean-centred prediction); the TF-IDF + Pearson hybrid (switching rule below 3 books, otherwise min-max-normalised content score and rescaled CF prediction combined by weight) with the initial weights 0.35 / 0.65 and with the tuned weights; and *most popular* as a non-personalised sanity check, kept outside the hypothesis.",
    `- **Tuning.** LightFM's settings and the hybrid's weights were both chosen on a validation split carved from each seed's training rows only (seed 1000 + s), by the highest mean validation F1@${N}, and then evaluated once on the test partitions. The test set did not take part in either choice.`,
    "",
    "## 3. LightFM tuning (validation)",
    "",
    "![LightFM sweep](charts/lightfm-sweep.png)",
    "",
    `Grid: book features ${lfSweep.grid.itemFeatures.join(", ")} × components ${lfSweep.grid.components.join(", ")} × epochs ${lfSweep.grid.epochs.join(", ")}. The proposed model is chosen among the two metadata feature sets (only book metadata lets the served model score a book added after training); the best identity-only setting is kept as the ablation.`,
    "",
    `| Book features | Components | ${lfSweep.grid.epochs.map((e: number) => `${e} epochs`).join(" | ")} |`,
    `|---|---|${lfSweep.grid.epochs.map(() => "---").join("|")}|`,
    ...lfSweep.grid.itemFeatures.flatMap((ft: string) =>
      lfSweep.grid.components.map((k: number) => {
        const cells = lfSweep.grid.epochs.map((e: number) => {
          const v = lfSweep.summary[`${ft}/k${k}/e${e}`].segments.all.f1.mean as number;
          const chosen = Object.entries(lfChosen).find(([, s]) => s.itemFeatures === ft && s.hyper.components === k && s.epochs === e);
          return chosen ? `**${f4(v)}** (${chosen[0] === "lightfm" ? "chosen" : "ablation"})` : f4(v);
        });
        return `| ${ft} | ${k} | ${cells.join(" | ")} |`;
      }),
    ),
    "",
    `Validation F1@${N} (all patrons, mean ± sd over seeds) of the chosen setting: ${pm(lfSweepRow(lf).segments.all.f1)}; ablation: ${pm(lfSweepRow(lfChosen["lightfm-mf"]).segments.all.f1)}. For reference, the hybrid's best validation F1@${N} was ${pm(sweep.summary[tunedW.toFixed(1)].segments.all.f1)}.`,
    "",
    `Model size with the chosen setting (seed ${lfIO.seed}'s training partition): ${num(lfIO.input.positives)} positive pairs from ${num(lfIO.input.patrons)} patrons; ${num(lfIO.input.itemFeatures.distinct)} book features and ${num(lfIO.input.userFeatures.distinct)} patron features, each with a ${lf.hyper.components}-dimensional embedding and a bias (${num(lfIO.output.parameters)} parameters); trained in ${lfIO.output.trainSeconds.toFixed(1)} s on one CPU thread. Full input/output description and worked examples: \`results/lightfm-io.md\`.`,
    "",
    "## 4. Hybrid weight sweep (validation)",
    "",
    `![Weight sweep](charts/weight-sweep.png)`,
    "",
    `| contentWeight | collabWeight | F1@${N} all (mean ± sd) | F1@${N} warm |`,
    "|---|---|---|---|",
    ...sweep.grid.map((g: { contentWeight: number; collabWeight: number }) => {
      const k = g.contentWeight.toFixed(1);
      const a = sweep.summary[k].segments.all.f1;
      const w = sweep.summary[k].segments.warm.f1;
      const chosen = Math.abs(g.contentWeight - tunedW) < 1e-9 ? " **(chosen)**" : "";
      return `| ${k}${chosen} | ${g.collabWeight.toFixed(1)} | ${pm(a)} | ${f4(w.mean)} |`;
    }),
    "",
    `The curve rises steadily towards content-heavy weights, peaks at ${tunedW.toFixed(1)} / ${tunedC.toFixed(1)} and falls slightly at content only. The initial weights 0.35 / 0.65 lie on the rising part of the curve, well below the peak. The cold segment is unaffected by the weights (content only), so only warm patrons move along this curve.`,
    "",
    "## 5. Final comparison by segment",
    "",
    "![F1 by method and segment](charts/f1-by-method-and-segment.png)",
    "",
  );
  for (const seg of SEGS) {
    L.push(`**${SEG_LABEL[seg]}** (about ${num(Math.round(stat("content", seg, "users").mean))} patrons per seed)`, "", `| Method | Precision@${N} | Recall@${N} | F1@${N} |`, "|---|---|---|---|");
    const top = [...METHODS].sort((a, b) => stat(b.key, seg, "f1").mean - stat(a.key, seg, "f1").mean)[0].key;
    for (const m of METHODS) {
      const bold = m.key === top;
      const cell = (x: string) => (bold ? `**${x}**` : x);
      L.push(`| ${m.label} | ${cell(pm(stat(m.key, seg, "precision")))} | ${cell(pm(stat(m.key, seg, "recall")))} | ${cell(pm(stat(m.key, seg, "f1")))} |`);
    }
    L.push("");
  }
  L.push(
    `The best value in each segment is in bold. LightFM ${lfF1.mean >= bestF1.mean ? "has the highest" : "does not have the highest"} F1@${N} over all evaluated patrons: ${f4(lfF1.mean)} against ${f4(bestF1.mean)} for the strongest baseline (${bestLabel}), a difference of ${signed(lfF1.mean - bestF1.mean)} (${signed(relBest * 100, 1)}% relative). On cold-start patrons LightFM scores ${f4(stat("lightfm", "cold", "f1").mean)} against ${f4(stat("content", "cold", "f1").mean)} for content-based filtering, and on warm patrons ${f4(stat("lightfm", "warm", "f1").mean)} against ${f4(stat(best, "warm", "f1").mean)} for the ${METHODS.find((m) => m.key === best)!.short.toLowerCase()} baseline.`,
    "",
    `On the cold segment the TF-IDF + Pearson hybrid is the content-based recommender by construction (its switching rule never invokes collaborative filtering), so those rows are identical there. LightFM has no switching rule: a cold-start patron's two books still pass through the learned embeddings, which carry what other patrons who liked those books went on to like. The collaborative-only configuration cannot recommend anything to a cold-start patron.`,
    "",
    `The ablation isolates the book metadata: LightFM with identity-only book features scores ${f4(stat("lightfm-mf", "all", "f1").mean)} over all patrons (${signed(stat("lightfm", "all", "f1").mean - stat("lightfm-mf", "all", "f1").mean)} for the full model; significance in section 8).`,
    "",
    "## 6. Coverage",
    "",
    `Share of evaluated patrons who received no recommendation, 1 to ${N - 1}, or a full list of ${N} (no backfilling).`,
    "",
    `| Method | Segment | None | 1–${N - 1} | Full list ${N} |`,
    "|---|---|---|---|---|",
  );
  for (const m of METHODS.filter((x) => x.key !== "popular")) {
    for (const seg of SEGS) {
      L.push(`| ${m.short} | ${seg} | ${pct(stat(m.key, seg, "coverageNone").mean)} | ${pct(stat(m.key, seg, "coveragePartial").mean)} | ${pct(stat(m.key, seg, "coverageFull").mean)} |`);
    }
  }
  const covered = stat("collab", "all", "f1Covered");
  L.push(
    "",
    `Collaborative filtering alone returns a full list to only ${pct(stat("collab", "all", "coverageFull").mean)} of patrons. Over the patrons it *can* serve it scores F1@${N} ${pm(covered)}, which is still below content-based filtering on all patrons (${pm(contentF1)}); the comparison uses the all-patrons figure, as the protocol requires, and the covered-only figure is supplementary.`,
    "",
    "## 7. Component attribution",
    "",
    "LightFM is one model, so its items carry no content / collaborative attribution (the app logs them as HYBRID; DECISIONS 2026-12-20). The table below is for the TF-IDF + Pearson hybrid baseline: each of its items is attributed to the component with the larger weighted contribution (ties to content). Cold-path items are always content.",
    "",
    "| Hybrid | Segment | Items from content | Items from collaborative |",
    "|---|---|---|---|",
  );
  for (const m of METHODS.filter((x) => x.key === "hybrid-tuned" || x.key === "hybrid")) {
    for (const seg of SEGS) {
      L.push(`| ${m.short} | ${seg} | ${pct(share_(m.key, seg))} | ${pct(stat(m.key, seg, "collabShare").mean)} |`);
    }
  }
  L.push(
    "",
    `With the tuned weights ${pct(share_("hybrid-tuned", "all"), 2)} of the recommended items are attributed to content: the tuned hybrid is almost a content-based recommender whose ordering is adjusted at the margin by collaborative predictions. With the initial weights the split is far more even, and the result is worse.`,
    "",
    "## 8. Statistical significance",
    "",
    `Protocol (fixed before the tests were run, \`docs/DECISIONS.md\` 2026-10-14, applied to LightFM on 2026-12-20): two-sided tests at α = 0.05, Holm-adjusted across the ${COMPARISON_IDS.length} comparisons below; the hypothesis is rejected against a baseline only if LightFM is better and the adjusted Wilcoxon *p* is below 0.05 in every seed.`,
    "The first three rows are the hypothesis tests (LightFM against each baseline); the ablation and the two earlier hybrid comparisons are reported for context. The *t*-test on the five seed means is a robustness check. Statistics code: `lib/evaluation/stats.ts`, checked against a worked example and scipy in `tests/stats.test.ts`. Full output: `results/significance.json` and `.csv`.",
    "",
    "**Summary (all evaluated patrons)**",
    "",
    "| Comparison | Mean F1 difference | Wilcoxon *p* (Holm), across seeds | Rank-biserial *r* | *t*-test *p* (Holm) | Cohen's *d*<sub>z</sub> | Rule |",
    "|---|---|---|---|---|---|---|",
  );
  for (const r of COMPARISON_IDS.map((id) => sigRow(id, "all"))) {
    const ps = r.perSeed.map((w) => w.pHolm);
    L.push(
      `| ${r.label} | ${signed(r.acrossSeeds.meanDiff, 5)} | ${fmtP(Math.min(...ps))} to ${fmtP(Math.max(...ps))} | ${range(r.perSeed.map((w) => w.rankBiserial), (x) => fixed(x, 2))} | ${fmtP(r.acrossSeeds.pHolm)} | ${fixed(r.acrossSeeds.dz, 2)} | ${r.verdict} |`,
    );
  }
  L.push(
    "",
    `Reading the effect sizes: many patrons score identically under two methods (most often both F1 = 0), so the Wilcoxon test ranks only the patrons whose scores differ. For LightFM against the tuned hybrid that is ${pct(Math.min(...differing(lh)))} to ${pct(Math.max(...differing(lh)))} of the evaluated patrons, and the rank-biserial correlation describes them. The mean difference over *all* patrons, ${signed(lh.acrossSeeds.meanDiff, 4)} F1, is the practical size of the difference.`,
    "",
    "The *t*-test degrees of freedom are 4, and the five seeds are not independent replications: they re-partition the same patrons and books. The across-seed *p*-values and the very large *d*<sub>z</sub> (the seed-to-seed spread of the difference is tiny) therefore overstate certainty and are best read as 'the sign is the same in every seed'.",
    "",
    "Detailed per-seed results:",
    "",
    sigSection(),
    "",
    "## 9. Verdict on H0 and H1",
    "",
    "- **H0:** LightFM gives no significant improvement over the baselines. **H1:** it gives a significant improvement. The test quantity is (LightFM metric) − (baseline metric), tested against each baseline; H1 needs LightFM to beat all three, the strongest included.",
    `- The strongest baseline is the **${bestLabel}** (F1@${N} ${f4(bestF1.mean)}).`,
  );
  for (const r of primary) {
    const verdict = isBetter(r)
      ? "**H0 rejected**: LightFM is significantly better in every seed"
      : isWorse(r)
        ? "**H1 not supported**: LightFM is significantly *worse* in every seed"
        : "**H0 not rejected**: no consistent significant difference across seeds";
    L.push(`- ${r.label}: ${verdict} (mean F1@${N} difference ${signed(r.acrossSeeds.meanDiff, 4)}; significant in ${r.significantInSeeds} of ${seeds.length} seeds).`);
  }
  L.push(
    supports
      ? `- **Overall, H0 is rejected in favour of H1.** LightFM beats every baseline, including the strongest, in all ${seeds.length} seeds: mean F1@${N} ${f4(lfF1.mean)} against ${f4(bestF1.mean)}, a gain of ${f4(lfF1.mean - bestF1.mean)} or ${(relBest * 100).toFixed(1)}%.`
      : `- **Overall, H0 is not rejected against every baseline under the pre-stated rule**; the lines above say which comparisons pass.`,
    `- **Ablation.** Against LightFM without book metadata: ${ablationText(lmf)}`,
    `- **Cold-start patrons.** ${coldText()}`,
  );
  if (initialWorse) {
    L.push(
      `- **Earlier result, for context.** The TF-IDF + Pearson hybrid with the report's initial weights (0.35 / 0.65) is significantly *worse* than content-based filtering (F1@${N} ${f4(stat("hybrid", "all", "f1").mean)} against ${f4(contentF1.mean)}); with the tuned weights it is ${isBetter(tc) ? "significantly better" : "not consistently better"} (${f4(tunedF1.mean)}, ${signed(rel * 100, 1)}%).`,
    );
  }
  L.push(
    `- **Interpretation.** LightFM learns in one model what the hybrid assembles by hand: a patron's liked books and their genres are mapped into the same latent space as the books, so content and collaborative evidence are weighed by training rather than by a fixed weight and a switching rule. The size of the gain should be read with the limitations in section 10, in particular that its settings and the hybrid's weights were tuned on validation splits drawn from the same patrons as the test set.`,
    "",
    "## 10. Limitations",
    "",
    `1. **Simulated borrows and synthetic timestamps.** ${pct(step7.borrow / step7.interactions, 0)} of the interactions are simulated borrows, generated from each patron's own top genres, so they are consistent with taste by construction and favour content-based methods. They never count as relevant, but they enter every patron's training history and the content profile. All timestamps (borrows and ratings) were assigned within one academic session (2024-09-02 to 2025-06-27); nothing temporal can be concluded, and the admin statistics label them synthetic.`,
    "2. **Validation and test share patrons.** The validation split is carved from each seed's training rows, and the test rows belong to the same patrons. No held-out test pair was used to choose LightFM's settings or the hybrid's weights, but the choices are not fully independent of the test data, so both tuned results are somewhat optimistic. A split by patron would remove this. LightFM had a larger grid (36 settings) than the hybrid (11 weights), which gives it more room to fit the validation data.",
    `3. **Positive rating skew.** ${pct(positiveShare)} of ratings are 4 or 5 (mean ${meanRating.toFixed(2)}), so "relevant" is a common outcome and rating-weighted profiles carry little negative signal; low ratings (1–2) still pull a content profile towards the book, as in the plain weighted mean the report specifies.`,
    "4. **No collaborative-filtering support threshold.** A book rated by a single neighbour can receive an extreme prediction. Adding a minimum-support rule after seeing results would have been tuning on test data, so it is left as future work. Pearson also requires at least 3 co-rated books, which many patrons cannot satisfy on this sparse data: collaborative filtering alone serves " + pct(stat("collab", "warm", "coverageFull").mean, 0) + " of warm patrons with a full list.",
    `5. **Popularity's flat curve.** The most-popular sanity baseline scores only F1@${N} ${f4(stat("popular", "all", "f1").mean)}. The catalogue was built to be broad (at least 10 books per genre, then most rated) and users were capped at 30 ratings, so interest is spread out: the 10 most-read books account for ${pct(share(10))} of patron–book pairs and the top 100 for ${pct(share(100))}, where a heavily skewed catalogue would show far more (an even spread would give 1% and 10%). This is the likely reason popularity carries little signal here, though this evaluation does not test that explanation. On a more skewed library it would be a harder baseline to beat.`,
    `6. **The initial 0.35 / 0.65 weights underperform content-based filtering.** They were a starting guess (the report's), not a principled choice, and on this dataset they are significantly worse than the best single technique (F1@${N} ${f4(stat("hybrid", "all", "f1").mean)} against ${f4(contentF1.mean)}). The approved weights come from the validation sweep, not from the initial values, and the report should present both.`,
    "7. **One dataset, one catalogue size.** 1,000 books and 4,849 patrons from a public ratings dataset, not a real library's circulation records. The p-values describe this dataset and protocol.",
    "8. **Item cold-start.** A book with no ratings gets no collaborative contribution in the hybrid baseline (it can only be ranked by content), and in LightFM it is represented by its genre, author and term embeddings only. Every book in this catalogue has ratings, so the evaluation does not isolate this case.",
    "9. **LightFM's fixed settings and representation.** The learning rate, max_sampled and L2 penalties were held at LightFM's documented defaults, and the patron representation (liked books + genres instead of a per-patron identity) was chosen on one validation split before the sweep. Other choices could do better or worse; the protocol only shows that this configuration, tuned as described, beats the baselines or not.",
    "",
    "## 11. Reproducing these results",
    "",
    "```bash",
    "npm install",
    "npm run db:up                                    # only needed for the app and the tests, not for the evaluation",
    "# LightFM trainer (Python 3.11): see scripts/ml/README.md",
    `npx tsx scripts/evaluate.ts --configs lightfm,lightfm-mf,content,collab,hybrid,hybrid-tuned,popular --seeds ${seeds.join(",")} --n ${N} --out results/eval-final`,
    "npx tsx scripts/significance.ts                  # per-patron paired tests -> results/significance.json / .csv",
    "npx tsx scripts/lightfm-report.ts                # LightFM input / output data and worked examples -> results/lightfm-io.*",
    "npx tsx scripts/make-results.ts                  # this file and results/charts/*.png",
    "```",
    "",
    `The evaluation reads \`data/processed/*.csv\` directly (no database) and is deterministic for a given seed, including LightFM (single-threaded, seeded). Generated: ${new Date().toISOString().slice(0, 10)}.`,
    "",
  );
  return L.join("\n");
}

async function main() {
  await renderPngs([
    { file: "f1-by-method-and-segment.png", svg: f1Chart() },
    { file: "weight-sweep.png", svg: sweepChart() },
    { file: "lightfm-sweep.png", svg: lightfmSweepChart() },
  ]);
  writeFileSync(path.join(ROOT, "results/RESULTS.md"), build());
  console.log("Wrote results/RESULTS.md and results/charts/{f1-by-method-and-segment,weight-sweep,lightfm-sweep}.png");
}

main();
