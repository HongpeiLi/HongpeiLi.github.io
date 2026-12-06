---
Title: Online Preconditioning for Linear Attention
Date: 2026-12-01
summary: Linear attention can only recall what it stored well. OSDN learns a separate step size for each key feature as it reads the sequence, and improves in-context recall by 32% with DeltaNet's existing kernel.
topic: Optimization for AI
card_art: online-preconditioner
Categories:
- Optimization
- Linear Attention
- Deep Learning
Commentable: true
---

Linear attention and state-space models use a fixed-size memory instead of a KV cache. This makes them fast on long sequences, but it also makes recall hard: everything has to fit into one matrix, and a fact that was stored badly cannot be read back correctly.

DeltaNet improves recall by treating each write as a step of gradient descent. But that step uses a single learning rate for every feature of the key, like plain SGD. We give each feature its own learning rate and learn these rates online. Adam improves on SGD with the same idea. The result, OSDN (Online Scaled DeltaNet), runs on DeltaNet's existing kernel, adds no parameters, and improves in-context recall by 32% at 340M parameters.

Paper: [arXiv:2605.13473](https://arxiv.org/abs/2605.13473) · Code: [GitHub](https://github.com/HongpeiLi/OSDN)

## Recall depends on how you write

A linear-attention layer stores key–value pairs in a matrix $S \in \mathbb{R}^{V \times K}$ and reads it with a query, $o_t = S_t q_t$. Recall works when looking up a stored key returns its value, $S k \approx v$. For example, say a document mentions that a company was founded in 1987, and a question at the end asks when. The model can only answer if the memory still maps that key to 1987.

Plain linear attention just adds each pair, $S_t = S_{t-1} + v_t k_t^\top$. Pairs with similar keys interfere with each other, and errors are never corrected. DeltaNet first checks what the memory returns for $k_t$ and writes only the difference:

$$
S_t = S_{t-1} + \beta_t\,(v_t - S_{t-1} k_t)\,k_t^\top .
$$

This is one gradient step on $f_t(S) = \tfrac12 \|S k_t - v_t\|^2$ with step size $\beta_t$ ([Yang et al., 2024](https://arxiv.org/abs/2406.06484)). We measure a write by the fraction of error it leaves behind, the **residual ratio** $q_t = f_t(S_t)/f_t(S_{t-1})$. For unit keys, it's $(1 - \beta_t)^2$. In a trained 340M DeltaNet, we measured a geometric mean of 0.54 on recall prompts. In other words, a typical write removes less than half of the error.

Most linear-attention layers fall into a few groups by how they write:

| Layer | How it writes | Extra state |
| --- | --- | --- |
| Linear attention, RetNet, GLA | adds $v_t k_t^\top$, never corrects | none |
| DeltaNet, Gated DeltaNet, KDA | one gradient step, one step size | none |
| **OSDN** | one gradient step, a step size per feature | one $K$-vector |
| MesaNet | solves least squares over the whole prefix | a $K \times K$ matrix and a solver |

OSDN sits between DeltaNet's single step and MesaNet's exact solve ([von Oswald et al., 2025](https://arxiv.org/abs/2506.05233)).

## One learning rate for all features

Keys are not all alike. Formatting tokens appear very often, while a name or a number may appear only once. The loss is steep along the directions that frequent keys use and flat along the directions that rare keys use. One step size cannot fit both. If it is small enough for the steep directions, rare facts are barely written. If it is large enough for the flat directions, writes overshoot in the steep directions and erase what was stored there.

Optimizers solved this problem long ago by giving each coordinate its own step size. Online scaled gradient methods (OSGM, [Gao et al., 2024](https://arxiv.org/abs/2411.01803)) learn these step sizes during the optimization. Figure 1 shows this on a memory with one rare and one frequent key direction.

{{< osdn-figure name="steps" kicker="Figure 1" title="A fixed step against an online diagonal step" note="Gradient steps on $f(x) = (x_r^2/\kappa + x_f^2)/2$, the memory's average error along a rare and a frequent key direction. Hover over a point for details." >}}

The fixed step zigzags and makes the same amount of progress every step. The online step learns to move much further along the rare direction, and it gets faster with every step.

## Scale the key you write

OSDN replaces $\beta_t$ with $\beta_t \,\mathrm{diag}(d_t)$, which gives each feature its own step size. The diagonal then scales the key on the write side:

$$
S_t = S_{t-1} + \beta_t\,(v_t - S_{t-1} k_t)\,(d_t \odot k_t)^\top .
$$

So OSDN is just DeltaNet with a rescaled write key $\tilde k_t = d_t \odot k_t$. Reads still use $k_t$.

A layer can't do exactly what Figure 1 does, because it never sees the average loss, only one key at a time. So OSDN applies the idea to each write separately. Following OSGM, it takes a gradient step on how much each write reduced that token's loss. Since $f_t$ is quadratic, the update has a closed form:

$$
d_{t+1} = \Pi_{[0.5,\, 2]}\Big( d_t + \eta \beta_t\, \frac{1 - \beta_t \langle d_t, k_t^2 \rangle}{\|k_t\|^2}\, k_t^2 \Big).
$$

In words: if a write fell short, increase $d$ on the features the key used; if it overshot, decrease it. Why not just increase $\beta_t$? Because $\beta_t$ moves every feature at once, while $d$ raises the step only on the features whose writes keep falling short and leaves the rest alone. The rule only looks at the key and the gate, never at the memory, and that's what keeps OSDN fast.

And because $f_t$ is exactly quadratic, we can prove that the error left behind by the writes shrinks faster than any geometric rate. When keys repeat, this also means a lower recall error.

{{< dpdlp-details "The derivation and the theorems" >}}
**The closed form.** Plugging the write into the loss gives $f_t(S_t) = \tfrac12 \|u_t\|^2 (1 - \beta_t \langle d_t, k_t^2 \rangle)^2$ with $u_t = v_t - S_{t-1} k_t$. OSGM divides the loss change by $\|\nabla f_t\|^2 = \|u_t\|^2 \|k_t\|^2$, so $\|u_t\|^2$ cancels and the update no longer depends on the memory. Differentiating in $d$ gives the update above.

**The rate.** If some fixed $d$ could make every write exact, then the product of residual ratios over $T$ writes is at most $(2\mathcal{R}_T/T)^T$, where $\mathcal{R}_T$ is the regret of the online learner for $d$. With $\mathcal{R}_T = O(\sqrt{T})$, this is $(O(1)/\sqrt{T})^T$, which is faster than any geometric rate. We prove a rate of the same kind for the full-gradient setting of Figure 1, measured against the Newton step $\Sigma_k^\dagger$.

**From writes to recall.** When the same keys appear again and use separate features, writing one key doesn't disturb the others, and the product of residual ratios is exactly how much the recall error on the stored pairs has shrunk. So the bound above is also a bound on recall.
{{< /dpdlp-details >}}

We set $\eta = 0.003$ and start from $d_0 = \mathbf{1}$, so plain OSDN adds no parameters. A variant, OSDN-APF, adds a learned gate that lets $d$ decay over time. Topics and formats change within a document, so step sizes learned earlier can become outdated. APF forgets old step sizes, not the memory itself.

## Same kernel

DeltaNet is fast because of its chunkwise parallel kernel. Since $d$ never reads the memory, we can compute all the write keys first with a cheap scan, and then run the unchanged kernel with $\tilde K$ on the write side.

{{< osdn-figure name="flow" kicker="Figure 2" title="The two phases on a toy sequence" note="Eight tokens, four key features, chunks of four. $\eta$ is set to 0.8 here so that $d$ visibly moves. Hover over a token for its $d$." >}}

Inside a chunk, the products $BKK^\top$ and $QK^\top$ ($B$ holds the gates) become $BK\tilde K^\top$ and $Q\tilde K^\top$. Shapes and tiling don't change, and the same change works for Gated DeltaNet and KDA. The recurrent state grows by one $K$-vector per head, about 0.05%.

## Results

We trained 340M models on 10B tokens of FineWeb-Edu with three backbones (DeltaNet, Gated DeltaNet, and KDA), each with and without online scaling. At 1.3B, we trained DeltaNet and OSDN-APF on 100B tokens. Recall is JRT-style cloze accuracy at 2K context on FDA, SWDE, and SQuAD; the *-twice* versions show the document twice before the question ([Arora et al., 2024](https://arxiv.org/abs/2407.05483)).

{{< osdn-figure name="recall" kicker="Figure 3" title="In-context recall on three delta-rule backbones" note="Higher is better. At 1.3B, recall averages FDA and SWDE." >}}

OSDN raises DeltaNet's recall from 0.150 to 0.198. Most of the gain comes from repeated documents (+50%). This is expected: when the keys appear again, $d$ has already adapted to them. With APF, online scaling helps Gated DeltaNet and KDA too: repeated recall goes from 0.139 to 0.221 on Gated DeltaNet and from 0.150 to 0.179 on KDA. Those models change how the memory forgets, and OSDN changes how it writes, so the two gains add up.

We also measured the residual ratio directly, by running the *-twice* prompts through each trained model and recording $q_t$ at every token, layer, and head.

{{< osdn-figure name="residual" kicker="Figure 4" title="How much error each write leaves behind" note="Geometric mean of $q_t$ over 16 prompts per task and all layers and heads. Lower is better." >}}

Writes leave 19% less error at 340M and 39% less at 1.3B. On SQuAD-twice at 1.3B, the residual ratio falls from 0.473 to 0.102.

Commonsense and LongBench scores stay about the same, and the extra scan lowers throughput by at most 7%:

| Model | LM PPL ↓ | Recall ↑ | Commonsense ↑ | LongBench ↑ | Speed |
| --- | --- | --- | --- | --- | --- |
| DeltaNet | 32.00 | 0.150 | 0.457 | 0.072 | |
| OSDN | 31.67 | 0.198 | 0.456 | 0.087 | −0.2% |
| OSDN-APF | 30.99 | 0.176 | 0.456 | 0.073 | −2.2% |
| DeltaNet, 1.3B | 14.28 | 0.260 | 0.560 | 0.115 | |
| OSDN-APF, 1.3B | 14.22 | 0.266 | 0.566 | 0.116 | −6.8% |

LM PPL is the geometric mean of WikiText and LAMBADA perplexity. Commonsense averages eight zero-shot tasks, LongBench is the 14-task English average, and Speed is inference throughput on a single H100, relative to the baseline.

{{< dpdlp-details "All three backbones" >}}
| Model | LM PPL ↓ | Recall ↑ | Commonsense ↑ | LongBench ↑ | Speed |
| --- | --- | --- | --- | --- | --- |
| GDN | 30.01 | 0.154 | 0.463 | 0.073 | |
| OSGDN | 29.78 | 0.182 | 0.463 | 0.073 | −2.0% |
| OSGDN-APF | 29.50 | 0.203 | 0.458 | 0.080 | −2.0% |
| KDA | 26.75 | 0.168 | 0.470 | 0.088 | |
| OSKDA | 27.93 | 0.175 | 0.470 | 0.090 | +5.5% |
| OSKDA-APF | 28.02 | 0.185 | 0.473 | 0.098 | +1.4% |

All at 340M parameters and 10B tokens.
{{< /dpdlp-details >}}

## What's next

OSDN learns its step sizes by minimizing a surrogate: how much each write reduced that token's loss. We chose it because it has a closed form and never reads the memory, which keeps the kernel fast. It does what it is designed to do: at 1.3B, writes leave 39% less error. But recall improves only slightly, from 0.260 to 0.266. The surrogate only measures how well the current token is written, while recall depends on whether earlier facts can still be read back.

We want to work on two things next. The first is the surrogate. It decides what OSDN learns, so it also sets how much OSDN can improve. A surrogate that better matches what recall needs, and is still cheap to compute, could turn more accurate writes into better recall. The second is the preconditioner. A diagonal is the simplest choice. A low-rank or block-diagonal preconditioner per head would be stronger, but it would also cost more. We want one that is stronger than a diagonal and still cheap enough to keep OSDN fast.

Questions are welcome at `ishongpeili@gmail.com`.
