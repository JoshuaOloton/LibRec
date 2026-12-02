# Academic shelf

A second, separate part of the catalogue: **372 educational books** from Open Library, in 12 subjects, with **no
interactions at all**. It exists to show the system's answer to **item cold-start**: a book nobody has rated can still be
recommended, because the content component only needs its text. It is **not part of the benchmark**. The evaluation
reproduces its saved results exactly (see "The evaluation is unchanged").

Everything below is reproducible: `scripts/data/academic/fetch_academic.py` builds the data,
`npm run db:seed-academic` and `npm run db:features` load it, and `npx tsx scripts/academic-report.ts` produces the
numbers in this file (`results/academic-shelf.json`).

## What is on the shelf

| Subject (genre slug) | Books |
|---|---:|
| programming | 40 |
| accounting | 37 |
| chemistry | 37 |
| biology | 34 |
| economics | 34 |
| electrical-engineering | 32 |
| engineering | 31 |
| physics | 31 |
| mathematics | 30 |
| statistics | 30 |
| computer-science | 29 |
| business-management | 24 |
| **Unique books** | **372** (16 carry more than one subject) |

- **Source and filters.** Open Library subjects API, then each work's description. A book is kept only if it has a title, an
  author and a cleaned description of at least 30 words, is not already in the goodbooks catalogue (normalised title +
  first author), and passes the screens below. Descriptions are cleaned with the same rules as `build_text.py`
  (copied, and checked: 0 differences on the 963 goodbooks descriptions).
- **Curation.** 3,138 distinct works were examined. The curator removed 116 by hand (43 proceedings or conference
  volumes, 8 government reports, data publications and bibliographies with a corporate author, non-English titles,
  fiction, off-subject history and humanities, biography and self-help); automatic
  screens rejected 111 non-English titles and 53 proceedings volumes among new candidates. Full numbers:
  `docs/DECISIONS.md`, 2026-12-02. Exclusions are in `scripts/data/academic/exclusions.csv`, keyed by Open Library
  work key, with a reason.
- **Publication years.** Three years that Open Library has wrong are set to **null**, not corrected: *Marx's Concept of
  Man* (1741), *Small Is Beautiful* (1905) and *Facebook for dummies* (1970), listed in
  `scripts/data/academic/year_nulls.csv`. A second rule nulls any year outside 1450–2026; it changed nothing.
- **Genres** are the subject(s) a book was found under, as new slugs that do not collide with the goodbooks whitelist.
- **Ids** start at 100001; goodbooks ids are at most 10,000.
- **Business management has 24 books, not 40.** Open Library has few described works under that subject, and the
  curator chose not to widen it.

## How it fits the app

| Part | Change |
|---|---|
| Schema | `Book.source` (`dataset` \| `academic`, default `dataset`), migration `20261202100000_book_source`. |
| Seed | `npm run db:seed-academic` adds the books to an existing database (rerunnable, `--reset` replaces them); `db:seed` includes them when the CSV exists. No interactions are created. |
| Features | `npm run db:features` fits TF-IDF over **all** 1,372 books, so academic books get a vector and can be recommended. |
| Catalogue | An **Academic** group of subject chips comes first, with "All academic (372)", then the goodbooks subjects under "Fiction and general". A book with no cover (or a cover that fails to load) gets the typographic fallback cover. |
| Evaluation | Unchanged, and guarded: `scripts/evaluate.ts` and `scripts/significance.ts` call `assertDatasetOnly`, which throws if an academic book id ever appears in the books or interactions they read. |

One consequence to keep in mind: the live app fits its vocabulary and IDF over 1,372 books (6,275 terms), while the
evaluation fits over the 1,000 goodbooks books (5,163 terms). The evaluated numbers describe the goodbooks catalogue,
not the app as it now runs.

## The evaluation is unchanged

