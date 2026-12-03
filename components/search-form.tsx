/**
 * Catalogue search: a plain GET form, so it works without JavaScript and keeps URLs shareable. The current subject
 * filter is kept, so a search runs within it ("All subjects" clears it).
 */
export function SearchForm({
  defaultValue = "",
  genre,
  source,
  id = "q",
}: {
  defaultValue?: string;
  genre?: string;
  source?: string;
  id?: string;
}) {
  return (
    <form action="/catalogue" role="search" className="m-0 flex flex-wrap gap-2.5">
      <label htmlFor={id} className="sr-only">
        Search by title, author or subject
      </label>
      <div className="flex min-h-[52px] flex-[1_1_420px] items-center gap-2.5 rounded-xl border border-line-2 bg-bg px-4 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className="flex-none text-muted">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          id={id}
          name="q"
          type="search"
          defaultValue={defaultValue}
          placeholder="Search by title, author or subject"
          autoComplete="off"
          className="min-h-12 min-w-0 flex-1 border-0 bg-transparent text-base text-ink outline-none placeholder:text-muted focus-visible:outline-none"
        />
      </div>
      {genre && <input type="hidden" name="genre" value={genre} />}
      {source && <input type="hidden" name="source" value={source} />}
      <button type="submit" className="btn btn-primary btn-lg max-[760px]:flex-1">
        Search
      </button>
    </form>
  );
}
