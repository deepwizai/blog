---
title: "What temperature does to a softmax"
section: "shorts"
date: "2024-05-02"
authors: ["Sample author"]
topics: ["Softmax", "Calibration"]
summary: "Dividing logits by a constant changes the confidence of a classifier and leaves its accuracy alone."
draft: true
---

Dividing the logits by a temperature $T$ before the softmax gives

$$
p_i = \frac{\exp(z_i / T)}{\sum_j \exp(z_j / T)}.
$$

As $T \to 0$ all the mass moves to the largest logit. As $T \to \infty$ every class gets $1/K$. Nothing about the ranking changes, so accuracy stays the same. Only the confidence moves.
