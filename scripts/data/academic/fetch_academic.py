"""Academic shelf: collect ~40 English educational books per subject from Open Library.

Per subject, pages through the Open Library subjects API (/subjects/<slug>.json), fetches each candidate work's
description (/works/<key>.json), and keeps a work only if it has a title, an author and a cleaned description of at
least 30 English words, and is not already in the goodbooks catalogue (normalised title + first author). A work found
under several subjects keeps all of them as its genres. Stops a subject at 40 kept works or MAX_CANDIDATES examined.

Every HTTP response is cached under data/academic/cache/ (one JSON file per URL), so reruns are free and resumable.
Transient errors (429/5xx/timeouts) are retried, then skipped without caching. Polite rate limit as in
scripts/data/fetch_descriptions.py (0.5 s between uncached requests, identifying User-Agent).

  python3 scripts/data/academic/fetch_academic.py                    # full run
  python3 scripts/data/academic/fetch_academic.py --per-subject 5    # quick trial
  python3 scripts/data/academic/fetch_academic.py --subjects physics,chemistry

Writes (all under data/academic/, git-ignored):
  academic_books.csv       same columns as data/processed/books_clean.csv, plus source = "academic"
  academic_provenance.csv  book_id -> Open Library work key, subjects it was found under, listing rank
  fetch_summary.json       the per-subject table printed at the end
"""
import argparse
import hashlib
import json
import re
import sys
import time
import unicodedata
from collections import Counter
from pathlib import Path

import pandas as pd
import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from text_rules import clean_desc, lang_guess, strip_markup, words  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "data" / "academic"
CACHE = OUT / "cache"
GOODBOOKS = ROOT / "data" / "processed" / "books_clean.csv"
OL = "https://openlibrary.org"

DELAY = 0.5            # seconds between uncached requests
PAGE = 50              # subjects API page size
MAX_CANDIDATES = 600   # works examined per subject before giving up (many listed works have no description)
MIN_WORDS = 30         # cleaned description length gate
FIRST_ID = 100_001     # academic book ids; goodbooks ids are <= 10,000, so the two ranges never meet

# subject slug on Open Library -> genre slug in LibRec (new slugs; none is in the 44-genre goodbooks whitelist)
SUBJECTS = {
    "computer_science": "computer-science",
    "programming": "programming",
    "engineering": "engineering",
    "electrical_engineering": "electrical-engineering",
    "mathematics": "mathematics",
    "statistics": "statistics",
    "physics": "physics",
    "chemistry": "chemistry",
    "biology": "biology",
    "economics": "economics",
    "accounting": "accounting",
    "business_management": "business-management",
}

# Serials and collected volumes are not books a patron would borrow for their content.
SERIAL = re.compile(r"\b(proceedings|periodicals?|journal of|annual (report|review)|vol(ume)?\.? ?\d+|no\. ?\d+|bibliograph\w*)\b", re.I)

# --- Curation (2026-12-02, see docs/DECISIONS.md) ---------------------------------------------------------------
HERE = Path(__file__).resolve().parent
# Works removed by hand after review of the first 444: Open Library work key -> reason. Never fetched, never counted.
EXCLUSIONS = dict(pd.read_csv(HERE / "exclusions.csv")[["ol_work_key", "reason"]].itertuples(index=False))
# The 444 works the curator reviewed. The automatic screens below apply only to works NOT in this set (new candidates).
V1_KEYS = set(pd.read_csv(HERE / "approved_v1.csv").ol_work_key)
# Only these two subjects are refilled after the exclusions. Every other subject stops at the listing position the
# reviewed run reached, so removing a book never pulls a new one into a subject the curator did not ask to refill.
# (Computer science and economics were refilled once, on 2026-12-02. Final round: every subject is frozen, no refill.)
FROZEN_AT = {
    "computer_science": 266, "programming": 130, "engineering": 121, "electrical_engineering": 301,
    "mathematics": 216, "statistics": 344, "physics": 178, "chemistry": 325, "biology": 193, "economics": 161,
    "accounting": 417, "business_management": 600,
}
# Final-pass screens over ALL kept books (not just new ones).
GLUED_TOKEN = 25  # a description token longer than this is text whose spaces were lost
GLUED_PROCEEDINGS = re.compile(r"proceedings|thepaperspresentedat|volumecontainsthepapers|internationalconferenceon|workshopon")
YEAR_MIN, YEAR_MAX = 1450, 2026  # a publication year outside this range is a data error: set to null
# Years the curator found wrong although they are inside the range above: set to null, never replaced by a guess.
YEAR_NULLS = dict(pd.read_csv(HERE / "year_nulls.csv")[["ol_work_key", "reason"]].itertuples(index=False))

