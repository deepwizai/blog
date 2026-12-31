---
title: "KL divergence is not symmetric, and the reason is the expectation"
section: "shorts"
date: "2024-03-20"
authors: ["Sample author"]
topics: ["Information theory", "Probability"]
summary: "Which distribution you average over decides which mistakes get punished."
draft: true
---

$$
\mathrm{KL}(p \,\|\, q) = \E_{x \sim p}\!\left[\log \frac{p(x)}{q(x)}\right]
$$

The expectation is under $p$. Where $p$ has mass and $q$ has none, the penalty is infinite. Where $q$ has mass and $p$ has none, there is no penalty at all. Swap the arguments and the two cases swap with them.
