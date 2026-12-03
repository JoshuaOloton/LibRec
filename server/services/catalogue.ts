import "server-only";
import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { genreLabel } from "@/lib/utils";

export const PAGE_SIZE = 24;

const bookSelect = { id: true, title: true, author: true, genres: true, coverUrl: true, publicationYear: true } as const;

/**
 * Every genre in the catalogue with its book count, most common first. `academic` is true when every book with the
 * genre comes from the academic shelf (source = 'academic'), which the catalogue shows as its own group, first.
 */
export const getGenres = cache(async () => {
  const rows = await prisma.$queryRaw<{ genre: string; count: bigint; academic: boolean }[]>`
    SELECT g AS genre, COUNT(*) AS count, bool_and(b.source = 'academic') AS academic
    FROM books b, unnest(b.genres) AS g GROUP BY g ORDER BY count DESC, g`;
  return rows.map((r) => ({ genre: r.genre, count: Number(r.count), academic: r.academic }));
});

/** Books on the academic shelf (the "All academic" filter and its count). */
export const countAcademicBooks = cache(() => prisma.book.count({ where: { source: "academic" } }));

/** Landing page: the books with the most ratings (a plain count, no engine involved) and the catalogue size. */
export async function getLandingBooks(take = 6) {
  const [total, counts] = await Promise.all([
    prisma.book.count(),
    prisma.interaction.groupBy({
      by: ["bookId"],
      where: { type: "RATE" },
      _count: { bookId: true },
      orderBy: [{ _count: { bookId: "desc" } }, { bookId: "asc" }],
      take,
    }),
  ]);
  const rows = await prisma.book.findMany({ where: { id: { in: counts.map((c) => c.bookId) } }, select: bookSelect });
  const byId = new Map(rows.map((b) => [b.id, b]));
  const popular = counts.flatMap((c) => byId.get(c.bookId) ?? []);
  return { total, popular };
}

export type CatalogueQuery = { q?: string; genre?: string; source?: "academic"; page?: number };

/**
 * Browse and search (FR2). One query box matches title or author (case-insensitive substring)
 * or a genre whose label contains the text; `genre` narrows to an exact genre.
 */
export async function searchBooks({ q, genre, source, page = 1 }: CatalogueQuery) {
  const text = q?.trim();
  const and: Prisma.BookWhereInput[] = [];

  if (text) {
    const needle = text.toLowerCase();
    const matchingGenres = (await getGenres())
      .map((g) => g.genre)
      .filter((g) => genreLabel(g).toLowerCase().includes(needle));
    and.push({
      OR: [
        { title: { contains: text, mode: "insensitive" } },
        { author: { contains: text, mode: "insensitive" } },
        ...(matchingGenres.length ? [{ genres: { hasSome: matchingGenres } }] : []),
      ],
    });
  }
  if (genre) and.push({ genres: { has: genre } });
  if (source) and.push({ source });

  const where: Prisma.BookWhereInput = and.length ? { AND: and } : {};
  const [total, books] = await Promise.all([
    prisma.book.count({ where }),
    prisma.book.findMany({
      where,
      select: bookSelect,
      orderBy: [{ title: "asc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  return { books, total, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}
