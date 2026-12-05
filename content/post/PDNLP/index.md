---
Title: Accelerating Nonlinear Programming on GPUs
Date: 2025-08-12
summary: A GPU solver for convex programs with linear and box constraints, combining restarted adaptive PDHG with L-BFGS-B, tested on CES Fisher markets.
topic: GPU optimization
card_art: solve-time
Categories:
- Optimization
- GPU
- CUDA Kernel
Commentable: true
---

This note describes a GPU solver I have been developing for convex nonlinear programs with linear equality and box constraints. It combines restarted adaptive PDHG (rAPDHG) with a GPU implementation of L-BFGS-B, which handles the primal subproblem. On Fisher market equilibrium problems with CES utilities and 800,000 or more variables, it is 6 to 23 times faster than Mosek.

The code is available at [github.com/HongpeiLi/PDNLP](https://github.com/HongpeiLi/PDNLP/).

## Problem and method

We consider

$$
\begin{aligned}
& \min_{x} && f(x) \\
& \text{s.t.} && Ax = b \\
& && l \leq x \leq u,
\end{aligned}
$$

where $f$ is smooth and convex. PDHG alternates a primal step and an extrapolated dual step:

$$
\begin{aligned}
x^{k+1} &= \arg\min_{l \leq x \leq u} \; f(x) + (y^k)^\top (Ax - b) + \frac{1}{2\tau^{k+1}} \|x - x^{k}\|^2 \\
y^{k+1} &= y^k + \delta^{k+1}\big(A(2x^{k+1} - x^k) - b\big).
\end{aligned}
$$

The primal step is itself a box-constrained nonlinear problem. A common alternative is to linearize $f$, as in Condat–Vũ type methods, but then the primal step size must be bounded by the Lipschitz constant of $\nabla f$. For the Fisher market objective below, $\nabla f$ is not globally Lipschitz on the feasible set, because the logarithm and the power terms blow up near zero. We therefore keep $f$ in the subproblem and solve it to a tight tolerance with L-BFGS-B. Box constraints are handled inside L-BFGS-B, so they do not need to be dualized.

To speed up the outer iteration, we use adaptive step sizes and restarts in the style of PDLP.

## Implementation

- The primal subproblem is solved with an adaptation of [cuLBFGSB](https://github.com/raymondyfei/lbfgsb-gpu), a CUDA implementation of L-BFGS-B, called inside the rAPDHG loop.
- The current code is specialized to the Fisher market problem. A general interface for other NLPs is planned but was not available at the time of writing (August 2025).

## Test problem: Fisher market with CES utilities

With $n$ buyers, $m$ goods, budgets $w_i$, and CES utilities with parameter $p$, the equilibrium allocation solves the Eisenberg–Gale program

$$
\begin{aligned}
& \min_{x} && -\sum_{i=1}^{n} w_i \log \left( \sum_{j=1}^{m} u_{ij} x_{ij}^p \right)^{1/p} \\
& \text{s.t.} && \sum_{i=1}^{n} x_{ij} = 1, \quad j = 1, \dots, m \\
& && x_{ij} \ge 0.
\end{aligned}
$$

For Mosek, we reformulate the problem as a conic program with power and exponential cones. Our solver works with the formulation above directly and stops when

$$
r = \max(r_{\text{primal}}, r_{\text{dual}}) < 10^{-4},
$$

where $r_{\text{primal}}$ and $r_{\text{dual}}$ are relative primal and dual residuals.

## Results

| Buyers (n) | Goods (m) | Variables | Mosek (s) | rAPDHG + L-BFGS-B (s) | Speedup |
| ---------- | --------- | --------- | --------- | --------------------- | ------- |
| 1,000      | 400       | 80,000    | 1.60      | 1.33                  | 1.2×    |
| 10,000     | 4,000     | 800,000   | 29.13     | 2.75                  | 10.6×   |
| 100,000    | 4,000     | 8M        | 218.56    | 9.48                  | 23.1×   |
| 100,000    | 5,000     | 10M       | 302.05    | 20.98                 | 14.4×   |
| 1M         | 10,000    | 20M       | 556.57    | 87.61                 | 6.4×    |

The variable count is below $n \times m$ because the utility matrices are sparse: only pairs with $u_{ij} > 0$ enter the model.

On the smallest instance the two solvers take about the same time. From 800,000 variables upward the GPU solver is 6 to 23 times faster. The speedup does not increase monotonically with size; it is largest at 8M variables and falls to 6.4× on the largest instance.

## Remarks

The approach applies whenever the primal subproblem, with box constraints only, can be solved efficiently on the GPU. Besides Fisher markets, this includes other resource allocation and network problems with a smooth convex objective and linear coupling constraints. Questions and comments are welcome at `ishongpeili@gmail.com`.
