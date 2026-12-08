---
Title: Math Programming for Better Training Schedules
Date: 2026-11-30
summary: Pipeline-parallel training leaves GPUs idle, and offloading tensors to save memory can add more idle time. OptPipe writes the schedule as an optimization problem and solves it three ways, with a mixed-integer program, a fast heuristic and exact methods.
topic: Optimization for AI
card_art: pipeline-schedule
Categories:
- Optimization
- Pipeline Parallelism
- LLM Training
Commentable: true
---

Large language models are often trained with pipeline parallelism. The layers are split across GPUs, and micro-batches move through them like an assembly line. Two things limit it. GPUs sit idle while they wait for each other, and each GPU must store tensors for every micro-batch in flight until that micro-batch's backward pass is done.

Today's pipeline schedules are fixed rules, such as 1F1B and Zero Bubble. When memory is tight, they either run out of memory or move tensors to CPU memory by another fixed rule, and pay for it in idle time. OptPipe treats the schedule as an optimization problem instead. It decides when each operation runs, which tensors to offload, and when to move them, under each GPU's memory limit. Under the same memory limit, OptPipe cuts idle time by up to 50%, and it stays fast in settings where the usual schedules run out of memory.

This post covers the whole project: the model, three ways to solve it, and results in real training. The paper, [arXiv:2510.05186](https://arxiv.org/abs/2510.05186), covers the mixed-integer program and the training results. The heuristic, the exact methods and offloading W's inputs in the training code came later.

## Where the time and memory go

In pipeline parallelism, each GPU holds a block of consecutive layers. On every GPU, each micro-batch goes through three operations: a forward pass (F), a backward pass for the activations (B), which sends the gradient to the previous GPU, and a backward pass for the weights (W). F on a GPU has to wait for F on the GPU before it, and B has to wait for B on the GPU after it. Any time slot where a GPU has nothing ready to run is a bubble.

Memory is the other limit. Each micro-batch leaves two kinds of tensors on a GPU. F stores activations, which B needs. B then leaves the tensors that W needs: the layer's input and the gradient of its output. Zero Bubble runs W late to fill bubbles, so these can stay on the GPU for a long time. A schedule that starts many forward passes early keeps the GPUs busy, but it stores tensors for many micro-batches at once. GPU 1, the first in the pipeline, is the worst case, because its micro-batches wait the longest for their gradients.

Offloading moves stored tensors to CPU memory and brings them back before they are needed. Both kinds can be offloaded: activations between F and B, and W's inputs between B and W. Offloading saves GPU memory, but each transfer takes time on the PCIe link, and an operation that waits for a reload is a new bubble. So three decisions depend on each other: the order of the operations on each GPU, which tensors to offload, and when to move them.

Figure 1 shows this on a small example: four GPUs, eight micro-batches, one time slot per operation, two slots per transfer, and room for three micro-batches' activations on each GPU. Every schedule except 1F1B is the best one in its class, computed exactly with an MILP solver.

{{< optpipe-figure name="schedules" kicker="Figure 1" title="Four schedules under the same memory limit" note="Toy model: each of F, B and W takes one slot, an offload or a reload takes two, and an activation occupies one unit of GPU memory from the start of its F to the end of its W, except while it is offloaded. Hover over a block for details." >}}

1F1B needs four activations on GPU 1, so it does not fit. Without offloading, the best schedule that fits takes 31 slots. Offloading every activation fits easily, but the transfer links become the bottleneck, and even the best such schedule takes 39 slots. The best schedule overall offloads only three activations, all on GPU 1, and takes 28 slots, one more than with unlimited memory. Offloading W's inputs as well does not help in this example, because a transfer takes as long as two operations. Figure 2 shows cases where it does.

## The schedule as an optimization problem

OptPipe writes the whole schedule as a mixed-integer linear program (MILP). For GPU $i$, micro-batch $j$ and operation $c \in \{F, B, W\}$, a continuous variable $E_{ijc}$ is the time the operation ends, and a binary variable $y_{ijc}$ says whether the tensors that the operation stores are offloaded: activations for F, and W's inputs for B. For every pair of operations on the same GPU, a binary variable says which one runs first, and similar variables order the transfers on each PCIe link. The objective is the makespan $C$, the time from the first operation to the last:

$$
\min\ C \quad \text{s.t.} \quad C \ge E_{ijW} - (E_{11F} - T_F) \quad \text{for all } i, j.
$$

The constraints say what a valid schedule is:

- **Data dependencies.** F on GPU $i$ starts after F on GPU $i-1$ ends, B on GPU $i$ starts after B on GPU $i+1$ ends, and on each GPU a micro-batch runs F, then B, then W.
- **One thing at a time.** A GPU runs one operation at a time, and a PCIe link carries one transfer at a time.
- **Memory.** At every operation, the tensors stored on the GPU, minus the offloaded ones, fit in the GPU's memory.
- **Transfers.** An offload starts after the operation that stored the tensors ends, and a reload ends before the operation that needs them starts.
- **Topology.** GPUs that share a PCIe switch cannot transfer at the same time.

{{< dpdlp-details "The full formulation" >}}
Write $T_{ic}$ for the time of operation $c$ on GPU $i$, $T_{\mathrm{comm}}$ for sending an activation to the next GPU, $T_{\mathrm{off}}$ for one offload or reload, $\Delta_{ijc}$ for the memory that operation $(i,j,c)$ adds or frees ($\Delta_{ijF} > 0$, $\Delta_{ijB}, \Delta_{ijW} < 0$, summing to zero), $\Gamma_{ijc}$ for the size of the tensors it stores, and $M_i$ for the memory of GPU $i$. The binary $P_{(ijc) \to (ij'c')}$ is 1 if $(i,j,c)$ runs before $(i,j',c')$, and $\mathcal{M}$ is a large constant.

**Dependencies.**
$E_{ijF} \ge E_{i-1,j,F} + T_{\mathrm{comm}} + T_{iF}$, $\quad E_{ijB} \ge E_{i+1,j,B} + T_{\mathrm{comm}} + T_{iB}$, $\quad P_{(ijF) \to (ijB)} = P_{(ijB) \to (ijW)} = 1$.

**One operation at a time.** For two operations on the same GPU,
$E_{ijc} \ge E_{ij'c'} + T_{ic} - \mathcal{M}\, P_{(ijc) \to (ij'c')}$.

**Memory.** With $O_{ijc}$ and $R_{ijc}$ the start times of the offload and the reload, and binaries that say whether they start before operation $(i,j',c')$,
$$
M_i \ \ge\ \Delta_{ij'c'} + \sum_{j,c} \Delta_{ijc}\, P_{(ijc) \to (ij'c')} - \Gamma_{ijc}\, [O_{ijc} \text{ before } (ij'c')] + \Gamma_{ijc}\, [R_{ijc} \text{ before } (ij'c')].
$$

**Transfers.** Offloads and reloads on the same link are ordered with big-$\mathcal{M}$ constraints like the ones above, switched off when $y_{ijc} = 0$. A reload ends before the operation that needs it starts, and an offload starts after the operation that stored the tensors ends.

The paper lists every constraint (Appendix C).
{{< /dpdlp-details >}}

A few warm-up iterations fill in the numbers: they measure the time of F, B and W, the communication and transfer times, and the memory each operation stores. Because the model knows the real memory limit, it uses all of it, and it offloads only the tensors whose memory is needed for other work.

## Three ways to solve it

We solve the problem in three ways, and they work together. The MILP plans with the measured costs, but it can take minutes. A heuristic gives a good schedule in under a second. Lower bounds and exact methods then say how good a schedule is, and find a better one if it exists.

### The MILP

The MILP has many binary variables, and their number grows quickly with the number of GPUs and micro-batches. Four ideas keep the solve time practical.

**Fewer variables.** Micro-batches are interchangeable, so their order on each GPU can be fixed. Every ordering variable has a mirror, since "A before B" is the opposite of "B before A", so only one of each pair is needed. Many other orderings follow from the data dependencies or from transitivity, so they are never created.

**Triangle cuts.** If A runs before B and B runs before C, then A runs before C. Adding these inequalities makes the linear relaxation tighter without removing any valid schedule, so branch-and-cut has less to search.

**A good starting schedule.** AdaOffload, a simple rule, places as many forward passes before the first backward pass as the memory allows, then follows PipeOffload. The solver starts from it and improves it.

**Solving while training.** The solver runs on the CPU while the GPUs train. Training starts with the starting schedule and switches to a better one whenever the solver finds it. Solved schedules are also cached and reused for similar settings.

In the experiments, the solver had 300 seconds for 4 and 8 GPUs and 1000 seconds for 16 GPUs. It usually proves optimality on 4 GPUs. On 16 GPUs it reaches the time limit, but the schedule it has by then is already good.

### A fast heuristic

The heuristic and the exact methods below work on a simpler version of the model, in which every GPU has the same F, B, W and transfer times and all stored tensors have the same size.

The heuristic builds the schedule one time slot at a time. Each GPU runs B first when it can, because the GPU before it is waiting for B's gradient. F comes next, and W fills the gaps. At the start, each GPU runs a few forward passes ahead, more on the early GPUs. When memory is full, the GPU offloads the stored tensor whose next use is farthest away, and it reloads tensors just before they are needed. We run 14 variants of these rules and keep the best schedule. For the cases in Figure 2 this takes at most 0.3 seconds, and 72 GPUs take 3 seconds.

### Lower bounds and exact methods

Lower bounds say how short a schedule can possibly be. For example, each GPU runs three operations per micro-batch, so with 16 micro-batches no schedule takes fewer than 48 slots. A tight memory limit adds idle slots that no schedule can avoid. If the heuristic reaches a lower bound, its schedule is optimal.

When it does not, exact methods take over. For small cases, a branch-and-bound search builds schedules slot by slot. For each partial schedule it computes a lower bound on the final time, and it always extends the partial schedule with the smallest bound, so the first complete schedule it reaches is optimal. Larger cases go to a constraint programming model (CP-SAT) that answers one question: does any schedule fit in $T$ slots? We start just below the heuristic's time and lower $T$ one slot at a time. When the answer is no, the last schedule found is optimal.

Figure 2 puts these together on 36 cases: 2, 4 or 8 GPUs, 8 or 16 micro-batches, room for one to three micro-batches on each GPU, and transfers that take one or two slots. CP-SAT proved the optimum in 28 of them, most within seconds.

{{< optpipe-figure name="solvers" kicker="Figure 2" title="The heuristic against the best schedules" note="Simplified model: F, B and W take one slot, all stored tensors have the same size, and “room” is the number of micro-batches whose tensors fit on a GPU. Time is the longest time any GPU takes from its first operation to its last. The best schedules come from CP-SAT; ≤ marks the best schedule found when the solver could not prove it optimal. Hover over a bar for details." >}}

The heuristic is strongest when memory is tight. With room for one or two micro-batches, it is within 9% of the best known schedule in all 24 cases, and optimal in 13 of them. With room for three it is weaker, up to 22% slower. So the methods work best together. The heuristic gives a schedule at once, and the exact methods improve it when they can and say how far it can still be from the best.

The figure also shows what each kind of offloading is worth. When memory is tight, offloading activations cuts the time by up to 66%. Offloading W's inputs too cuts up to 14% more, but only when transfers are fast.

## Results in training

We built OptPipe on Megatron-LM, starting from the Zero Bubble and PipeOffload code, with Gurobi as the MILP solver. We trained GPT-3-style models from 1.5B to 14.2B parameters on up to 16 H100 GPUs, and compared against 1F1B, interleaved 1F1B, Zero Bubble, Zero Bubble V and PipeOffload. Each number is the average time of the last 100 of 120 iterations. These runs are from the paper, so they use the MILP and offload activations only. The implementation now also offloads W's inputs, and it runs with tensor parallelism and with Zero Bubble's optimizer post-validation.

{{< optpipe-figure name="results" kicker="Figure 3" title="Time per iteration as micro-batches grow" note="Larger micro-batches need more activation memory. “Without offloading” is the fastest of 1F1B, interleaved 1F1B, Zero Bubble and Zero Bubble V that fits in memory. Hover over a point for its value." >}}

When memory is plentiful, there is little to gain from offloading, and the best schedule without offloading is usually the fastest. OptPipe is within 10% of it in about half of these runs, and faster than PipeOffload in all of them. As the micro-batches grow, the schedules without offloading run out of memory. PipeOffload keeps running but slows down a lot, because it offloads by a fixed rule. OptPipe keeps running too, and in these memory-limited runs it takes 17% to 58% less time per iteration than PipeOffload. With the 1.5B model on 4 GPUs and micro-batches of size 32, for example, it takes 4.36 s per iteration against 7.18 s.

OptPipe also uses more of the GPU memory than PipeOffload, on average and at its peak. That memory is what it turns into speed: PipeOffload offloads more than it needs to and leaves memory unused. The gap grows with the number of micro-batches. With a 7.1B model on 8 GPUs and 256 micro-batches of size 8, OptPipe cuts the training time by about 17%.

## What's next

The heuristic and the exact methods work on the simplified model. We want to bring them to the full model with measured costs, so that training starts from a schedule whose quality is known. The heuristic also needs to make better use of extra memory, where Figure 2 shows its largest gaps.

Long pipelines are still hard. With 72 GPUs and 16 micro-batches, we only know that the best schedule takes between 177 and 189 slots. To close such gaps, we are splitting the problem by GPU. A master problem decides when F, B and W run on every GPU and ignores memory. For each GPU, a small problem checks whether transfers can make the memory fit. If they cannot, the master gets a constraint that rules out that order and solves again.

Data parallelism and the overlap of communication with computation are not in the model yet.

Questions are welcome at `ishongpeili@gmail.com`.