# Conference proceedings and paper collections (Springer LNCS and the like), found from the description.
PROCEEDINGS = re.compile(
    r"refereed proceedings|constitutes the (?:revised )?(?:selected )?(?:papers|proceedings)|proceedings of the \d"
    r"|\bLNCS\b|\bLNAI\b|selected papers|papers presented at|conference proceedings|this volume contains the papers",
    re.I,
)
# Fiction, memoir, self-help, cookery: not subject textbooks. "novel" is only matched as a noun ("a novel", "novels"),
# so "novel approach" survives; "tragedy" is not matched because of "tragedy of the commons".
NOT_A_TEXTBOOK = re.compile(
    r"\b(?:a|the|this|his|her|first|second|debut|classic|bestselling|best-selling|historical|epic) novel\b|\bnovels\b|\bnovella\b"
    r"|\bthriller\b|\b(?:a|the) (?:play|poem|sonnet)\b|\bshort stories\b|\bbiograph(?:y|ies)\b|\bautobiograph\w*"
    r"|\bmemoirs?\b|\bself-help\b|\bcookbook\b|\brecipes\b|\bcooking\b",
    re.I,
)
FOREIGN_WORDS = re.compile(r"\b(?:der|die|das|und|les|des|du|el|los|las|la|le|zur|über|ein|eine|ist)\b", re.I)


def foreign_title(t):
    """Likely not an English-language book: non-Latin script, a foreign function word, or an accented title without 's."""
    if re.search(r"[^\u0000-ɏḀ-ỿ -⁯]", t):
        return True
    if FOREIGN_WORDS.search(t):
        return True
    return bool(re.search(r"[À-ÿ]", t)) and "'s" not in t and "’s" not in t


sess = requests.Session()
sess.headers["User-Agent"] = "LibRec-seminar-project/0.1 (academic prototype)"


class Transient(Exception):
    pass


def cached_get(path, **params):
    """GET JSON from Open Library with an on-disk cache. Returns None for 404/non-200; raises Transient after retries."""
    url = f"{OL}{path}"
    key = hashlib.sha1((url + json.dumps(params, sort_keys=True)).encode()).hexdigest()
    f = CACHE / f"{key}.json"
    if f.exists():
        return json.loads(f.read_text())["body"]
    last = "?"
    for attempt in range(3):
        time.sleep(DELAY * (attempt + 1) ** 2)
        try:
            resp = sess.get(url, params=params, timeout=30)
        except requests.RequestException as e:
            last = type(e).__name__
            continue
        if resp.status_code == 429 or resp.status_code >= 500:
            last = f"HTTP {resp.status_code}"
            continue
        body = None
        if resp.status_code == 200:
            try:
                body = resp.json()
            except ValueError:
                body = None
        f.write_text(json.dumps({"url": resp.url, "status": resp.status_code, "body": body}))
        return body
    raise Transient(last)


SUFFIXES = {"jr", "sr", "ii", "iii", "iv"}
CORPORATE = {"inc", "ltd", "llc", "co", "corp", "plc"}
QUALIFIER = re.compile(r"(\s*\([^)]*\)|\s+(ph\.?\s?d\.?|m\.?\s?d\.?|dr\.? rer\.? nat\.?))+\s*$", re.I)


