---
title: "The log-sum-exp trick"
section: "shorts"
date: "2024-02-08"
authors: ["Sample author"]
topics: ["Numerics", "Softmax"]
summary: "Subtract the maximum first and the overflow goes away."
draft: true
---

With $m = \max_i x_i$,

$$
\log \sum_i e^{x_i} = m + \log \sum_i e^{x_i - m}.
$$

Every exponent on the right is at most zero, so nothing overflows.

```python
def logsumexp(x):
    m = x.max()
    return m + np.log(np.exp(x - m).sum())
```
