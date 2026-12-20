# Literature review: LightFM and the WARP loss

*Insert into Chapter Two, after the review of content-based, collaborative and hybrid filtering. Section numbers are
placeholders; renumber to fit the report.*

## 2.x Latent-factor models and matrix factorisation

Collaborative filtering methods that compare patrons directly, such as the Pearson user–user method reviewed above,
work on the raw rating matrix. They struggle when that matrix is sparse, because two patrons rarely share enough books
for a reliable correlation. **Latent-factor models** take a different approach. They assume that a patron's taste and a
book's character can each be summarised by a short vector of *k* hidden ("latent") factors, and that the patron's
preference for the book is the dot product of the two vectors. Matrix factorisation learns these vectors by
approximating the observed patron–book matrix *R* (*m* patrons × *n* books) as the product of two thin matrices,
*R* ≈ *P Q*ᵀ, where *P* is *m × k* and *Q* is *n × k*, with *k* far smaller than *m* or *n* (Koren, Bell & Volinsky,
2009). Because every patron and every book is described by the same *k* factors, two patrons with no book in common can
still be compared through the factors their books share. This is why factorisation copes better with sparsity than
neighbourhood methods, and why it became the leading technique after the Netflix Prize (Koren et al., 2009).

Two refinements matter for a library. The first is **implicit feedback**. Libraries mostly record borrowing, not
explicit ratings, and a borrow says that a patron was interested but nothing about books they never borrowed. Hu, Koren
and Volinsky (2008) showed that factorisation can be adapted to such positive-only data. The second is **learning to
rank**. A recommender is judged by the order of the short list it shows, not by how accurately it predicts a rating, so
it is better to train the model to rank books than to reproduce rating values. Bayesian Personalised Ranking (BPR)
does this by learning from pairs: for a patron *u*, a book *i* they interacted with should score higher than a book *j*
they did not (Rendle, Freudenthaler, Gantner & Schmidt-Thieme, 2009).

Plain matrix factorisation has one serious weakness, the **cold-start problem**. A patron or book with no interactions
has no learned vector, so it cannot be recommended or receive recommendations. Content-based filtering does not have
this problem, because it relies on descriptive features such as genre, author and description. This is the gap that
hybrid recommenders try to close (Burke, 2002).

## 2.x LightFM: a hybrid latent-factor model

LightFM (Kula, 2015) is a hybrid matrix-factorisation model built to perform well in both the cold-start and the
warm-start case. Its central idea is that **patrons and books are represented by their features, not by their
identities alone**. Each feature has its own learned embedding vector and bias. A feature can be a genre ("fantasy"),
an author, a word from the description, or the identity of the book itself. A book's latent vector is the sum of the
embeddings of its features, and a patron's latent vector is formed in the same way:

- Book *i* with feature set *fᵢ*: **qᵢ** = Σ_{j ∈ fᵢ} **eⱼᴵ**, and bias *bᵢ* = Σ_{j ∈ fᵢ} *bⱼᴵ*
- Patron *u* with feature set *fᵤ*: **pᵤ** = Σ_{j ∈ fᵤ} **eⱼᵁ**, and bias *bᵤ* = Σ_{j ∈ fᵤ} *bⱼᵁ*

The predicted preference of patron *u* for book *i* is the dot product of the two vectors plus the two biases:

  r̂ᵤᵢ = f(**pᵤ** · **qᵢ** + *bᵤ* + *bᵢ*)

Here *f* is the logistic function when the model is trained to predict probabilities, and the identity function when it
is trained to rank, as it is with WARP (Kula, 2015). In practice each patron's and each book's feature weights are
usually normalised to sum to one, so a vector is a weighted average of its feature embeddings.

This construction makes LightFM a family of models rather than a single one:

- If the only feature of each book and patron is its own identity, LightFM reduces to standard matrix factorisation.
- If identity features are left out and only descriptive features are used, it behaves like a content-based model whose
  similarity is learned from interaction data instead of being fixed in advance, as cosine similarity over TF-IDF is.
- With both, it is a **hybrid**. Collaborative information flows through the identity features, and content information
  through the descriptive features. Because the embeddings of shared features are learned from every patron who
  interacted with books carrying them, a book with no interactions still has a usable vector built from its genre and
  author embeddings. This addresses the item cold-start problem directly (Kula, 2015).

The same applies on the patron side. A patron can be described by features such as the genres they have chosen, so a
new patron who has not borrowed anything yet can still be placed in the latent space.

Kula (2015) evaluated LightFM on two datasets, MovieLens and a CrossValidated (StackExchange) question-answering set.
In the cold-start setting it outperformed both a pure collaborative factorisation model and a content-based model. In
the warm setting it did at least as well as pure factorisation. He also reported that the learned feature embeddings
group related concepts together, with similar tags lying close to each other in the latent space. LightFM is related to
the factorisation machine (Rendle, 2010), which also models interactions between feature embeddings. LightFM restricts
those interactions to pairs of one patron feature and one book feature, which keeps training and prediction fast.

## 2.x The WARP loss

A latent-factor model is only as good as the objective it is trained on. LightFM supports several loss functions:
logistic loss, BPR and WARP. **WARP (Weighted Approximate-Rank Pairwise)** was introduced by Weston, Bengio and Usunier
(2011) for image annotation, a task with the same structure as recommendation: from a very large set of possible
labels, return a short list whose top few must be correct. WARP builds on the ordered weighted pairwise
classification framework of Usunier, Buffoni and Gallinari (2009).

