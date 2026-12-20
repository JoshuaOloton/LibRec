import { existsSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { buildContentText } from "@/lib/content-text";
import { DEFAULT_HYPERPARAMETERS } from "@/lib/recommender/lightfm";
import { reasonText } from "@/lib/reason";
import { prisma } from "@/server/db";
import { regenerateAllFeatures } from "@/server/services/features";
import { recordBorrow, recordRating } from "@/server/services/interactions";
import { trainAndStoreLightFM } from "@/server/services/lightfm-model";
import { getShelf } from "@/server/services/recommendations";
import { getSnapshot, invalidateRecommenderCache } from "@/server/services/recommender-cache";
import { PYTHON, trainLightFM } from "@/scripts/ml/lightfm-train";
import { createPatron, resetDb, seedFixtureBooks } from "./helpers";

// The served model (DECISIONS 2026-12-20): once trained_models has a row, LightFM serves the shelf, logs HYBRID and
// gives every item a reason taken from the model. Without a row the hybrid serves (tests/tc11-recommendations.test.ts).

type Book = Awaited<ReturnType<typeof seedFixtureBooks>>[number];
let books: Book[];

const SETTING = { itemFeatures: "metadata" as const, hyper: { ...DEFAULT_HYPERPARAMETERS, components: 8 }, epochs: 20 };

/** Eight patrons with overlapping tastes, then a trained and stored model. */
async function trainOnFixture() {
  for (let p = 0; p < 8; p++) {
    const id = (await createPatron(`r${p}@example.com`)).id;
    const fantasy = p % 2 === 0;
    await recordRating(id, books[fantasy ? 0 : 2].id, 5);
    await recordRating(id, books[fantasy ? 1 : 4].id, 4);
    await recordRating(id, books[5].id, p < 4 ? 5 : 2);
    if (p % 3 === 0) await recordBorrow(id, books[3].id);
  }
  await trainAndStoreLightFM(prisma, SETTING, 1, trainLightFM, "test");
  invalidateRecommenderCache();
}

beforeEach(async () => {
  await resetDb();
  books = await seedFixtureBooks();
});

describe.skipIf(!existsSync(PYTHON))("LightFM in the app", () => {
  it("serves the shelf from the stored model, logs HYBRID and explains every item", async () => {
    await trainOnFixture();
    const patron = (await createPatron("p@example.com")).id; // not in the training data
    await recordRating(patron, books[0].id, 5);
    await recordBorrow(patron, books[3].id);

    const shelf = await getShelf(patron);
    if (shelf.kind !== "ready") throw new Error("expected a shelf");
    expect(shelf.path).toBe("lightfm");
    expect(shelf.items.length).toBe(4); // 6 books minus the 2 the patron has
    expect(shelf.items.every((i) => i.source === "HYBRID")).toBe(true);
    expect(shelf.items.some((i) => i.book.id === books[0].id || i.book.id === books[3].id)).toBe(false);

    const rows = await prisma.recommendationLog.findMany({ where: { userId: patron }, orderBy: { rank: "asc" } });
    expect(rows.map((r) => r.sourceComponent)).toEqual(shelf.items.map(() => "HYBRID"));
    for (const item of shelf.items) {
      expect(reasonText(item.reason)).toMatch(
        /^(Because you rated The Dragon Keeper|Similar to Lagos Nights, which you borrowed|Matches your interest in .+)$/,
      );
    }
  });

  it("serves a brand-new patron from picked genres through the model", async () => {
    await trainOnFixture();
    const patron = (await createPatron("new@example.com")).id;
    const shelf = await getShelf(patron, ["science-fiction"]);
    if (shelf.kind !== "ready") throw new Error("expected a shelf");
    expect(shelf.path).toBe("genres");
    expect(shelf.items.map((i) => i.book.id).sort()).toEqual([books[2].id, books[4].id].sort());
    expect(shelf.items.every((i) => i.source === "HYBRID" && i.reason.kind === "interest")).toBe(true);
  });

  it("scores a book added after training from its features", async () => {
    await trainOnFixture();
    const added = await prisma.book.create({
      data: {
        title: "Dragon Harbour",
        author: "Chinedu Eze",
        genres: ["fantasy"],
        description: "Sea dragons return to the harbour.",
        contentText: buildContentText({ author: "Chinedu Eze", genres: ["fantasy"], description: "Sea dragons return to the harbour." }),
      },
    });
    await regenerateAllFeatures(prisma);
    invalidateRecommenderCache();
    const s = await getSnapshot();
    const scores = s.lightfm!.score([{ bookId: books[0].id, ratingValue: 5 }]);
    expect(scores.has(added.id)).toBe(true);
    expect(Number.isFinite(scores.get(added.id))).toBe(true);
  });
});
