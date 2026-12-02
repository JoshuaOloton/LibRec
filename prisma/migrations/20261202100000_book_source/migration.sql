-- Where a book came from: the goodbooks dataset (default) or the academic shelf (docs/DECISIONS.md, 2026-12-02).
-- CreateEnum
CREATE TYPE "BookSource" AS ENUM ('dataset', 'academic');

-- AlterTable
ALTER TABLE "books" ADD COLUMN "source" "BookSource" NOT NULL DEFAULT 'dataset';
