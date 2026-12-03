import type { Metadata } from "next";
import Link from "next/link";
import { BookCover } from "@/components/book-cover";
import { BookForm } from "@/components/book-form";
import { DeleteBook } from "@/components/delete-book";
import { EmptyState } from "@/components/empty-state";
import { buttonClasses } from "@/components/ui/button";
import { cn, genreLabel } from "@/lib/utils";
import { createBookAction, updateBookAction } from "@/server/actions/admin-books";
import { countBookInteractions, getBook, listBooksForAdmin } from "@/server/services/books";
import { getGenres } from "@/server/services/catalogue";

export const metadata: Metadata = { title: "Manage books" };

type SearchParams = Promise<{
  q?: string;
  page?: string;
  saved?: string;
  deleted?: string;
  /** Opens the side panel: `add=1` for a new book, `edit={id}` for an existing one (`remove=1` asks to remove it). */
  add?: string;
  edit?: string;
  remove?: string;
}>;

type Params = { q?: string; page?: number; add?: boolean; edit?: number; remove?: boolean };

function href({ q, page, add, edit, remove }: Params) {
  const sp = new URLSearchParams();
  if (q) sp.set("q", q);
  if (page && page > 1) sp.set("page", String(page));
  if (add) sp.set("add", "1");
  if (edit) sp.set("edit", String(edit));
  if (remove) sp.set("remove", "1");
  const qs = sp.toString();
  return qs ? `/admin/books?${qs}` : "/admin/books";
}

function PlusIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export default async function AdminBooksPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const q = sp.q?.trim() || undefined;
  const requested = Number.parseInt(sp.page ?? "1", 10);
  const page = Number.isFinite(requested) && requested > 0 ? requested : 1;
  const editId = sp.edit && /^\d+$/.test(sp.edit) ? Number(sp.edit) : undefined;
  const adding = sp.add === "1" && !editId;

  const [{ books, total, pageCount }, genres, editing, editInteractions] = await Promise.all([
    listBooksForAdmin({ q, page }),
    adding || editId ? getGenres() : null,
    editId ? getBook(editId) : null,
    editId ? countBookInteractions(editId) : 0,
  ]);
  const panelOpen = adding || !!editing;
  const closeHref = href({ q, page });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[34px]">Manage books</h1>
          <p className="text-[15px] text-ink-3">
            {q
              ? `${total.toLocaleString("en")} ${total === 1 ? "book matches" : "books match"} “${q}”`
              : `${total.toLocaleString("en")} books in the catalogue`}
          </p>
        </div>
        <Link href={href({ q, page, add: true })} className={buttonClasses("primary")} scroll={false}>
          <PlusIcon />
          Add a book
        </Link>
      </div>

      {(sp.saved || sp.deleted) && (
        <p role="status" className="rounded-[10px] border border-hover-line bg-soft px-4 py-2.5 text-sm font-medium text-on-soft">
          {sp.deleted ? "Book removed. Suggestions were refreshed without it." : "Changes saved. Suggestions now use the new details."}
        </p>
      )}

      <form role="search" className="flex min-h-12 max-w-[520px] items-center gap-2.5 rounded-xl border border-line-2 bg-surface px-3.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
        <label htmlFor="admin-q" className="sr-only">
          Search all books
        </label>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className="flex-none text-muted">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          id="admin-q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Search by title or author"
          className="min-h-11 min-w-0 flex-1 border-0 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted focus-visible:outline-none"
        />
        <button type="submit" className="btn btn-ghost btn-sm">
          Search
        </button>
      </form>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-4">
          {books.length === 0 ? (
            <EmptyState title={q ? `No books match “${q}”` : "No books yet"}>
              {q ? "Try part of the title or the author’s surname." : "Add the first book to start the catalogue."}
            </EmptyState>
          ) : (
            <div className="relative overflow-x-auto rounded-[14px] border border-line bg-surface">
              {/* relative: keeps the visually hidden caption and header inside the scroll box, so only the table
                  scrolls on a phone, never the page. */}
              <table className="data-table w-full min-w-[680px] border-collapse">
                <caption className="sr-only">Books in the catalogue</caption>
                <thead>
                  <tr>
                    <th scope="col">Book</th>
                    <th scope="col">Year</th>
                    <th scope="col">Subjects</th>
                    <th scope="col" className="text-right">
                      Activity
                    </th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {books.map((b) => (
                    <tr key={b.id} className={cn(editId === b.id && "bg-tint")} aria-current={editId === b.id ? "true" : undefined}>
                      <td>
                        <div className="flex items-center gap-3">
                          <div className="w-[30px] flex-none">
                            <BookCover title={b.title} author={b.author} genre={b.genres[0]} sizes="30px" shadow="none" className="rounded-[3px] [&_span]:hidden" />
                          </div>
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <Link href={`/book/${b.id}`} className="font-semibold hover:text-accent">
                              {b.title}
                            </Link>
                            <span className="text-[13px] text-muted">{b.author}</span>
                          </div>
                        </div>
                      </td>
                      <td>{b.publicationYear ?? "–"}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {b.genres.slice(0, 2).map((g) => (
                            <span key={g} className="rounded-full bg-soft px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-on-soft">
                              {genreLabel(g)}
                            </span>
                          ))}
                          {b.genres.length > 2 && <span className="px-1 py-1 text-xs text-muted">+{b.genres.length - 2}</span>}
                        </div>
                      </td>
                      <td className="text-right tabular-nums" title="Borrows and ratings">
                        {b._count.interactions.toLocaleString("en")}
                      </td>
                      <td>
                        <div className="flex justify-end gap-1.5">
                          <Link href={href({ q, page, edit: b.id })} className={buttonClasses("secondary", undefined, "sm")} aria-label={`Edit ${b.title}`} scroll={false}>
                            Edit
                          </Link>
                          <Link href={href({ q, page, edit: b.id, remove: true })} className={buttonClasses("danger", undefined, "sm")} aria-label={`Remove ${b.title}`} scroll={false}>
                            Remove
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pageCount > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-between gap-4">
              {page > 1 ? (
                <Link href={href({ q, page: page - 1 })} className={buttonClasses("secondary")}>
                  ← Previous
                </Link>
              ) : (
                <span />
              )}
              <p className="text-sm text-muted">
                Page {page} of {pageCount}
              </p>
              {page < pageCount ? (
                <Link href={href({ q, page: page + 1 })} className={buttonClasses("secondary")}>
                  Next →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </div>

        {panelOpen && genres && (
          <aside aria-labelledby="book-details" className="form-panel max-w-[380px] min-w-0 flex-[1_1_300px] gap-3.5 max-[760px]:max-w-none">
            <div className="flex items-center justify-between gap-3">
              <h2 id="book-details" className="text-xl">
                {editing ? "Book details" : "Add a book"}
              </h2>
              <Link href={closeHref} aria-label="Close" className={buttonClasses("secondary", "w-9 px-0", "sm")} scroll={false}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </Link>
            </div>
            {editing && editId ? (
              <>
                <BookForm
                  key={editId}
                  action={updateBookAction.bind(null, editId)}
                  genreOptions={genres.map((g) => g.genre)}
                  submitLabel="Save book"
                  cancelHref={closeHref}
                  defaults={{
                    title: editing.title,
                    author: editing.author,
                    genres: editing.genres,
                    description: editing.description ?? "",
                    publicationYear: editing.publicationYear?.toString() ?? "",
                    isbn: editing.isbn ?? "",
                    coverUrl: editing.coverUrl ?? "",
                  }}
                />
                <div className="h-px bg-line" />
                <DeleteBook key={`${editId}-${sp.remove}`} id={editId} title={editing.title} interactions={editInteractions} startConfirming={sp.remove === "1"} />
              </>
            ) : (
              <BookForm key="new" action={createBookAction} genreOptions={genres.map((g) => g.genre)} submitLabel="Save book" cancelHref={closeHref} />
            )}
          </aside>
        )}
      </div>
    </>
  );
}
