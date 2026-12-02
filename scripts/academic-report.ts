/**
 * Item cold-start check for the academic shelf (writes results/academic-shelf.json; the write-up is docs/ACADEMIC_SHELF.md).
 *   DATABASE_URL=... npx tsx scripts/academic-report.ts
 * Needs the seeded database with the academic books and their features (npm run db:seed-academic, npm run db:features).
 * It writes nothing to the database: shelves are computed with `log: false`.
 *
 * Part A, "More like this": for each academic book, its top-10 neighbours by TF-IDF cosine. A neighbour is a subject
 * match if it shares ANY subject with the book. Two variants: the app's own list (neighbours from the whole catalogue,
 * so goodbooks books can appear and never match) and an academic-only list (same pool as the baseline). The random
 * baseline is empirical: 1,000 random draws of 10 academic books per book, same any-shared-subject rule.
 * Part B: how often a goodbooks patron's shelf now includes academic books, and three worked examples.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { mulberry32 } from "@/lib/evaluation/random";
import { reasonText } from "@/lib/reason";
import { prisma } from "@/server/db";
import { getShelf, loadHistory } from "@/server/services/recommendations";
import { getSnapshot } from "@/server/services/recommender-cache";

process.loadEnvFile?.(".env");

const N = 10;
const DRAWS = 1000;
const BASELINE_SEED = 2026;
const PATRON_SEED = 42;
const PATRON_SAMPLE = 400;
const ROOT = path.resolve(__dirname, "..");

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(xs.length, 1);
const sd = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(xs.length - 1, 1));
};

/** n distinct picks from `pool` without `exclude`, via a partial Fisher-Yates shuffle on a scratch copy. */
function draw(pool: number[], exclude: number, n: number, rand: () => number): number[] {
  const arr = pool.filter((id) => id !== exclude);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(rand() * (arr.length - i));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, n);
}

