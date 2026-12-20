"""
Train a LightFM model with the WARP loss and write its learned parameters as JSON (DECISIONS 2026-12-20).

This script only trains. Feature engineering and scoring live in TypeScript (lib/recommender/lightfm.ts), so the app
and the evaluation harness score with the same code. The TypeScript side writes three CSV files:

  interactions.csv   user_id,book_id                 one row per positive (patron, book) pair
  item_features.csv  book_id,feature,weight          one row per (book, feature); every book needs at least one row
  user_features.csv  user_id,feature,weight          one row per (patron, feature); every patron in interactions.csv

Each feature row is L1-normalised (weights divided by their sum), the same normalisation lightfm.data.Dataset applies
and lib/recommender/lightfm.ts repeats at scoring time. The model is single-threaded and seeded, so a run is
reproducible.

Output: one JSON file per checkpoint epoch, `<out>/epoch-<e>.json`, holding the per-feature embeddings and biases.

  scripts/ml/.venv/bin/python scripts/ml/train_lightfm.py --data DIR --out DIR --components 32 --epochs 10,20,30 --seed 1
"""

import argparse
import csv
import json
import os
import time
import warnings

import numpy as np
import scipy.sparse as sp
from sklearn.preprocessing import normalize

warnings.filterwarnings("ignore", message="LightFM was compiled without OpenMP support")
from lightfm import LightFM  # noqa: E402


def read_features(path, key):
    """Return (entity ids in file order, feature names sorted, L1-normalised CSR matrix)."""
    rows = []
    with open(path, newline="") as fh:
        for r in csv.DictReader(fh):
            rows.append((int(r[key]), r["feature"], float(r["weight"])))
    entities = sorted({e for e, _, _ in rows})
    features = sorted({f for _, f, _ in rows})
    e_index = {e: i for i, e in enumerate(entities)}
    f_index = {f: i for i, f in enumerate(features)}
    data = [w for _, _, w in rows]
    ri = [e_index[e] for e, _, _ in rows]
    ci = [f_index[f] for _, f, _ in rows]
    m = sp.csr_matrix((data, (ri, ci)), shape=(len(entities), len(features)), dtype=np.float32)
    m.sum_duplicates()
    return entities, features, normalize(m, norm="l1", axis=1).astype(np.float32)


def rounded(a, places=6):
    return [round(float(x), places) for x in a]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--data", required=True, help="directory with the three CSV files")
    p.add_argument("--out", required=True, help="directory for epoch-<e>.json")
    p.add_argument("--components", type=int, default=32)
    p.add_argument("--epochs", default="30", help="comma-separated checkpoint epochs, e.g. 10,20,30")
    p.add_argument("--learning-rate", type=float, default=0.05)
    p.add_argument("--item-alpha", type=float, default=1e-6)
    p.add_argument("--user-alpha", type=float, default=1e-6)
    p.add_argument("--max-sampled", type=int, default=10)
    p.add_argument("--seed", type=int, default=1)
    p.add_argument(
        "--check-users",
        type=int,
        default=0,
        help="also store model.predict() for the first N patrons and every book (a parity check for the TS scorer)",
    )
    a = p.parse_args()

    items, item_feature_names, item_features = read_features(os.path.join(a.data, "item_features.csv"), "book_id")
    users, user_feature_names, user_features = read_features(os.path.join(a.data, "user_features.csv"), "user_id")
    item_index = {b: i for i, b in enumerate(items)}
    user_index = {u: i for i, u in enumerate(users)}

    ri, ci = [], []
    with open(os.path.join(a.data, "interactions.csv"), newline="") as fh:
        for r in csv.DictReader(fh):
            ri.append(user_index[int(r["user_id"])])
            ci.append(item_index[int(r["book_id"])])
    interactions = sp.coo_matrix(
        (np.ones(len(ri), dtype=np.float32), (ri, ci)), shape=(len(users), len(items))
    ).tocsr().tocoo()  # duplicates collapse
    interactions.data[:] = 1.0

    model = LightFM(
        no_components=a.components,
        loss="warp",
        learning_rate=a.learning_rate,
        item_alpha=a.item_alpha,
        user_alpha=a.user_alpha,
        max_sampled=a.max_sampled,
        random_state=np.random.RandomState(a.seed),
    )

    checkpoints = sorted({int(e) for e in a.epochs.split(",")})
    os.makedirs(a.out, exist_ok=True)
    started = time.time()
    done = 0
    for target in checkpoints:
        model.fit_partial(
            interactions,
            user_features=user_features,
            item_features=item_features,
            epochs=target - done,
            num_threads=1,
        )
        done = target
        out = {
            "format": "librec-lightfm/1",
            "loss": "warp",
            "noComponents": a.components,
            "epochs": done,
            "learningRate": a.learning_rate,
            "itemAlpha": a.item_alpha,
            "userAlpha": a.user_alpha,
            "maxSampled": a.max_sampled,
            "seed": a.seed,
            "trainedOn": {"users": len(users), "items": len(items), "positives": int(interactions.nnz)},
            "itemFeatures": item_feature_names,
            "itemBiases": rounded(model.item_biases),
            "itemEmbeddings": [rounded(v) for v in model.item_embeddings],
            "userFeatures": user_feature_names,
            "userBiases": rounded(model.user_biases),
            "userEmbeddings": [rounded(v) for v in model.user_embeddings],
        }
        if a.check_users > 0:
            check = users[: a.check_users]
            n_items = len(items)
            out["predictionCheck"] = {
                "userIds": check,
                "bookIds": items,
                "scores": [
                    rounded(
                        model.predict(
                            np.full(n_items, user_index[u], dtype=np.int32),
                            np.arange(n_items, dtype=np.int32),
                            user_features=user_features,
                            item_features=item_features,
                        )
                    )
                    for u in check
                ],
            }
        with open(os.path.join(a.out, f"epoch-{done}.json"), "w") as fh:
            json.dump(out, fh, separators=(",", ":"))
        print(f"epoch {done}: {time.time() - started:.1f}s", flush=True)


if __name__ == "__main__":
    main()
