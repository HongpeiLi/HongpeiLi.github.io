"""Toy pipeline schedules for Figure 1 of the OptPipe post (assets/js/optpipe-figures.js, TOY).

Model: 4 GPUs, 8 micro-batches. On every GPU each micro-batch runs F, then B, then W, one time slot
each. F on GPU i waits for F on GPU i-1, and B on GPU i waits for B on GPU i+1. An activation occupies
one unit of GPU memory from the start of its F to the end of its W, except while it is offloaded: an
offload starts after its F, a reload ends before its B, each takes 2 slots, and each GPU's link carries
one transfer at a time.

The schedules are optimal in their class, found with a time-indexed MILP (HiGHS) that minimizes the
makespan, then the number of offloads:
    none  no offloading,
    all   every activation offloaded, except on the last GPU (its B follows its F at once),
    opt   the solver chooses which activations to offload (OptPipe's idea).
1F1B is the usual rule, with B and W back to back. Every schedule is checked independently.

Needs highspy (pip install highspy). Prints the TOY object for the figure:

    python3 scripts/optpipe_toy.py > toy.json

The `all` and `opt` cases at a limit of 3 take a few minutes each.
"""

import json
import sys

import highspy

GPUS, MICRO, XFER = 4, 8, 2
OPS = "FBW"


def solve(limit, horizon, offload, time_limit=1800):
    """Best schedule within `horizon` slots; offload is 'none', 'all' or 'opt'."""
    h = highspy.Highs()
    h.setOptionValue("output_flag", False)
    h.setOptionValue("time_limit", float(time_limit))
    h.setOptionValue("mip_rel_gap", 0.0)
    T = horizon
    # Time windows from the pipeline structure and the fixed micro-batch order.
    win = {}
    for s in range(GPUS):
        for j in range(MICRO):
            win[s, j, "F"] = range(s + j, T - 2 - (MICRO - 1 - j) - (GPUS - 1) - (GPUS - 1 - s))
            win[s, j, "B"] = range(2 * GPUS - 1 - s + j, T - 1 - (MICRO - 1 - j) - s)
            win[s, j, "W"] = range(2 * GPUS - s + j, T - (MICRO - 1 - j))
    x = {(s, j, c, t): h.addBinary() for (s, j, c), w in win.items() for t in w}
    X = lambda s, j, c, t: x.get((s, j, c, t), 0)
    S = {k: sum(t * x[(*k, t)] for t in w) for k, w in win.items()}
    for k, w in win.items():
        h.addConstr(sum(x[(*k, t)] for t in w) == 1)
    for s in range(GPUS):
        for j in range(MICRO):
            if s > 0:
                h.addConstr(S[s, j, "F"] >= S[s - 1, j, "F"] + 1)
            if s < GPUS - 1:
                h.addConstr(S[s, j, "B"] >= S[s + 1, j, "B"] + 1)
            h.addConstr(S[s, j, "B"] >= S[s, j, "F"] + 1)
            h.addConstr(S[s, j, "W"] >= S[s, j, "B"] + 1)
            if j + 1 < MICRO:
                for c in OPS:
                    h.addConstr(S[s, j + 1, c] >= S[s, j, c] + 1)
        for t in range(T):
            terms = [x[s, j, c, t] for j in range(MICRO) for c in OPS if (s, j, c, t) in x]
            if len(terms) > 1:
                h.addConstr(sum(terms) <= 1)
    y, o, r = {}, {}, {}
    if offload != "none":
        for s in range(GPUS):
            for j in range(MICRO):
                y[s, j] = h.addBinary()
                if offload == "all":
                    h.addConstr(y[s, j] == (1 if s < GPUS - 1 else 0))
                for t in range(T):
                    o[s, j, t] = h.addBinary()
                    r[s, j, t] = h.addBinary()
                h.addConstr(sum(o[s, j, t] for t in range(T)) == y[s, j])
                h.addConstr(sum(r[s, j, t] for t in range(T)) == y[s, j])
                O = sum(t * o[s, j, t] for t in range(T))
                R = sum(t * r[s, j, t] for t in range(T))
                big = T + XFER + 2
                h.addConstr(O >= S[s, j, "F"] + 1 - big * (1 - y[s, j]))
                h.addConstr(R + XFER <= S[s, j, "B"] + big * (1 - y[s, j]))
                h.addConstr(R >= O + XFER - big * (1 - y[s, j]))
            for t in range(T):
                h.addConstr(sum(o[s, j, u] + r[s, j, u] for j in range(MICRO) for u in range(max(0, t - XFER + 1), t + 1)) <= 1)
    if limit is not None:
        for s in range(GPUS):
            for t in range(T):
                held = sum(X(s, j, "F", u) for j in range(MICRO) for u in range(t + 1)) \
                    - sum(X(s, j, "W", u) for j in range(MICRO) for u in range(t))
                if offload != "none":
                    held = held - (sum(o[s, j, u] for j in range(MICRO) for u in range(t - XFER + 1))
                                   - sum(r[s, j, u] for j in range(MICRO) for u in range(t + 1)))
                if not isinstance(held, (int, float)):
                    h.addConstr(held <= limit)
    C = h.addVariable(lb=0, ub=T)
    for s in range(GPUS):
        for j in range(MICRO):
            h.addConstr(C >= S[s, j, "W"] + 1)
    h.minimize(C * 1000 + (sum(y.values()) if y else 0))
    if h.getModelStatus() != highspy.HighsModelStatus.kOptimal:
        raise RuntimeError(f"not solved to optimality: {h.modelStatusToString(h.getModelStatus())}")
    val = h.getSolution().col_value
    on = lambda v: val[v.index] > 0.5
    ops = [{"s": s, "j": j, "c": c, "t": next(t for t in w if on(x[s, j, c, t]))} for (s, j, c), w in win.items()]
    transfers = [{"s": s, "j": j, "o": next(t for t in range(T) if on(o[s, j, t])), "r": next(t for t in range(T) if on(r[s, j, t]))}
                 for (s, j) in y if on(y[s, j])]
    return {"ops": ops, "transfers": transfers}