async function main() {
  const s = await getSnapshot();
  const academicRows = await prisma.book.findMany({ where: { source: "academic" }, select: { id: true, genres: true }, orderBy: { id: "asc" } });
  if (academicRows.length === 0) throw new Error("no academic books in the database; run npm run db:seed-academic and npm run db:features");
  const subjectsOf = new Map(academicRows.map((b) => [b.id, b.genres]));
  const academicIds = academicRows.map((b) => b.id);
  const allIds = [...s.books.keys()].sort((a, b) => a - b);
  const subjects = [...new Set(academicRows.flatMap((b) => b.genres))].sort();

  // ---- Part A ----
  const rand = mulberry32(BASELINE_SEED);
  type PerBook = { id: number; title: string; subjects: string[]; app: number; appAcademic: number; academicOnly: number; baselineAcademic: number; baselineAll: number };
  const per: PerBook[] = academicRows.map((b) => {
    /** Share of `ids` (out of N) that are academic and share any subject with this book; goodbooks books never match. */
    const matchShare = (ids: number[]) =>
      ids.filter((id) => subjectsOf.get(id)?.some((x) => b.genres.includes(x))).length / N;
    const full = s.content.similarTo(b.id, N).map((r) => r.bookId);
    const academicOnly = s.content.similarTo(b.id, allIds.length).map((r) => r.bookId).filter((id) => subjectsOf.has(id)).slice(0, N);
    const baseline = (pool: number[]) => {
      let total = 0;
      for (let d = 0; d < DRAWS; d++) total += matchShare(draw(pool, b.id, N, rand));
      return total / DRAWS;
    };
    return {
      id: b.id,
      title: s.books.get(b.id)!.title,
      subjects: b.genres,
      app: matchShare(full),
      appAcademic: full.filter((id) => subjectsOf.has(id)).length / N,
      academicOnly: matchShare(academicOnly),
      baselineAcademic: baseline(academicIds),
      baselineAll: baseline(allIds),
    };
  });

  const summarise = (books: PerBook[]) => ({
    books: books.length,
    app: mean(books.map((b) => b.app)),
    appSd: sd(books.map((b) => b.app)),
    appAcademicShare: mean(books.map((b) => b.appAcademic)),
    academicOnly: mean(books.map((b) => b.academicOnly)),
    baselineAcademic: mean(books.map((b) => b.baselineAcademic)),
    baselineAll: mean(books.map((b) => b.baselineAll)),
  });
  const bySubject = Object.fromEntries(subjects.map((sub) => [sub, summarise(per.filter((b) => b.subjects.includes(sub)))]));
  const overall = summarise(per);

  // ---- Part B ----
  const users = await prisma.user.findMany({ where: { role: "PATRON", email: { endsWith: "@librec.test" } }, select: { id: true }, orderBy: { id: "asc" } });
  const sample = draw(users.map((u) => u.id), -1, Math.min(PATRON_SAMPLE, users.length), mulberry32(PATRON_SEED));
  type Served = { rank: number; bookId: number; title: string; academic: boolean; subjects: string[]; slip: string; source: string };
  type Patron = { userId: number; path: string; basedOn: number; academicCount: number; items: Served[] };
  const patrons: Patron[] = [];
  for (const userId of sample) {
    const shelf = await getShelf(userId, [], N, { log: false });
    if (shelf.kind !== "ready") continue;
    const items = shelf.items.map((i) => ({
      rank: i.rank, bookId: i.book.id, title: i.book.title, academic: subjectsOf.has(i.book.id),
      subjects: i.book.genres, slip: reasonText(i.reason, i.alsoRated), source: i.source,
    }));
    patrons.push({ userId, path: shelf.path, basedOn: shelf.basedOn, academicCount: items.filter((i) => i.academic).length, items });
  }
  const pathStats = (ps: Patron[]) => ({
    patrons: ps.length,
    withAcademic: ps.filter((p) => p.academicCount > 0).length,
    shareWithAcademic: ps.filter((p) => p.academicCount > 0).length / Math.max(ps.length, 1),
    academicSlotShare: mean(ps.map((p) => p.academicCount / N)),
  });
  const shelves = {
    all: pathStats(patrons),
    "content-only": pathStats(patrons.filter((p) => p.path === "content-only")),
    weighted: pathStats(patrons.filter((p) => p.path === "weighted")),
  };

  // Three examples: one content-only if there is one, then weighted patrons whose academic subjects differ.
  const withAcademic = patrons.filter((p) => p.academicCount > 0);
  const subjectsIn = (p: Patron) => new Set(p.items.filter((i) => i.academic).flatMap((i) => i.subjects));
  const picked: Patron[] = [];
  const cold = withAcademic.find((p) => p.path === "content-only");
  if (cold) picked.push(cold);
  for (const p of withAcademic.filter((x) => x.path === "weighted" && x.basedOn >= 8)) {
    if (picked.length === 3) break;
    const used = new Set(picked.flatMap((x) => [...subjectsIn(x)]));
    if ([...subjectsIn(p)].some((x) => !used.has(x))) picked.push(p);
  }
  for (const p of withAcademic) if (picked.length < 3 && !picked.includes(p)) picked.push(p);
  const examples = [];
  for (const p of picked) {
    const history = await loadHistory(p.userId);
    const topRated = history
      .filter((h) => h.ratingValue != null)
      .sort((a, b) => b.ratingValue! - a.ratingValue! || a.bookId - b.bookId)
      .slice(0, 5)
      .map((h) => `${s.books.get(h.bookId)?.title} (${h.ratingValue}★)`);
    examples.push({ ...p, topRated });
  }

  // The two paths a new patron takes. Dataset patrons all have >= 3 ratings, so neither shows up in the sample above.
  const describe = async (userId: number, genres: string[]) => {
    const shelf = await getShelf(userId, genres, N, { log: false });
    if (shelf.kind !== "ready") return null;
    return {
      path: shelf.path,
      basedOn: shelf.basedOn,
      picked: shelf.genres,
      items: shelf.items.map((i) => ({
        rank: i.rank, title: i.book.title, academic: subjectsOf.has(i.book.id), slip: reasonText(i.reason, i.alsoRated), source: i.source,
      })),
    };
  };
  const demoCold = await prisma.user.findUnique({ where: { email: "cold@librec.demo" }, select: { id: true } });
  const noHistory = await prisma.user.findFirst({ where: { role: "ADMIN", interactions: { none: {} } }, select: { id: true } });
  const newPatrons = {
    contentOnlyDemo: demoCold ? await describe(demoCold.id, []) : null,
    onboardingPicks: noHistory ? await describe(noHistory.id, ["computer-science", "statistics"]) : null,
  };

  const out = {
    generatedAt: new Date().toISOString(),
    n: N,
    matchRule: "a neighbour is a match if it shares any academic subject with the query book; goodbooks books never match",
    baseline: { draws: DRAWS, seed: BASELINE_SEED, pools: "academicOnly: the other academic books; allCatalogue: the whole catalogue (excluding the query)" },
    catalogue: { books: allIds.length, academic: academicIds.length, dataset: allIds.length - academicIds.length },
    partA: { overall, bySubject },
    partB: { seed: PATRON_SEED, sampled: sample.length, shelves, examples, newPatrons },
  };
  mkdirSync(path.join(ROOT, "results"), { recursive: true });
  writeFileSync(path.join(ROOT, "results/academic-shelf.json"), JSON.stringify(out, null, 2) + "\n");

  const f = (x: number) => (x * 100).toFixed(1) + "%";
  console.log(`Part A (N=${N}, ${DRAWS} draws, seed ${BASELINE_SEED})`);
  console.log("subject                  books  app list  (academic share)  academic-only  baseline(academic pool)  baseline(all catalogue)");
  for (const [sub, r] of [...Object.entries(bySubject), ["OVERALL", overall] as const]) {
    console.log(`${sub.padEnd(24)} ${String(r.books).padStart(5)}  ${f(r.app).padStart(8)}  ${f(r.appAcademicShare).padStart(16)}  ${f(r.academicOnly).padStart(13)}  ${f(r.baselineAcademic).padStart(23)}  ${f(r.baselineAll).padStart(23)}`);
  }
  console.log(`\nPart B: ${sample.length} sampled patrons (seed ${PATRON_SEED})`, JSON.stringify(shelves));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