WARP optimises the **top of the ranked list**. For a patron *u* and a positive book *i* (one they liked), training
proceeds as follows:

1. Draw negative books *j* (books the patron has not interacted with) at random, one at a time, until one violates the
   margin, that is, until **pᵤ · qⱼ + bⱼ > pᵤ · qᵢ + bᵢ − 1**, or until a maximum number of draws is reached
   (`max_sampled` in LightFM). If no violating negative is found, the pair is skipped. The positive is already ranked
   well, so there is nothing to correct.
2. If the first violator is found after *N* draws among *|J|* candidate negatives, the rank of the positive book is
   estimated as **rank(i) ≈ ⌊(|J| − 1) / N⌋**. A violator found quickly means many books outrank *i*, so its estimated
   rank is poor. A violator found only after many draws means *i* is already near the top.
3. The pairwise hinge loss **|1 − r̂ᵤᵢ + r̂ᵤⱼ|₊** is minimised by a gradient step, scaled by the weight
   **L(rank(i)) = Σ_{k=1}^{rank(i)} 1/k**. This weight grows with the estimated rank, so a positive book that is
   buried deep in the list gets a large update, while one already near the top gets a small one.

The effect is that WARP concentrates learning where it changes the top of the list, which is what precision@k and
recall@k measure. Its sampling procedure also makes each update cheap, even with many books, because it rarely scores
the whole catalogue. Weston et al. (2011) showed that WARP outperformed pairwise losses that treat every rank position
equally. LightFM's documentation recommends WARP when only positive interactions are available and precision at the
top of the list is the goal. LightFM trains with stochastic gradient descent using a
per-parameter adaptive learning rate (Adagrad; Duchi, Hazan & Singer, 2011), with optional L2 regularisation on the
patron-feature and book-feature embeddings.

## 2.x Why LightFM with WARP suits an academic library

The properties above map onto the library problem this project addresses:

- **Sparse, positive-only data.** Library circulation data is mostly borrows, and each patron borrows a small fraction
  of the collection. WARP learns from positive interactions and sampled negatives, so it does not need explicit
  ratings, and it can use ratings where they exist by treating a high rating as a positive.
- **Cold-start patrons and books.** New students arrive every session, and new books are catalogued continually. LightFM
  builds vectors from features such as genre, author and description, so a new book can be recommended, and a new patron
  can be served from a few chosen subjects, without retraining.
- **One model instead of two plus a rule.** The hybrid reviewed earlier combines separately computed content and
  collaborative scores with a switching rule and hand-tuned weights. LightFM learns how much to rely on each kind of
  information from the data, in a single objective.
- **A short, ranked list.** A patron looks at the first few recommendations, and WARP optimises exactly that part of the
  ranking.

LightFM also has limitations that the evaluation has to respect. It has hyperparameters to tune: the number of latent
components, the number of training epochs, the learning rate and the regularisation. Its latent factors are not
directly interpretable, although, as Chapter Three shows, the additive structure of the model allows each
recommendation to be explained by the patron feature that contributed most to its score. It is also only one of several
possible hybrids, so its benefit must be shown empirically against simpler baselines on the same data. That comparison
is the subject of this project.

## References (add to the reference list)

- Burke, R. (2002). Hybrid recommender systems: Survey and experiments. *User Modeling and User-Adapted Interaction,
  12*(4), 331–370.
- Duchi, J., Hazan, E., & Singer, Y. (2011). Adaptive subgradient methods for online learning and stochastic
  optimization. *Journal of Machine Learning Research, 12*, 2121–2159.
- Hu, Y., Koren, Y., & Volinsky, C. (2008). Collaborative filtering for implicit feedback datasets. In *Proceedings of
  the 8th IEEE International Conference on Data Mining (ICDM)* (pp. 263–272).
- Koren, Y., Bell, R., & Volinsky, C. (2009). Matrix factorization techniques for recommender systems. *Computer,
  42*(8), 30–37.
- Kula, M. (2015). Metadata embeddings for user and item cold-start recommendations. In *Proceedings of the 2nd
  Workshop on New Trends on Content-Based Recommender Systems (CBRecSys 2015), co-located with RecSys 2015*. CEUR
  Workshop Proceedings, Vol. 1448. arXiv:1507.08439.
- Rendle, S. (2010). Factorization machines. In *Proceedings of the 10th IEEE International Conference on Data Mining
  (ICDM)* (pp. 995–1000).
- Rendle, S., Freudenthaler, C., Gantner, Z., & Schmidt-Thieme, L. (2009). BPR: Bayesian personalized ranking from
  implicit feedback. In *Proceedings of the 25th Conference on Uncertainty in Artificial Intelligence (UAI)*
  (pp. 452–461).
- Usunier, N., Buffoni, D., & Gallinari, P. (2009). Ranking with ordered weighted pairwise classification. In
  *Proceedings of the 26th International Conference on Machine Learning (ICML)* (pp. 1057–1064).
- Weston, J., Bengio, S., & Usunier, N. (2011). WSABIE: Scaling up to large vocabulary image annotation. In
  *Proceedings of the 22nd International Joint Conference on Artificial Intelligence (IJCAI)* (pp. 2764–2770).