def one_f_one_b():
    """1F1B, with B and W back to back, each operation as early as its dependencies allow."""
    seqs = []
    for s in range(GPUS):
        warm = min(GPUS - 1 - s, MICRO)
        seq = [("F", j) for j in range(warm)]
        for j in range(MICRO - warm):
            seq += [("F", warm + j), ("B", j), ("W", j)]
        seq += [c for j in range(MICRO - warm, MICRO) for c in (("B", j), ("W", j))]
        seqs.append(seq)
    start, pos, t = {}, [0] * GPUS, 0
    while any(p < len(q) for p, q in zip(pos, seqs)):
        for s in range(GPUS):
            if pos[s] == len(seqs[s]):
                continue
            c, j = seqs[s][pos[s]]
            dep = {"F": (s - 1, j, "F") if s > 0 else None, "B": (s + 1, j, "B") if s < GPUS - 1 else (s, j, "F"),
                   "W": (s, j, "B")}[c]
            if dep is None or start.get(dep, t) <= t - 1:
                start[s, j, c] = t
                pos[s] += 1
        t += 1
    return {"ops": [{"s": s, "j": j, "c": c, "t": v} for (s, j, c), v in start.items()], "transfers": []}


def check(d, limit):
    """Raise if the schedule breaks the model; return (makespan, peak memory per GPU)."""
    st = {(o["s"], o["j"], o["c"]): o["t"] for o in d["ops"]}
    tr = {(x["s"], x["j"]): (x["o"], x["r"]) for x in d["transfers"]}
    assert len(st) == GPUS * MICRO * 3
    for s in range(GPUS):
        assert len({st[s, j, c] for j in range(MICRO) for c in OPS}) == MICRO * 3, "two operations in one slot"
        for j in range(MICRO):
            assert s == 0 or st[s, j, "F"] > st[s - 1, j, "F"]
            assert s == GPUS - 1 or st[s, j, "B"] > st[s + 1, j, "B"]
            assert st[s, j, "F"] < st[s, j, "B"] < st[s, j, "W"]
        busy = [t for (ss, _), (o, r) in tr.items() if ss == s for t in (*range(o, o + XFER), *range(r, r + XFER))]
        assert len(busy) == len(set(busy)), "two transfers at once"
    for (s, j), (o, r) in tr.items():
        assert st[s, j, "F"] < o and o + XFER <= r and r + XFER <= st[s, j, "B"]
    span = max(st.values()) + 1
    peak = [max(sum(1 for j in range(MICRO) if st[s, j, "F"] <= t <= st[s, j, "W"]
                    and not ((s, j) in tr and tr[s, j][0] + XFER <= t < tr[s, j][1])) for t in range(span))
            for s in range(GPUS)]
    assert limit is None or max(peak) <= limit, "over the memory limit"
    return span, peak


def encode(d):
    rows = []
    for s in range(GPUS):
        ops = sorted((o["t"], o["c"], o["j"] + 1) for o in d["ops"] if o["s"] == s)
        rows.append("".join(f"{c}{j}" for _, c, j in ops) + "|" + ",".join(str(t) for t, _, _ in ops))
    return {"rows": rows, "tr": [[x["s"], x["j"] + 1, x["o"], x["r"]] for x in sorted(d["transfers"], key=lambda x: (x["s"], x["j"]))]}


def main():
    rule = one_f_one_b()
    toy = {}
    for limit, horizons in [(4, {"none": 30, "all": 40}), (3, {"none": 34, "all": 44, "opt": 31})]:
        plans = {"1f1b": rule}
        for kind, T in horizons.items():
            plans[kind] = solve(limit, T, kind)
        plans.setdefault("opt", plans["none"])   # with room for 4, the best schedule needs no offloading
        for kind, d in plans.items():
            span, peak = check(d, None if kind == "1f1b" else limit)
            print(f"limit {limit}, {kind}: {span} slots, peak memory {peak}, {len(d['transfers'])} offloads", file=sys.stderr)
        toy[str(limit)] = {k: encode(plans[k]) for k in ("1f1b", "none", "all", "opt")}
    print(json.dumps(toy, separators=(",", ":")))


if __name__ == "__main__":
    main()
