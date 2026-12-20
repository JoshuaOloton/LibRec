# Methodology: implementing LightFM with the WARP loss

*Insert into Chapter Three. It replaces the description of the hybrid as the proposed model. The TF-IDF content-based,
Pearson collaborative and weighted hybrid recommenders are now described as the **baselines** LightFM is compared
against. Section numbers are placeholders.*

## 3.x Overview

The proposed recommender is LightFM (Kula, 2015), trained with the WARP loss (Weston et al., 2011). It was implemented
in ten steps, summarised in Figure 3.x and detailed below. Training uses the LightFM 1.17 Python library offline.
Everything that runs when a patron opens the application (building feature vectors, scoring, ranking, explaining) is
written in TypeScript inside the LibRec web application. The evaluation harness uses exactly the same scoring code, so
the measured results describe the system patrons actually use.

```
 goodbooks-10k ─► (1) data preparation ─► (2) positive interactions ─┐
                                                                     ├─► (4) model configuration ─► (5) training (WARP)
 book metadata ─► (3) feature engineering (book + patron features) ──┘                                      │
                                                                                                            ▼
 (10) evaluation ◄── (9) retraining ◄── (8) recommendation + explanation ◄── (7) export + scoring ◄── (6) tuning
```
*Figure 3.x: LightFM implementation pipeline.*

## 3.x Step 1: Data preparation

LightFM uses the same cleaned dataset as every other configuration (Section 3.x): goodbooks-10k reduced to an English,
genre-labelled catalogue of **1,000 books**, **4,849 patrons** and **94,574 interactions** (58,540 explicit ratings from
1 to 5 and 36,034 simulated borrows). Each book carries its title, author, two or three genres from a 44-genre
whitelist, and a description fetched from Open Library or Google Books. Nothing about the data was changed for
LightFM, so the comparison with the baselines is fair.

## 3.x Step 2: Defining positive interactions

WARP learns from **positive** patron–book pairs and treats every other book as a potential negative. A distinct
(patron, book) pair is positive if the patron:

- rated the book **4 or 5**, or
- borrowed it without rating it.

Ratings of 1 to 3 are not treated as positives. This threshold is the same one the evaluation uses to decide that a
held-out book is relevant (a real rating of 4 or more), so the model is trained towards the same target it is tested
on. The positives form a binary patron × book interaction matrix *R*, with *Rᵤᵢ* = 1 for a positive pair and 0
otherwise.

## 3.x Step 3: Feature engineering

**Book features.** Every book is described by:

- an **identity feature** (`item:<id>`), which carries the collaborative signal;
- its **genres** (`genre:fantasy`, `genre:young-adult`, …);
- its **author** (`author:<name>`);
- optionally, its **ten most informative description terms** (`term:<stem>`), the terms with the highest TF-IDF weight
  in the book's text, produced by the same tokeniser and stemmer as the content-based baseline.

The identity, genre and author features each have weight 1. A term feature is weighted by its TF-IDF value. Three
book-feature sets were compared: *identity* only (pure matrix factorisation on the book side), *metadata*
(identity + genres + author) and *metadata + terms*.

**Patron features.** A patron is described by their history rather than by an identity feature:

- one feature `liked:<book>` for each book they liked (same rule as Step 2);
- one feature `likes-genre:<g>` for each genre of those books. Each liked book spreads a total weight of 1 over its
  genres, so the genre features together weigh as much as the book features.

If a patron has no liked book yet, all the books in their history are used instead. A **brand-new patron** with no
history is described by the genres they pick on the onboarding screen.

Describing patrons by their history has two practical advantages over per-patron identity features. First, the
application can compute a vector for any patron, including one who joined after the model was trained, from their
current history. A new rating changes their recommendations immediately, without retraining. Second, on the validation
data it was also more accurate (F1@10 0.054 against 0.046 on the first validation split, at 50 epochs).

**Normalisation.** Each book's and each patron's feature weights are divided by their sum (L1 normalisation), the
same normalisation LightFM's own `Dataset` class applies. A vector is therefore a weighted average of feature
embeddings.

## 3.x Step 4: Model configuration

The model was created as:

```python
LightFM(no_components=k, loss="warp", learning_rate=0.05,
        item_alpha=1e-6, user_alpha=1e-6, max_sampled=10,
        random_state=np.random.RandomState(seed))
```

The learning rate, `max_sampled` (the maximum number of negatives WARP draws before giving up on a positive) and the L2
penalties follow LightFM's documented WARP examples and were held fixed. The number of latent components *k*, the
number of training epochs and the book-feature set were tuned (Step 6).

## 3.x Step 5: Training with WARP

The interaction matrix *R*, the book-feature matrix (books × book features) and the patron-feature matrix (patrons ×
patron features) are passed to `fit_partial`, one epoch at a time. In each epoch LightFM visits every positive pair
(*u*, *i*) in random order, samples negatives until one violates the margin, estimates the rank of *i* from the number
of draws, and updates the embeddings and biases of the features of *u*, *i* and the violating negative *j* by a
rank-weighted gradient step (Section 2.x). The learning rate of each parameter adapts with Adagrad.

Training runs on a single thread, because the macOS build of LightFM has no OpenMP. A single thread with a fixed random
seed also makes every training run **reproducible**: the same seed and data give identical embeddings. The trainer
saves a snapshot at each requested epoch, so one run provides the models for every epoch count in the tuning grid.

