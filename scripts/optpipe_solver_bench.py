"""Data for Figure 2 of the OptPipe post: the heuristic against the best schedules.

Runs on the simplified ("uniform") model from the OptPipe code (the MPipe repository), so it needs a
checkout of that code and OR-Tools:

    python scripts/optpipe_solver_bench.py run <optpipe_root> out.jsonl [seconds_per_call] [workers]
    python scripts/optpipe_solver_bench.py encode out.jsonl      # prints the SOLVE constant

For every case (2/4/8 GPUs, 8/16 micro-batches, room for 1-3 micro-batches, 1- or 2-slot transfers)
and every offload mode (none, activations only, both kinds), `run`:
  * runs the certified ZB-Offload heuristic (tools/optpipe_uniform_certified_heuristic.py), which
    gives a validated schedule U and an analytic lower bound L;
  * searches downward with the exact CP-SAT model (tools/optpipe_uniform_slack_cpsat.py, all stages):
    T = U-1, U-2, ... A feasible answer is a better validated schedule; a conclusive INFEASIBLE at T
    proves the optimum is T+1; UNKNOWN keeps the best schedule found without a proof.
The published numbers used 60 s per call and 8 threads (about 30 minutes in total on a laptop).

`encode` keeps the better of the per-mode results where one mode's search is a relaxation of another
(no offloading <= activations only <= both kinds are nested), and marks unproven values as negative.
"""
import importlib.util
import itertools
import json
import sys
import time
from pathlib import Path

MODES = {
    "none": dict(activation_offload=False, weight_offload=False),
    "act": dict(activation_offload=True, weight_offload=False),
    "both": dict(activation_offload=True, weight_offload=True),
}


def _load(root, name, rel):
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, root / rel)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def run(root, out, seconds=60.0, workers=8):
    oracle = _load(root, "_optpipe_uniform_zbo_oracle",
                   "megatron/core/pipeline_parallel/zerobubble/scheduler/optpipe/uniform_scheduler.py")
    cert = _load(root, "_cert", "tools/optpipe_uniform_certified_heuristic.py")
    cpsat = _load(root, "_cpsat", "tools/optpipe_uniform_slack_cpsat.py")

    def exact(cfg, upper, lower):
        best, proven, calls = upper, lower, []
        T = best - 1
        while T >= proven:
            rep = cpsat.solve_uniform_slack_cpsat(oracle, cfg, T, max_seconds=seconds, workers=workers)
            calls.append({"T": T, "status": rep.solver_status, "sec": round(rep.total_seconds, 2)})
            if rep.infeasible_at_bound:
                proven = T + 1
                break
            if rep.schedule is not None:
                best = rep.schedule.objective
                T = best - 1
                continue
            break
        return best, proven, calls

    done = set()
    if out.exists():
        for line in out.read_text().splitlines():
            r = json.loads(line)
            done.add((json.dumps(r["cfg"], sort_keys=True), r["mode"]))
    with out.open("a") as fh:
        for P, M, K, dma in itertools.product((2, 4, 8), (8, 16), (1, 2, 3), (1, 2)):
            base = dict(stages=P, microbatches=M, memory_capacity=K, dma_time=dma, post_validation=False)
            for mode, flags in MODES.items():
                if (json.dumps(base, sort_keys=True), mode) in done:
                    continue
                cfg = oracle.UniformConfig(**base, **flags)
                t0 = time.perf_counter()
                res, rep = cert.solve_uniform_certified_heuristic(oracle, cfg)
                row = {"cfg": base, "mode": mode,
                       "heur": {"obj": res.objective, "sec": round(time.perf_counter() - t0, 4),
                                "lb": rep.lower_bound, "policy": rep.zbo_selected_policy}}
                best, proven, calls = exact(cfg, res.objective, rep.lower_bound)
                row["exact"] = {"best": best, "lower": proven, "optimal": best == proven, "calls": calls}
                fh.write(json.dumps(row) + "\n")
                fh.flush()
                print(json.dumps(row), flush=True)


def encode(path):
    by = {}
    for line in path.read_text().splitlines():
        r = json.loads(line)
        c = r["cfg"]
        by.setdefault((c["stages"], c["microbatches"], c["dma_time"]), {}) \
          .setdefault(c["memory_capacity"], {})[r["mode"]] = r
    out = {}
    for (P, M, d), rooms in sorted(by.items()):
        rows = []
        for K in (1, 2, 3):
            e = {mode: rooms[K][mode]["exact"] for mode in MODES}
            none = e["none"]["best"]
            act = min(e["act"]["best"], none)
            both = min(e["both"]["best"], act)
            flag = lambda v, mode: v if (e[mode]["optimal"] and v == e[mode]["best"]) else -v  # noqa: E731
            h = rooms[K]["both"]["heur"]
            rows.append([flag(none, "none"), flag(act, "act"), flag(both, "both"), h["obj"], round(h["sec"], 3)])
        out[f"{P}-{M}-{d}"] = rows
    print("const SOLVE = " + json.dumps(out, separators=(",", ":")) + ";")


if __name__ == "__main__":
    if sys.argv[1] == "run":
        run(Path(sys.argv[2]).resolve(), Path(sys.argv[3]),
            float(sys.argv[4]) if len(sys.argv) > 4 else 60.0, int(sys.argv[5]) if len(sys.argv) > 5 else 8)
    elif sys.argv[1] == "encode":
        encode(Path(sys.argv[2]))
    else:
        sys.exit(__doc__)
