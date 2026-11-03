"""Exact throughput of the course's closed line, written to course_chains.json. Run with:

    python3 -B src/checks/fixtures/generate_course_chains.py

Derived by hand from the engine's None round order, not from the TypeScript: five stations, each busy
station finishes its job with chance s = 0.05 in a round, independently. A finished job joins the next
station's pile and starts there in the same round, and a job leaving Station 5 frees its card, so a new
job enters Station 1 that round. The state is the number of jobs at each station, a composition of W
into 5 parts. Throughput is s times the chance Station 5 is busy. The stationary vector is solved
exactly as a sparse linear system, and checked by its residual.
"""
import itertools
import json
import os

import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spla

HERE = os.path.dirname(os.path.abspath(__file__))
S, N = 0.05, 5
CAPS = (13, 14, 16, 18, 19)


def compositions(w, n):
    if n == 1:
        yield (w,)
        return
    for i in range(w + 1):
        for rest in compositions(w - i, n - 1):
            yield (i,) + rest


def throughput(w):
    states = list(compositions(w, N))
    index = {state: i for i, state in enumerate(states)}
    rows, cols, vals = [], [], []
    for i, state in enumerate(states):
        busy = [k for k in range(N) if state[k] > 0]
        for done in itertools.product((0, 1), repeat=len(busy)):
            p = 1.0
            d = [0] * N
            for k, b in zip(busy, done):
                d[k] = b
                p *= S if b else 1 - S
            nxt = tuple(state[k] - d[k] + d[k - 1] for k in range(N))  # k - 1 = -1 is Station 5 into Station 1
            rows.append(i)
            cols.append(index[nxt])
            vals.append(p)
    m = len(states)
    p = sp.csr_matrix((vals, (rows, cols)), shape=(m, m))
    a = (p.T - sp.identity(m)).tolil()
    a[0, :] = np.ones(m)
    b = np.zeros(m)
    b[0] = 1.0
    pi = spla.spsolve(a.tocsc(), b)
    residual = float(np.abs(p.T @ pi - pi).max())
    busy5 = sum(pi[i] for i, state in enumerate(states) if state[N - 1] > 0)
    return S * busy5, residual, m


def main():
    out = {"checkedBySagar": False, "source": "src/checks/fixtures/generate_course_chains.py, an exact chain derived by hand",
           "successChance": S, "stations": N, "cells": []}
    for w in CAPS:
        th, residual, m = throughput(w)
        out["cells"].append({"cards": w, "states": m, "throughputPerRound": th, "throughputPerCourseUnit": th / S,
                             "courseEquation": w / (w + 4), "residual": residual})
        print(f"W {w}: {m} states, throughput {th / S:.6f} per course unit, W / (W + 4) {w / (w + 4):.6f}, "
              f"{(th / S) / (w / (w + 4)) * 100 - 100:+.3f}%, residual {residual:.1e}")
    with open(os.path.join(HERE, "course_chains.json"), "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")


if __name__ == "__main__":
    main()
