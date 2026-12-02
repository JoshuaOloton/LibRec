// Add the academic shelf (data/academic/academic_books.csv) to an existing database. No interactions are created.
// Usage: npx tsx prisma/seed-academic.ts [--reset] [--dry-run]
//   --reset    delete every book with source = 'academic' first (their features and logs cascade), then reseed
//   --dry-run  parse and validate the CSV, print counts, touch no database
// Without --reset it is safe to rerun: books whose id already exists are skipped. Run `npm run db:features` afterwards
// so the new books get a TF-IDF vector (it refits the vocabulary over the whole catalogue).
import { loadAcademicBooks, loadBooks } from "./demo-data";

process.loadEnvFile?.(".env");

async function main() {
  const reset = process.argv.includes("--reset");
  const dryRun = process.argv.includes("--dry-run");

  const academic = loadAcademicBooks();
  if (academic.length === 0) throw new Error("data/academic/academic_books.csv is missing or empty (see README, 'Data')");
  const datasetIds = new Set(loadBooks().map((b) => b.id));
  const clash = academic.filter((b) => datasetIds.has(b.id));
  if (clash.length) throw new Error(`academic ids collide with dataset ids: ${clash.slice(0, 5).map((b) => b.id)}`);
  console.log(`CSV: ${academic.length} academic books, ids ${academic[0].id}..${academic[academic.length - 1].id}`);
  if (dryRun) return console.log("dry run: no database touched");

  const { prisma } = await import("../server/db");
  try {
    if (reset) {
      const { count } = await prisma.book.deleteMany({ where: { source: "academic" } });
      console.log(`reset: deleted ${count} academic books`);
    }
    const { count } = await prisma.book.createMany({ data: academic, skipDuplicates: true });
    // Explicit ids were inserted, so move the sequence past them (an admin-added book must not collide).
    await prisma.$executeRaw`SELECT setval(pg_get_serial_sequence('books', 'book_id'), (SELECT MAX(book_id) FROM books))`;
    const [dataset, acad, withoutFeature] = await Promise.all([
      prisma.book.count({ where: { source: "dataset" } }),
      prisma.book.count({ where: { source: "academic" } }),
      prisma.book.count({ where: { feature: null } }),
    ]);
    console.log(`inserted ${count} (${academic.length - count} already present). books: ${dataset} dataset + ${acad} academic`);
    console.log(`${withoutFeature} books have no book_features row${withoutFeature ? "; run npm run db:features" : ""}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
