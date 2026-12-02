"""Eyeball check: 5 random titles per subject (seed 42) with author and the first 20 words of the description.

  python3 scripts/data/academic/sample_check.py
"""
import random
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
SUBJECTS = ["computer-science", "programming", "engineering", "electrical-engineering", "mathematics", "statistics",
            "physics", "chemistry", "biology", "economics", "accounting", "business-management"]

df = pd.read_csv(ROOT / "data" / "academic" / "academic_books.csv")
rng = random.Random(42)
for s in SUBJECTS:
    sub = df[df.genres.str.split("|").map(lambda g: s in g)]
    print(f"\n== {s} ({len(sub)} books)")
    for r in sub.iloc[sorted(rng.sample(range(len(sub)), 5))].itertuples():
        first20 = " ".join(r.description.split()[:20])
        print(f"  #{r.book_id} {r.title} / {r.author} ({r.publication_year:.0f}) [{r.genres}]\n      {first20} ...")
