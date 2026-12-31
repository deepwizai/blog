---
title: "Why batches four times larger only halve the noise"
section: "shorts"
date: "2024-04-11"
authors: ["Sample author"]
topics: ["Optimisation", "Probability"]
summary: "The variance of a mean, in one line, and what it says about picking a batch size."
draft: true
---

For independent samples with variance $\sigma^2$,

$$
\operatorname{Var}\Bigl(\tfrac1n \sum_{i=1}^n X_i\Bigr) = \frac{1}{n^2}\sum_{i=1}^n \operatorname{Var}(X_i) = \frac{\sigma^2}{n}.
$$

The standard error shrinks like $1/\sqrt{n}$, so halving the noise of a gradient estimate takes four times the batch.