Re-ran `npx tsx scripts/evaluate.ts --configs content,collab,hybrid,hybrid-tuned,popular --seeds 1,2,3,4,5 --n 10`
(the command in `results/RESULTS.md`) after the migration, with the academic books seeded and featured, and again
after each later change to the list (the last one: 372 books seeded, 1,372 featured). The last run is the one reported
below. The main results
were written to a scratch directory; the weight sweep is always written to `results/sweep-validation.*` whatever
`--out` says, so it was compared there with the committed version and the tracked file restored. Compared with the
saved files:

| File | Result |
|---|---|
| `results/eval-final.json` | 0 differences, ignoring only the `generatedAt` timestamp |
| `results/eval-final.csv` | byte-identical |
| `results/sweep-validation.json` | 0 differences, ignoring only `generatedAt` |
| `results/sweep-validation.csv` | byte-identical |

F1@10 for the tuned hybrid is **0.05478** (0.0548) in both. That is expected, because the harness reads
`data/processed/*.csv` and never touches the database. The proof is the diff, and the guard keeps it that way.

## Item cold-start check: "More like this" for books nobody has rated

For each of the 372 academic books, the top-10 books closest by TF-IDF cosine (what the book page shows, with N = 10).
**A neighbour is a subject match if it shares ANY subject with the book.** Goodbooks books have no academic subject,
so they never match.

**Random baseline, computed empirically:** for each book, 1,000 random draws of 10 academic books (excluding the book
itself), same rule, seed 2026. It is about 9%, not 1/12, because of overlap and uneven subject sizes. A second baseline
draws from the whole 1,372-book catalogue.

| Subject | Books | App list: share in the same subject | Share that are academic at all | Academic-only list | Random: academic pool | Random: whole catalogue |
|---|---:|---:|---:|---:|---:|---:|
| accounting | 37 | 66.2% | 93.8% | 69.7% | 9.8% | 2.6% |
| biology | 34 | 49.7% | 81.2% | 58.8% | 9.4% | 2.6% |
| business-management | 24 | 60.4% | 94.2% | 62.5% | 6.3% | 1.6% |
| chemistry | 37 | 60.3% | 94.6% | 63.0% | 10.4% | 2.8% |
| computer-science | 29 | 45.9% | 96.9% | 47.6% | 8.9% | 2.4% |
| economics | 34 | 52.4% | 77.9% | 63.5% | 8.9% | 2.4% |
| electrical-engineering | 32 | 54.4% | 99.1% | 55.3% | 8.9% | 2.4% |
| engineering | 31 | 26.8% | 92.3% | 27.7% | 8.9% | 2.4% |
| mathematics | 30 | 38.7% | 88.3% | 40.7% | 9.7% | 2.6% |
| physics | 31 | 45.8% | 82.9% | 54.5% | 9.7% | 2.6% |
| programming | 40 | 51.5% | 95.0% | 53.8% | 11.3% | 3.1% |
| statistics | 30 | 57.0% | 87.0% | 63.0% | 9.0% | 2.4% |
| **Overall (each book once)** | **372** | **50.3%** (SD 27.1 across books) | **90.2%** | **54.6%** | **9.0%** | **2.4%** |

Subject rows count a book under each of its subjects. "App list" is the list the app actually serves (neighbours from
the whole catalogue). "Academic-only list" ranks only academic books, the same pool as the first random baseline, so it
is the like-for-like comparison.

**Reading it.** About half of a book's ten neighbours share a subject with it (50.3%), against 9.0% for random academic
books: about **5.6 times** the baseline (6.1 times for the academic-only list), and about 21 times the whole-catalogue
baseline. 90.2% of neighbours are themselves academic, so goodbooks books rarely crowd the list. The weakest subject is
engineering (26.8%) and the strongest is accounting (66.2%).

**Caveats, so the number is not over-read.**
- It measures topical coherence, not usefulness. There are no interactions for these books, so no ground truth exists
  and the harness cannot score them.
- Part of the lift is built in: `content_text` begins with the book's genre words, so two books in the same subject share
  those terms before any description is read.
