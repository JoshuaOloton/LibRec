"""Description-cleaning rules shared with the goodbooks pipeline.

`clean_desc`, `words`, `lang_guess` and `norm_tok` are copied verbatim from scripts/data/build_text.py (which runs its
whole pipeline at import time, so it cannot be imported). `strip_markup` is the first pass of
scripts/data/fetch_descriptions.py `clean` (Open Library markdown links, "----- Contains:" blocks), minus its length gate.
`python3 scripts/data/academic/text_rules.py` checks that clean_desc reproduces the goodbooks descriptions exactly.
"""
import html
import re

EN = set("the of and a to in is that it was he she his her for with as on had at by not but be this from they have you are or were which an their one all would there been who when what so if no said".split())
FOREIGN = set("de la le les des et en un une est que il elle pour dans qui sur pas par el los las del y un una se por con para su es die der und das ist nicht ein eine zu den mit von auf sich il lo di che per da non sono come più dei delle e o os um uma em do da dos nos".split())
NOISE = re.compile(r"(the plot contains[^.]*\.|contains (mild|strong)[^.]*\.|book #?\d+\.?|originally published[^.]*\.)", re.I)


def words(s):
    return re.findall(r"[a-z0-9']+", s.lower())


def norm_tok(w):
    return {"seventeen": "17", "sixteen": "16", "eighteen": "18"}.get(w, w).replace("-year-old", "")


def clean_desc(t):
    t = html.unescape(re.sub(r"<[^>]+>", " ", t))
    t = re.sub(r"\*\*|__", "", t)  # markdown bold
    t = NOISE.sub(" ", t)
    t = re.sub(r"\s+", " ", t).strip()
    sents = re.split(r"(?<=[.!?])\s+", t)
    kept, sets = [], []
    for s in sents:
        ws = {norm_tok(w) for w in words(s)}
        if len(ws) < 3:
            continue
        # drop a sentence that is (near-)duplicate of an earlier one (Jaccard >= 0.7)
        if any(len(ws & o) / len(ws | o) >= 0.7 for o in sets):
            continue
        kept.append(s)
        sets.append(ws)
    return " ".join(kept)


def lang_guess(t):
    ws = words(t)
    if len(ws) < 8:
        return "unknown"
    en = sum(w in EN for w in ws) / len(ws)
    fo = sum(w in FOREIGN for w in ws) / len(ws)
    return "en" if en >= 0.15 and en > fo * 1.5 else ("non-en" if fo > en else "unknown")


def strip_markup(text):
    """Open Library work descriptions: a plain string or {"type", "value"}, with markdown links and appended blocks."""
    if isinstance(text, dict):
        text = text.get("value")
    if not isinstance(text, str):
        return None
    text = re.sub(r"<br\s*/?>|</p>", " ", text, flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", " ", text))
    text = re.sub(r"\(\s*https?://[^)]*\)|\[\s*\d+\s*\]\s*:\s*https?://\S+", " ", text)
    text = re.sub(r"\s*-{3,}.*$", "", text, flags=re.S)
    return re.sub(r"\s+", " ", text).strip() or None


if __name__ == "__main__":
    import json
    from pathlib import Path

    import pandas as pd

    root = Path(__file__).resolve().parents[3]
    cache = {}
    for line in (root / "data/cache/descriptions.jsonl").read_text().splitlines():
        r = json.loads(line)
        cache[r["book_id"]] = r["description"]
    books = pd.read_csv(root / "data/processed/books_text.csv")
    checked = bad = 0
    for r in books.itertuples():
        raw = cache.get(r.book_id)
        if not isinstance(raw, str) or not isinstance(r.description, str):
            continue  # no description, or discarded as non-English in build_text.py
        checked += 1
        if clean_desc(raw) != r.description:
            bad += 1
    print(f"clean_desc vs books_text.csv: {checked} descriptions compared, {bad} differ")
    raise SystemExit(1 if bad else 0)