```
Algorithm 1: training
Input: positive pairs R, book features F_I, patron features F_U, settings (k, epochs E, seed)
1  model ← LightFM(k, loss = WARP, learning_rate = 0.05, α = 1e-6, max_sampled = 10, seed)
2  for e = 1 … max(E):
3      model.fit_partial(R, user_features = F_U, item_features = F_I, epochs = 1)
4      if e ∈ E: save {feature names, embeddings eⱼ, biases bⱼ} for book and patron features
```

## 3.x Step 6: Hyperparameter tuning on a validation split

The settings were chosen without looking at the test data, under the same protocol used earlier to tune the hybrid's
weights. For each of the five evaluation seeds *s*, a validation split was carved out of that seed's **training** rows
(seed 1000 + *s*, same splitting rules). Every grid point was trained on the remaining training rows and scored on the
validation rows:

| Setting | Values tried |
|---|---|
| Book-feature set | identity, metadata, metadata + terms |
| Latent components *k* | 32, 64 |
| Epochs | 25, 50, 100, 150, 200, 300 |

The setting with the highest mean validation F1@10 over the five seeds was chosen. Ties went to fewer components, then
fewer epochs. The served model must be able to score books added after training, which only book metadata makes
possible, so **the proposed model was chosen among the two metadata feature sets**. The best *identity-only* setting
was kept as an **ablation** (`lightfm-mf`) to measure what the book metadata adds. The chosen setting was
**metadata + terms book features, k = 32, 200 epochs** (validation F1@10 0.0554). The ablation's best setting was
identity-only book features, k = 32, 100 epochs, which also reached 0.0554 (Chapter Four, Table 4.x).

## 3.x Step 7: Exporting the model and scoring in the application

After training, the learned embedding and bias of **every feature** are written to a JSON file, and the application
stores them in a `trained_models` table. Scoring re-implements LightFM's prediction rule in TypeScript:

  **qᵢ** = Σⱼ wᵢⱼ **eⱼ**, *bᵢ* = Σⱼ wᵢⱼ *bⱼ* (over book *i*'s normalised features)
  **pᵤ** = Σⱼ wᵤⱼ **eⱼ** (over patron *u*'s normalised features)
  score(*u*, *i*) = **pᵤ** · **qᵢ** + *bᵢ*

The patron bias *bᵤ* is the same for every book, so it does not change the ranking and is omitted. Book vectors are
computed once when the server starts, while a patron's vector is computed per request from their current history.
Features unknown to the model are ignored, so a book catalogued after training is scored from its genres, author and
terms alone. An automated test confirms that the TypeScript scores match LightFM's own `predict()` to within 10⁻⁴ (the
difference between 32-bit and 64-bit floating point).

## 3.x Step 8: Generating recommendations and explanations

```
Algorithm 2: recommend(patron u, N = 10)
1  H ← u's interaction history (one entry per distinct book)
2  if H is empty: features ← u's picked genres            (onboarding)
   else:          features ← liked books in H + their genres
3  pᵤ ← Σ normalised feature embeddings
4  for every book i not in H: score(i) ← pᵤ · qᵢ + bᵢ
5  L ← the N books with the highest score (ties by book id)
6  for each i in L: reason(i) ← the patron feature g maximising wᵤg (eg · qᵢ)
7  write one RecommendationLog row per item (source HYBRID, score, rank, reason), then return L
```

Because **pᵤ** is a weighted sum of feature embeddings, the score splits exactly into one contribution per patron
feature. The explanation (NFR1) is the feature with the largest contribution. If it is a liked book *X*, the reason
reads "Because you rated *X*" or "Similar to *X*, which you borrowed". If it is a genre, the reason reads "Matches your
interest in *genre*". The reason is therefore produced by the model's own arithmetic, not by a separate heuristic. For a
brand-new patron the list is limited to books in the picked genres.

## 3.x Step 9: Deployment and retraining

The command `npm run model:train` trains a model on every patron interaction in the database (staff accounts excluded)
with the chosen setting and seed 42, and stores it. The application loads the newest stored model at start-up. Between
retrains, new ratings and borrows take effect at once, because patron vectors come from current history, and new books
are scored from their features. Retraining is needed only to learn from a large batch of new activity. If no model has
been trained, the application falls back to the TF-IDF + Pearson hybrid, so the system always produces
recommendations.

## 3.x Step 10: Evaluation

LightFM was evaluated with the existing offline harness, under the protocol applied to every configuration:

- **Partitions.** Five seeded random partitions (seeds 1–5). About 20% of each patron's distinct books are held out,
  and every patron keeps at least two in training. Every configuration is trained and tested on identical partitions,
  using training data only.
- **Relevance.** A held-out book is relevant if the patron really rated it 4 or 5.
- **Metrics.** Precision@10, Recall@10 and F1@10 per patron, averaged, then reported as mean ± standard deviation over
  the five seeds. Results are also reported separately for cold-start patrons (fewer than 3 training books) and warm
  patrons.
- **Configurations.** LightFM (proposed); LightFM without book metadata (ablation); content-based (TF-IDF + cosine);
  collaborative (Pearson); the TF-IDF + Pearson hybrid with its initial and tuned weights; most-popular (sanity check).
- **Hypotheses.** H0: LightFM gives no significant improvement over the baselines. H1: it does. For each comparison,
  per-patron F1@10 differences are tested with the Wilcoxon signed-rank test in every seed, Holm-adjusted across the
  comparisons, at α = 0.05. H0 is rejected against a baseline only if LightFM is better and significant in all five
  seeds. A paired *t*-test on the seed means is reported as a robustness check.
