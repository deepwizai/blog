---
title: "How to write a post: everything the tool can do"
section: "blogs"
date: "2024-07-01"
authors: ["DeepwizAI"]
topics: ["Writing guide"]
summary: "A working example of equations, theorems, GIFs, code, tables and references. Open it in the writing tool and copy whatever you need."
draft: true
---

This page is a normal post. Each section shows a feature on the page, and the text that produced it is in the editor.

## Text

Write in Markdown: **bold**, *italics*, `code`, and [links](https://arxiv.org). You can also paste from Google Docs, Word or Notion, and headings, lists, links and tables carry over.

- Leave an empty line between paragraphs
- Start a line with `##` for a section and `###` for a subsection
- Sections build the contents list on their own

## Equations

Inline maths goes between single dollars, like $\theta_{t+1} = \theta_t - \eta \nabla L(\theta_t)$. Display maths goes between double dollars:

$$
v_{t+1} = \beta v_t + \nabla L(\theta_t)
$$

Add `\label{...}` to number an equation, then point to it with `\eqref{...}`. Only labelled equations get a number.

$$
\theta_{t+1} = \theta_t - \eta\, v_{t+1}
\label{eq:momentum}
$$

Setting $\beta = 0$ in \eqref{eq:momentum} gives back plain gradient descent. LaTeX environments can be pasted straight from Overleaf:

\begin{align}
L(\theta) &= \E_{x \sim p}\left[\ell(f_\theta(x), y)\right] \\
\nabla L(\theta) &= \E_{x \sim p}\left[\nabla_\theta\, \ell(f_\theta(x), y)\right] \label{eq:grad}
\end{align}

The shortcuts `\R`, `\E`, `\argmin` and `\argmax` are ready to use. Define your own with `\newcommand` in a display block near the top.

## Theorems and proofs

> [!DEFINITION] Smoothness
> A differentiable function $L : \R^d \to \R$ is $\beta$-smooth if $\lVert \nabla L(x) - \nabla L(y) \rVert \le \beta \lVert x - y \rVert$ for all $x, y$.

> [!THEOREM] Descent lemma
> If $L$ is $\beta$-smooth and $\eta \le 1/\beta$, then one step of gradient descent satisfies
> $$
> L(\theta_{t+1}) \le L(\theta_t) - \frac{\eta}{2} \lVert \nabla L(\theta_t) \rVert^2 .
> $$

> [!PROOF]
> Smoothness gives $L(y) \le L(x) + \nabla L(x)^\top (y - x) + \frac{\beta}{2}\lVert y - x \rVert^2$. Put $x = \theta_t$ and $y = \theta_t - \eta \nabla L(\theta_t)$, then use $\beta \eta \le 1$.

`LEMMA`, `COROLLARY`, `EXAMPLE`, `NOTE` and `WARNING` work the same way.

## Images and GIFs

Drop a file onto the editor, or paste a screenshot. The words in square brackets describe the image for people who can't see it. The words in quotes are the caption, and may contain maths.

![Two paths down an elongated bowl. Gradient descent creeps along the valley while momentum reaches the minimum](images/momentum.gif "Gradient descent and momentum on $L(x, y) = \frac12(x^2 + 12y^2)$, both with $\eta = 0.05$.")

Images on consecutive lines sit side by side:

![A slow path that stops far from the minimum](images/small-step.png "$\eta = 0.03$: safe and slow")
![A path that zigzags across the valley](images/large-step.png "$\eta = 0.155$: close to diverging")

Add `{width=60}` after an image to make it 60% wide. MP4 and WebM clips work the same way and are often ten times smaller than a GIF.

## Code

```python
def momentum(theta, grad, lr=0.05, beta=0.6, steps=45):
    v = np.zeros_like(theta)
    for _ in range(steps):
        v = beta * v + grad(theta)
        theta = theta - lr * v  # the numbered update above
    return theta
```

## Tables

| Method | Update | Memory |
|:--|:--|--:|
| Gradient descent | $-\eta g$ | $O(1)$ |
| Momentum | $-\eta(\beta v + g)$ | $O(d)$ |
| Gradient clipping | $-\eta g / \max(1, |g|)$ | $O(1)$ |

## References

Cite with a footnote.[^polyak] A YouTube link on a line of its own becomes a player.

[^polyak]: B. T. Polyak, *Some methods of speeding up the convergence of iteration methods*, 1964.