def normalise_author(name):
    """'Mitchell, B. R.' -> 'B. R. Mitchell'; 'King, Martin Luther, Jr.' -> 'Martin Luther King Jr.'.
    Names without exactly one comma (after an optional suffix) are left alone: corporate authors, already First Last."""
    if re.search(r"\d", name):  # conference names and the like ("JSSPP'99 (1999 San Juan, P.R.)")
        return name
    parts = [p.strip() for p in name.split(",")]
    if len(parts) == 3 and parts[2].lower().rstrip(".") in SUFFIXES:
        parts = [parts[0], f"{parts[1]} {parts[2]}"]
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return name
    if parts[1].lower().rstrip(".") in CORPORATE:  # "Research Publications, inc"
        return name
    given = QUALIFIER.sub("", parts[1]).strip()  # "(Journalist)", "PhD.", "Dr. Rer. Nat." are not part of the name
    return f"{given} {parts[0]}" if given else name


def norm_title(t):
    """Main title only: no parenthetical series, no subtitle, no leading article, letters and digits only."""
    t = unicodedata.normalize("NFKD", t).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"\([^)]*\)", " ", t)
    t = re.split(r"\s*[:;]\s+|\s+--\s+|\s+-\s+", t.strip())[0]
    t = re.sub(r"^(the|a|an)\s+", "", t.strip())
    return re.sub(r"[^a-z0-9]", "", t)


def norm_author(a):
    """Surname + first initial, so 'J. K. Rowling' and 'Joanne K Rowling' compare equal."""
    a = unicodedata.normalize("NFKD", a).encode("ascii", "ignore").decode().lower()
    a = re.sub(r"[^a-z ]", " ", a).split()
    return f"{a[-1]}{a[0][0]}" if len(a) > 1 else (a[0] if a else "")


def dedupe_key(title, author):
    return norm_title(title), norm_author(author)


