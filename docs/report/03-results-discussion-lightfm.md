# Results and discussion: LightFM with the WARP loss

*Insert into Chapter Four. Section, table and figure numbers are placeholders. Every number below is copied from the
generated evaluation outputs: `results/RESULTS.md`, `results/lightfm-io.md`, `results/eval-final.json` and
`results/significance.json`. If the experiments are re-run, take the numbers from those files again.*

## 4.x Experimental setting

All configurations were evaluated on the same data and the same partitions. The dataset has 1,000 books, 4,849 patrons
and 94,574 interactions. For each of five seeds (1 to 5), the interactions were split at random into 80% training and
20% test, and every test patron kept training interactions. LightFM's settings and the hybrid's weights were chosen on
a validation split carved from each seed's training rows (seed 1000 + s), so no test row was used for tuning. A test
book counts as relevant when the patron rated it 4 or 5. Each method recommends 10 unseen books per patron, and
Precision@10, Recall@10 and F1@10 are averaged over the patrons evaluated in each seed (about 3,551). The tables report
the mean ± standard deviation over the five seeds.

The methods compared are:

| Method | Role |
|---|---|
| LightFM, WARP (proposed) | Hybrid latent-factor model, book features = identity + genres + author + top TF-IDF terms |
| LightFM without book metadata | Ablation: the same model with identity features only (pure matrix factorisation) |
| TF-IDF + Pearson hybrid, tuned (0.8 / 0.2) | The earlier proposed system, with weights tuned on validation |
| TF-IDF + Pearson hybrid, initial (0.35 / 0.65) | The same hybrid with the weights first proposed |
| Content-based (TF-IDF + cosine) | Baseline |
| Collaborative (Pearson user–user) | Baseline |
| Most popular | Sanity check |

## 4.x Input data