- The rule is strict about slugs. A neighbour in `electrical-engineering` is not a match for an `engineering` book unless
  it also carries `engineering`, and `statistics` and `mathematics` are separate. That understates how related the
  neighbours often are, and is the main reason engineering scores low.
- The final review removed 13 proceedings volumes (reviewed by hand, but their descriptions still described conference
  papers), and a last pass removed 8 government reports, data publications and bibliographies with a corporate author.
  The list scored 49.1% at 393 books and 50.1% at 380 before this pass, against the same 9.0% baseline, so these
  removals moved the result by about a point. One book that came from conference papers may remain:
  *Developing Capabilities Among Small and Medium-Sized Enterprises* ("case studies originally presented at several
  international conferences"), which was kept as a case-study text.

## Patrons: where academic books now show up

Shelves were computed with the live engine and **no log rows written** (`getShelf(..., { log: false })`).

**400 goodbooks patrons** (seeded sample, seed 42, all on the weighted path because every goodbooks patron has at least
3 ratings): **30 (7.5%)** have at least one academic book on their shelf, and academic books fill **1.4%** of all shelf
slots. Academic books can only come through the content component (they have no ratings, so CF contributes 0 under the
item cold-start rule of 2026-10-13), and the served weights are 0.8 content / 0.2 collaborative.

Three of those patrons, with the reason slip shown under each academic pick (academic books marked ◆):

**Patron 7302** (8 books; rated *Steve Jobs* 4★, *Brain on Fire* 5★ and others)
- 6. ◆ *Masters of Doom*: "Because you rated *Steve Jobs*"

**Patron 29965** (10 books; rated *The Selfish Gene* 5★, *The Grand Design* 4★, *The Greatest Show on Earth* 4★)
- 5. ◆ *The Wellsprings of Life*: "Because you rated *The Greatest Show on Earth: The Evidence for Evolution*"
- 7. ◆ *Climbing Mount Improbable*: "Because you rated *The Greatest Show on Earth: The Evidence for Evolution*"
- 9. ◆ *A Briefer History of Time*: "Because you rated *The Grand Design*"

**Patron 26094** (9 books; rated *Gödel, Escher, Bach* 5★, *The Disappearing Spoon* 5★, *The Origin of Species* 4★)
- 3. ◆ *Gödel's proof*: "Because you rated *Gödel, Escher, Bach: An Eternal Golden Braid*"
- 4. ◆ *Evolution*: "Because you rated *The Origin of Species*"
- 8. ◆ *Uncle Tungsten*: "Because you rated *The Disappearing Spoon: And Other True Tales of Madness, Love, and the History of the World from the Periodic Table of the Elements*"

(Full ten-item shelves, with the other picks and their slips, are in `results/academic-shelf.json`.)

What these show: academic books reach goodbooks patrons through what they already like, and the slip names the patron's
own book, so the reason is honest. They are mostly the popular-science end of the shelf (history of computing, evolution,
chemistry), not textbooks. A textbook only surfaces for a patron whose taste is already technical.

**New patrons.** Neither path a brand-new patron takes is in the sample above, so both were run directly:
- *Onboarding picks* of "Computer science" and "Statistics" (the genre path, no history): all ten picks are academic
  books, for example *Biostatistics* ("Matches your interest in statistics") and *Explorations in computing* ("Matches
  your interest in computer science"). This is the clearest benefit: before the shelf existed, no book had those subjects.
- The *demo cold-start patron* (2 interactions, content-only path): no academic books, because that patron's taste is
  thrillers and fantasy.

## Limits

- The academic shelf shows that the engine *can* recommend unrated books and that its neighbours are topically coherent.
  It does not show that patrons *want* them. That needs real interactions.
- The evaluation, and every claim in the report that rests on it, covers the goodbooks catalogue only.
- Academic books never receive the second slip line ("Readers with similar taste also rated this…"), because no
  collaborative prediction exists for them.