def build_row(book_id, title, author, genres, description, year, cover_id):
    genres_text = " ".join(g.replace("-", " ") for g in genres)
    return {
        "book_id": book_id,
        "title": title,
        "author": author,
        "genres": "|".join(genres),
        "description": description,
        "publication_year": year if year is not None else "",
        "isbn": "",  # the subjects API carries no ISBN; the column is nullable in the schema
        "cover_url": f"https://covers.openlibrary.org/b/id/{cover_id}-M.jpg" if cover_id else "",
        "content_text": f"{genres_text}. {author}. {description}".strip(),
        "source": "academic",
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-subject", type=int, default=40)
    ap.add_argument("--subjects", help="comma-separated Open Library slugs (default: all twelve)")
    ap.add_argument("--max-candidates", type=int, default=MAX_CANDIDATES)
    args = ap.parse_args()

    slugs = args.subjects.split(",") if args.subjects else list(SUBJECTS)
    CACHE.mkdir(parents=True, exist_ok=True)

    gb = pd.read_csv(GOODBOOKS)
    gb_keys = {dedupe_key(t, a) for t, a in zip(gb.title, gb.author)}
    print(f"goodbooks catalogue: {len(gb_keys)} distinct normalised (title, author) keys")

    # work key -> record | None (None = rejected; remembered so a work listed under two subjects is judged once)
    judged = {}
    excluded_seen = set()
    by_key = {}  # (title, author) key -> record, merges editions listed as separate works
    records = []  # kept, in discovery order
    table = []

    for slug in slugs:
        genre = SUBJECTS[slug]
        why, kept_here, examined, offset, exhausted = Counter(), 0, 0, 0, False
        transient = 0
        cap = FROZEN_AT[slug]
        while kept_here < args.per_subject and examined < cap and not exhausted:
            try:
                page = cached_get(f"/subjects/{slug}.json", limit=PAGE, offset=offset)
            except Transient as e:
                print(f"  {slug}: listing offset {offset} transient {e}; stopping this subject")
                transient += 1
                break
            works = (page or {}).get("works") or []
            if not works:
                exhausted = True
                break
            offset += PAGE
            for w in works:
                if kept_here >= args.per_subject or examined >= cap:
                    break
                examined += 1
                key = w["key"]
                if key in judged:
                    rec = judged[key]
                    if rec is None:
                        why["rejected earlier (other subject)"] += 1
                    elif genre not in rec["genres"]:
                        rec["genres"].append(genre)
                        kept_here += 1
                    else:
                        why["already counted"] += 1
                    continue

                title = (w.get("title") or "").strip()
                raw_authors = [a.get("name", "").strip() for a in w.get("authors") or [] if a.get("name")]
                authors = [normalise_author(a) for a in raw_authors]  # before the dedupe key, which reads the surname last
                if not title or not authors:
                    judged[key] = None
                    why["no title or author"] += 1
                    continue
                if key in EXCLUSIONS:
                    judged[key] = None
                    why["excluded by curator"] += 1
                    excluded_seen.add(key)
                    continue
                if SERIAL.search(title):
                    judged[key] = None
                    why["serial / proceedings / volume"] += 1
                    continue
                if key not in V1_KEYS and foreign_title(title):
                    judged[key] = None
                    why["screen: non-English title"] += 1
                    continue
                dk = dedupe_key(title, authors[0])
                if dk in gb_keys:
                    judged[key] = None
                    why["already in goodbooks"] += 1
                    continue
                if dk in by_key:  # another edition of a work already kept: merge the subject, do not duplicate
                    rec = by_key[dk]
                    judged[key] = rec
                    if genre not in rec["genres"]:
                        rec["genres"].append(genre)
                        kept_here += 1
                    else:
                        why["duplicate of a kept work"] += 1
                    continue

                try:
                    work = cached_get(f"{key}.json")
                except Transient as e:
                    transient += 1
                    why[f"transient error ({e}), not judged"] += 1
                    continue
                raw = strip_markup((work or {}).get("description"))
                if not raw:
                    judged[key] = None
                    why["no description"] += 1
                    continue
                desc = clean_desc(raw)
                n_words = len(words(desc))
                if n_words < MIN_WORDS:
                    judged[key] = None
                    why[f"description < {MIN_WORDS} words"] += 1
                    continue
                if lang_guess(desc) != "en":
                    judged[key] = None
                    why["description not English"] += 1
                    continue
                if key not in V1_KEYS and PROCEEDINGS.search(desc):
                    judged[key] = None
                    why["screen: conference proceedings"] += 1
                    continue
                if key not in V1_KEYS and NOT_A_TEXTBOOK.search(desc):
                    judged[key] = None
                    why["screen: fiction / biography / self-help / cookery"] += 1
                    continue

                rec = {
                    "key": key, "title": title, "author": authors[0], "author_raw": raw_authors[0], "genres": [genre], "description": desc,
                    "year": w.get("first_publish_year"), "cover_id": w.get("cover_id"), "rank": offset - PAGE + works.index(w),
                    "subject_rank": {slug: offset - PAGE + works.index(w)}, "words": n_words,
                }
                judged[key] = rec
                by_key[dk] = rec
                records.append(rec)
                kept_here += 1
            print(f"  {slug}: examined {examined}, kept {kept_here}")

        table.append({
            "subject": genre, "ol_subject": slug, "examined": examined, "kept": kept_here,
            "reached_target": kept_here >= args.per_subject, "rejections": dict(why), "transient_errors": transient,
        })

    # Stable ids: discovery order. Subject order is fixed by SUBJECTS, listing order by Open Library (cached).
    glued_flagged, glued_excluded = [], []
    for r in records:
        tokens = [t for t in r["description"].split() if len(t) > GLUED_TOKEN]
        if not tokens:
            continue
        compact = re.sub(r"\s+", "", r["description"]).lower()
        proceedings = bool(PROCEEDINGS.search(r["description"]) or GLUED_PROCEEDINGS.search(compact))
        (glued_excluded if proceedings else glued_flagged).append(
            {"ol_work_key": r["key"], "title": r["title"], "longest_token": max(tokens, key=len)[:60]})
    drop = {g["ol_work_key"] for g in glued_excluded}
    records = [r for r in records if r["key"] not in drop]

    years_nulled = []
    for r in records:
        if r["year"] is not None and (not YEAR_MIN <= r["year"] <= YEAR_MAX or r["key"] in YEAR_NULLS):
            years_nulled.append({"ol_work_key": r["key"], "title": r["title"], "year": r["year"],
                                 "rule": "listed by curator" if r["key"] in YEAR_NULLS else "outside 1450-2026"})
            r["year"] = None

    rows = [build_row(FIRST_ID + i, r["title"], r["author"], r["genres"], r["description"], r["year"], r["cover_id"])
            for i, r in enumerate(records)]
    df = pd.DataFrame(rows)
    OUT.mkdir(parents=True, exist_ok=True)
    df.to_csv(OUT / "academic_books.csv", index=False)
    pd.DataFrame([{"book_id": FIRST_ID + i, "ol_work_key": r["key"], "subjects": "|".join(r["genres"]),
                   "author_raw": r["author_raw"]} for i, r in enumerate(records)]).to_csv(
        OUT / "academic_provenance.csv", index=False)
    changed = sum(r["author"] != r["author_raw"] for r in records)
    print(f"authors normalised from 'Last, First': {changed} of {len(records)}")

    # Per-subject summary (a book counts under every subject it carries).
    for t in table:
        sub = df[df.genres.str.split("|").map(lambda g: t["subject"] in g)]
        t["books"] = len(sub)
        t["avg_words"] = round(sub.description.map(lambda d: len(words(d))).mean(), 1) if len(sub) else 0
        t["with_cover"] = int((sub.cover_url != "").sum())
    # Curation bookkeeping. Each rejected work is counted once under the reason it was first rejected for: repeat
    # sightings of the same work under other subjects are excluded from the distinct counts.
    repeats = {"rejected earlier (other subject)", "already counted"}
    distinct = Counter()
    for t in table:
        distinct.update({k: v for k, v in t["rejections"].items() if k not in repeats})
    kept_keys = {r["key"] for r in records}
    new_keys = kept_keys - V1_KEYS
    v1_gone = V1_KEYS - kept_keys
    new_rows = df[[k in new_keys for k in (r["key"] for r in records)]]
    new_rows.to_csv(OUT / "new_since_v1.csv", index=False)
    curation = {
        "distinct_works_examined": len(judged), "distinct_rejections_by_reason": dict(distinct.most_common()),
        "exclusions_listed": len(EXCLUSIONS), "exclusions_met": len(excluded_seen),
        "exclusions_not_met": sorted(set(EXCLUSIONS) - excluded_seen),
        "v1_reviewed": len(V1_KEYS), "v1_still_kept": len(V1_KEYS & kept_keys), "v1_not_kept_now": sorted(v1_gone),
        "new_since_v1": len(new_keys),
        "glued_text_excluded_as_proceedings": glued_excluded, "glued_text_flagged_kept": glued_flagged,
        "publication_year_set_to_null": years_nulled,
    }
    json.dump({"per_subject": table, "unique_books": len(df), "first_id": FIRST_ID, "min_words": MIN_WORDS,
               "per_subject_target": args.per_subject, "curation": curation}, open(OUT / "fetch_summary.json", "w"), indent=1)
    print(f"\ncuration: {len(judged)} distinct works examined; exclusions met {len(excluded_seen)}/{len(EXCLUSIONS)}; "
          f"reviewed books still kept {len(V1_KEYS & kept_keys)}/{len(V1_KEYS)}; new since the reviewed run: {len(new_keys)}")
    if v1_gone - set(EXCLUSIONS):
        print(f"WARNING: reviewed books that are no longer kept and are not exclusions: {sorted(v1_gone - set(EXCLUSIONS))}")

    print("\nsubject                  examined  kept  avg words  covers  target")
    for t in table:
        print(f"{t['subject']:<24} {t['examined']:>8} {t['books']:>5} {t['avg_words']:>10} {t['with_cover']:>7}  "
              f"{'ok' if t['reached_target'] else 'SHORT'}")
    multi = int((df.genres.str.count(r"\|") > 0).sum())
    print(f"\nunique books: {len(df)} ({multi} carry more than one subject); sum over subjects: {sum(t['books'] for t in table)}")
    print("rejections by reason (all subjects):")
    tot = Counter()
    for t in table:
        tot.update(t["rejections"])
    for k, v in tot.most_common():
        print(f"  {v:>5}  {k}")


if __name__ == "__main__":
    main()