The supervisor asked for the model's input data to be shown. Table 4.x describes what LightFM receives in one training
run (seed 1's training partition, with the chosen setting).

*Table 4.x: LightFM input data (seed 1 training partition).*

| Input | Value |
|---|---|
| Training interaction rows (ratings + borrows) | 75,577 |
| Patrons | 4,849 (4,741 with at least one positive) |
| Books | 1,000 |
| Positive (patron, book) pairs | 35,400 (rated ≥ 4, or borrowed without a rating) |
| Density of the positive matrix | 0.730% |
| Distinct book features | 6,138 (item: 1,000, genre: 44, author: 621, term: 4,473); 14.8 per book on average |
| Distinct patron features | 1,043 (liked book: 999, liked genre: 44); 17.8 per patron on average |

The positive matrix is very sparse: fewer than 1 in 100 patron–book cells are filled. This is the setting in which a
pure collaborative method struggles and side information (genres, authors, description terms) is expected to help.

Each book enters the model as a weighted list of features. For example, the feature row of *The Hunger Games* after L1
normalisation is:

| Feature | Weight |
|---|---|
| `item:1` (the book's own identity) | 0.1455 |
| `genre:young-adult` | 0.1455 |
| `genre:dystopian` | 0.1455 |
| `genre:fantasy` | 0.1455 |
| `author:suzanne collins` | 0.1455 |
| `term:capitol` | 0.0365 |
| `term:district` | 0.0365 |
| `term:katniss` | 0.0365 |
| `term:twelv` | 0.0270 |
| `term:game` | 0.0265 |
| `term:sister`, `term:surviv`, `term:everdeen`, `term:particip`, `term:place` | 0.0232 to 0.0213 |

The terms are stemmed tokens from the book's description ("twelv" is the stem of "twelve"), weighted by TF-IDF, so they
carry less weight than the identity, genre and author features. A patron enters the model as the books they liked and
the genres of those books. A brand-new patron with no history is represented only by the genres they pick at sign-up.

## 4.x Output data

Training produces two embedding matrices and their biases:

- a **book-feature embedding matrix** of 6,138 × 32 and a **patron-feature embedding matrix** of 1,043 × 32;
- one bias per feature;
- in total **236,973 learned parameters**, trained in **18.2 seconds** on one CPU thread.

These matrices are exported as JSON, stored in the database, and loaded by the web application. A patron's vector
*p_u* and a book's vector *q_i* are the weighted sums of their feature embeddings, and the score is

  score(u, i) = p_u · q_i + b_i (+ b_u, which is the same for every book and so does not change the ranking).

The output the patron sees is the 10 unseen books with the highest scores, each with a one-line reason. The reason is
the patron feature that contributes most to that book's score. Three worked examples follow.

**Example 1: a warm patron (patron 370).** Training history: *The Cuckoo's Calling* (borrowed), *Atlantis Found*
(rated 4), *Raise the Titanic!* (5), *Valhalla Rising* (4), *Trojan Odyssey* (3) and *Pacific Vortex!* (3), mostly
adventure–thriller–mystery. The held-out book the patron rated highly was *Iceberg*.

*Table 4.x: LightFM output for patron 370.*

| Rank | Book | Score | Reason shown | Hit |
|---|---|---|---|---|
| 1 | *Inca Gold* (Clive Cussler) | 8.4632 | Matches your interest in adventure | |
| 2 | *Iceberg* (Clive Cussler) | 7.5666 | Matches your interest in adventure | yes |
| 3 | *Patriot Games* (Tom Clancy) | 6.9360 | Matches your interest in adventure | |
| 4 | *Congo* (Michael Crichton) | 6.2926 | Matches your interest in thriller | |
| 5 | *The Six Sacred Stones* (Matthew Reilly) | 6.0962 | Matches your interest in adventure | |
| 6 | *The Bourne Supremacy* (Robert Ludlum) | 5.9749 | Matches your interest in adventure | |
| 7 | *The Beach* (Alex Garland) | 5.9530 | Matches your interest in adventure | |
| 8 | *The Last Oracle* (James Rollins) | 5.9472 | Matches your interest in adventure | |
| 9 | *The Black Echo* (Michael Connelly) | 5.7103 | Matches your interest in mystery | |
| 10 | *Flight of the Old Dog* (Dale Brown) | 5.6069 | Matches your interest in thriller | |

Precision@10 = 1/10 = 0.10 and Recall@10 = 1/1 = 1.00. The model ranks two Clive Cussler novels at the top: the
author feature and the co-reading pattern both point to them.

**Example 2: a cold-start patron (patron 2754).** Only two training books: *The Power of Now* (rated 5) and *The Blade
Itself* (rated 4). The held-out book was *A New Earth*. LightFM ranked it first (score 6.7851, reason "Matches your
interest in religion"), so Precision@10 = 0.10 and Recall@10 = 1.00. The list mixes both of the patron's interests:
spiritual and self-help titles (*Illusions*, *The Four Agreements*, *The Secret*) and epic fantasy (*The Lies of Locke
Lamora*, reason "Because you rated *The Blade Itself*"; *The Way of Kings*). With two books, the hybrid baseline falls
back to content-based filtering alone, while LightFM still uses what other readers of those two books liked.

**Example 3: a brand-new patron who picked fantasy and young-adult.** With no history at all, the patron vector is built
from the two picked genres. The top five are *Clockwork Prince* (11.3953), *The House of Hades* (11.2211), *The Mark
of Athena* (11.0874), *Scarlet* (10.7672) and *The Son of Neptune* (10.7425): all young-adult fantasy. This is how the
application meets NFR2 (a first recommendation within three interactions) without a separate cold-start rule.

## 4.x Evaluation results

### Tuning on the validation split

Book feature sets (metadata, metadata + terms, identity), 32 or 64 latent components, and 25 to 300 epochs were
compared on validation F1@10 (Figure 4.x, `results/charts/lightfm-sweep.png`). The learning rate (0.05), max_sampled
(10) and L2 penalties (1e-6) were held at LightFM's documented defaults.

*Table 4.x: validation F1@10 (mean over five seeds).*

| Book features | Components | 25 | 50 | 100 | 150 | 200 | 300 epochs |
|---|---|---|---|---|---|---|---|
| metadata | 32 | 0.0465 | 0.0502 | 0.0532 | 0.0543 | 0.0547 | 0.0548 |
| metadata | 64 | 0.0498 | 0.0533 | 0.0546 | 0.0551 | 0.0549 | 0.0546 |
| metadata + terms | 32 | 0.0473 | 0.0511 | 0.0545 | 0.0552 | **0.0554** (chosen) | 0.0553 |
| metadata + terms | 64 | 0.0496 | 0.0534 | 0.0551 | 0.0550 | 0.0545 | 0.0537 |
| identity | 32 | 0.0510 | 0.0549 | **0.0554** (ablation) | 0.0544 | 0.0529 | 0.0502 |
| identity | 64 | 0.0535 | 0.0553 | 0.0538 | 0.0518 | 0.0497 | 0.0463 |

The chosen model uses metadata + terms, 32 components and 200 epochs (validation F1@10 0.0554 ± 0.0016). The model was
chosen only among feature sets that include book metadata, because only metadata lets the served model score a book
added to the catalogue after training. The best identity-only setting (32 components, 100 epochs, 0.0554 ± 0.0013) is
kept as the ablation. Two patterns stand out: identity-only models peak early and then overfit (F1 falls from 0.0554 at
100 epochs to 0.0463 at 300 with 64 components), whereas the metadata models keep improving up to 150 to 300 epochs.
Shared features act as a regulariser. For comparison, the tuned hybrid's best validation F1@10 was 0.0459 ± 0.0009.

### Test results

*Table 4.x: test results, all evaluated patrons (about 3,551 per seed).*

| Method | Precision@10 | Recall@10 | F1@10 |
|---|---|---|---|
| **LightFM, WARP (proposed)** | 0.0430 ± 0.0009 | 0.2525 ± 0.0069 | 0.0696 ± 0.0015 |
| LightFM without book metadata (ablation) | 0.0440 ± 0.0009 | 0.2598 ± 0.0062 | 0.0713 ± 0.0014 |
| TF-IDF + Pearson hybrid, tuned (0.8 / 0.2) | 0.0338 ± 0.0007 | 0.1989 ± 0.0042 | 0.0548 ± 0.0011 |
| Content-based (TF-IDF + cosine) | 0.0309 ± 0.0006 | 0.1853 ± 0.0021 | 0.0502 ± 0.0008 |
| TF-IDF + Pearson hybrid, initial (0.35 / 0.65) | 0.0276 ± 0.0006 | 0.1740 ± 0.0035 | 0.0452 ± 0.0010 |
| Collaborative (Pearson) | 0.0070 ± 0.0004 | 0.0414 ± 0.0020 | 0.0114 ± 0.0006 |
| Most popular (sanity check) | 0.0026 ± 0.0003 | 0.0124 ± 0.0023 | 0.0041 ± 0.0005 |

*Table 4.x: F1@10 by patron segment.*

| Method | Cold-start (< 3 training books, ≈ 216 per seed) | Warm (≥ 3, ≈ 3,335 per seed) |
|---|---|---|
| **LightFM, WARP (proposed)** | 0.0620 ± 0.0033 | 0.0701 ± 0.0015 |
| LightFM without book metadata (ablation) | 0.0684 ± 0.0021 | 0.0715 ± 0.0015 |
| TF-IDF + Pearson hybrid, tuned | 0.0459 ± 0.0024 | 0.0553 ± 0.0013 |
| Content-based | 0.0459 ± 0.0024 | 0.0505 ± 0.0009 |
| TF-IDF + Pearson hybrid, initial | 0.0459 ± 0.0024 | 0.0452 ± 0.0012 |
| Collaborative | 0.0000 ± 0.0000 | 0.0121 ± 0.0006 |
| Most popular | 0.0014 ± 0.0012 | 0.0043 ± 0.0006 |

In the cold-start segment the three hybrid and content rows are identical. This is expected: the hybrid's switching
rule serves content-based recommendations to patrons with fewer than three training books.

LightFM's F1@10 of 0.0696 is 0.0148 higher than the strongest baseline, the tuned hybrid (0.0548), a relative gain of
**27.0%**. It is 0.0194 higher than content-based filtering and 0.0582 higher than collaborative filtering. Absolute
precision is low for every method (about 4 relevant books in 100 recommended), which is normal for top-N evaluation on
sparse data: most patrons have only one or two relevant books in the test set, so even a perfect hit rate cannot raise
precision much. Recall@10 is the more readable figure: LightFM finds about a quarter (25.3%) of a patron's held-out
favourites in a list of ten, against about a fifth (19.9%) for the tuned hybrid.

### Statistical significance

The protocol was fixed before the tests were run. For each seed, a Wilcoxon signed-rank test compared per-patron
F1@10 differences, paired by patron, with a Holm correction across six comparisons (α = 0.05). H0 is rejected against a
baseline only if LightFM is better and significant in **every** seed. A paired *t*-test on the five seed means is
reported as a robustness check.

*Table 4.x: significance tests, all evaluated patrons.*

| Comparison | Mean F1@10 difference | Wilcoxon *p* (Holm), range over seeds | Seeds significant | Decision |
|---|---|---|---|---|
| LightFM vs hybrid (tuned) | +0.0148 | 5.9e-22 to 2.1e-16 | 5 of 5 | H0 rejected |
| LightFM vs content-based | +0.0194 | 1.2e-35 to 1.0e-25 | 5 of 5 | H0 rejected |
| LightFM vs collaborative | +0.0582 | 2.1e-177 to 3.7e-165 | 5 of 5 | H0 rejected |
| LightFM vs ablation (no metadata) | −0.0017 | 0.020 to 0.626 | 3 of 5 (lower) | No consistent difference |
| Hybrid (tuned) vs content-based | +0.0046 | 1.0e-12 to 1.0e-6 | 5 of 5 | Better |
| Hybrid (initial) vs content-based | −0.0049 | 3.0e-6 to 9.6e-4 | 5 of 5 | Worse |

**Verdict.** LightFM is significantly better than every baseline, the strongest included, in all five seeds. H0 ("LightFM
gives no significant improvement over the baselines") is therefore **rejected in favour of H1**.

Two cautions apply to how strong this looks. First, many patrons score the same under both methods (usually F1 = 0 for
both), so the Wilcoxon test ranks only the 27% to 29% of patrons whose scores differ. The mean difference over all
patrons (+0.0148 F1@10) is the practical size of the gain. Second, the five seeds re-partition the same patrons and
books, so they are not independent replications. The very small across-seed *t*-test *p*-values are best read as
"the sign of the difference is the same in every seed".

## 4.x Discussion

**Why LightFM wins.** The TF-IDF + Pearson hybrid combines two separate scores with a fixed weight and a hand-written
switching rule. LightFM places patrons' liked books, their genres and the books' metadata in one latent space and learns
from the data how much each kind of evidence matters. The WARP loss also optimises the top of the ranked list directly,
which is what Precision@N and Recall@N measure, whereas the baselines rank by a similarity or a predicted rating. The
largest gap is against Pearson collaborative filtering (F1@10 0.0114), which needs at least three co-rated books with a
neighbour; many patrons on this sparse data have no such neighbour. LightFM avoids this because a patron is described
by features shared with other patrons rather than by direct overlap.

**Cold-start patrons.** For patrons with fewer than three training books, LightFM scores 0.0620 against 0.0459 for
content-based filtering (+0.0161, about 35% higher). The difference is in LightFM's favour in all five seeds but
significant in only four (seed 1: Holm *p* = 0.648), so it does not meet the pre-stated rule on its own. The segment
is small (about 216 patrons per seed, and only about 40 of them score differently under the two methods), so the test
has little power there. The worked example of patron 2754 shows the mechanism: two liked books already connect the
patron to what other readers of those books liked, which a content-only profile cannot do.

**The ablation: book metadata did not improve accuracy.** The model without book metadata (identity features only) is
slightly better on the test set: F1@10 0.0713 against 0.0696, −0.0017. The full model is lower in every seed, but the
difference is significant in only three of five, so by the pre-stated rule there is no consistent significant
difference. The gap is wider for cold-start patrons (0.0684 against 0.0620). This result should be reported as found:
on this dataset, where every book has many ratings, the collaborative signal alone is enough, and genres, authors and
description terms add no accuracy. Metadata is still kept in the served model for two reasons. It lets the system score
a book added to the catalogue after training (an item cold-start case that this benchmark cannot measure, because
every benchmark book has ratings), and it made training more stable (the identity-only model overfits after 100 epochs,
Table 4.x). What gives LightFM its advantage over the baselines is therefore mainly the learned latent factors and the
WARP ranking loss, not the book metadata.

**Explanations.** Every recommendation carries a reason (NFR1), taken from the patron feature that contributes most to
the score. In practice most reasons are genre reasons ("Matches your interest in adventure"), as Example 1 shows: genre
features are shared by many liked books, so they accumulate weight. The reasons are faithful to the model, but they
can read as repetitive. Preferring the most influential liked book when its share is close to the genre's share is a
possible refinement for future work.

**The earlier hybrid, for context.** With the initially proposed weights (0.35 content / 0.65 collaborative), the
TF-IDF + Pearson hybrid is significantly *worse* than content-based filtering alone (0.0452 against 0.0502). With
weights tuned on validation (0.8 / 0.2) it becomes significantly better (0.0548, +9.2%). LightFM improves on that tuned
hybrid by a further 27.0%.

## 4.x Limitations

1. **Simulated borrows and synthetic timestamps.** 38% of the interactions are simulated borrows generated from each
   patron's top genres. They are never counted as relevant, but they enter training histories and so favour
   genre-aware methods. Timestamps are synthetic, so nothing temporal can be concluded.
2. **Validation and test share patrons.** No test row was used for tuning, but validation rows come from the same
   patrons, so the tuned results (LightFM's and the hybrid's) are somewhat optimistic. LightFM also had a larger tuning
   grid (36 settings against 11 weight pairs for the hybrid), which gives it more room to fit the validation data.
3. **Fixed settings and representation.** The learning rate, max_sampled and L2 penalties were held at LightFM's
   defaults, and the patron representation (liked books + genres instead of a per-patron identity) was chosen on one
   validation split before the sweep. Other choices could do better or worse.
4. **One dataset.** 1,000 books and 4,849 patrons from a public ratings dataset (goodbooks-10k), not a real library's
   circulation records. The results describe this dataset and protocol.
5. **Item cold-start is not measured.** Every book in the benchmark has ratings, so the benefit of book metadata for
   new books is argued from the model's design, not demonstrated by the evaluation.

## 4.x Summary

LightFM trained with the WARP loss achieved F1@10 0.0696 ± 0.0015, Precision@10 0.0430 and Recall@10 0.2525. It
outperformed the tuned TF-IDF + Pearson hybrid (0.0548), content-based filtering (0.0502) and Pearson collaborative
filtering (0.0114), significantly so in every seed, and H0 was rejected. Its advantage held for both warm and
cold-start patrons, although the cold-start gain was significant in only four of five seeds. The ablation showed that
the gain comes from the learned latent factors and the ranking loss rather than from book metadata, which is kept for
new books and training stability.
