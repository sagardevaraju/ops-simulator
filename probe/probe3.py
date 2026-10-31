"""Fair test: same order stream for push and CONWIP. Station finishes with prob p, capacity = p.
Orders arrive at fixed rate d. Push releases each order at once. CONWIP releases only with a free card.
Customer wait = release queue + shop, by Little on totals. Averages across replications at a fixed horizon."""
import random
from statistics import mean

def run(kind, p, d, cap, horizon, seed):
    r = random.Random(seed)
    inb = [0, 0, 0]; ws = [0, 0, 0]
    queue = 0; acc = 0.0; shipped = 0
    wip_sum = 0; q_sum = 0; arrived = 0
    for t in range(horizon):
        acc += d
        while acc >= 1:
            acc -= 1; queue += 1; arrived += 1
        for s in (2, 1, 0):
            if ws[s] and r.random() < p:
                ws[s] = 0
                if s == 2:
                    shipped += 1
                else:
                    inb[s + 1] += 1
            if s == 0:
                if kind == "push":
                    inb[0] += queue; queue = 0
                else:
                    room = cap - (sum(inb) + sum(ws))
                    n = min(room, queue)
                    inb[0] += n; queue -= n
            if not ws[s] and inb[s]:
                inb[s] -= 1; ws[s] = 1
        wip = sum(inb) + sum(ws)
        assert wip >= 0 and queue >= 0
        wip_sum += wip; q_sum += queue
    return shipped / horizon, wip_sum / horizon, q_sum / horizon, wip + queue

def row(kind, p, d, cap, h, reps=400):
    rs = [run(kind, p, d, cap, h, 1000 + i) for i in range(reps)]
    th, w, q, end = (mean(x[i] for x in rs) for i in range(4))
    return th, w, q, end

print("Identical demand d, true capacity p. Horizon rounds. util = d/p for push.")
print(f"{'d':>5} {'p':>5} {'h':>6} {'system':<10} {'TH':>6} {'shopWIP':>8} {'ordersQ':>8} {'shopCT':>7} {'custWait':>9} {'endOpen':>8}")
for d, p in [(.60,.8),(.60,.72),(.60,.66),(.65,.72),(.68,.72),(.70,.72),(.72,.8),(.72,.76),(.72,.72)]:
    for h in (500, 5000):
        for kind, cap in [("push",None),("conwip",7),("conwip",12)]:
            th,w,q,end = row(kind,p,d,cap,h, reps=200 if h==5000 else 400)
            print(f"{d:5.2f} {p:5.2f} {h:6d} {(kind+(str(cap) if cap else '')):<10} {th:6.3f} {w:8.1f} {q:8.1f} {w/th:7.1f} {(w+q)/th:9.1f} {end:8.1f}")
