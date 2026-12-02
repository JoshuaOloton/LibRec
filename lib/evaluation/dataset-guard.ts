import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";

/**
 * The academic shelf (source = "academic", data/academic/academic_books.csv) has no interactions and must never be fitted
 * or scored by the evaluation: TF-IDF would change (a different vocabulary and IDF) and so would the candidate pool,
 * and the benchmark would no longer be the one in results/. The harness reads data/processed/*.csv only, so this is a
 * tripwire: it throws if an academic book id ever shows up in the books or interactions it was given.
 */
export function assertDatasetOnly(
  bookIds: Iterable<number>,
  interactionBookIds: Iterable<number>,
  academicIds: ReadonlySet<number>,
): void {
  if (academicIds.size === 0) return;
  for (const [what, ids] of [["books", bookIds], ["interactions", interactionBookIds]] as const) {
    for (const id of ids) {
      if (academicIds.has(id)) throw new Error(`evaluation input contains academic book ${id} (in ${what}); it must be dataset-only`);
    }
  }
}

/** Ids of the academic shelf under `root`, or an empty set when it has not been built. */
export function loadAcademicIds(root: string): Set<number> {
  const file = path.join(root, "data/academic/academic_books.csv");
  if (!existsSync(file)) return new Set();
  const rows: { book_id: string }[] = parse(readFileSync(file), { columns: true, skip_empty_lines: true });
  return new Set(rows.map((r) => Number(r.book_id)));
}
