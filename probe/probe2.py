# Superseded: ran steps in a different order than the slides. See probe/slide_rules.py and docs/rule_table.md.
from penny_probe import *
print("T0 check: rule order adds a wait round between stations, so T0=5 rounds")
for cap in (1,2,3,4,5,6,7):
    c=Conwip(cap=cap)
    for _ in range(3000): c.step(); c.check()
    print(f"  W={cap}: TH {c.shipped/3000:.3f} vs min(W/5,1)={min(cap/5,1):.3f}, CT by Little {cap/(c.shipped/3000):.2f}")

print("\nDeterministic 1 card TH by card allocation (raw,S1,S2,S3), no outage")
for cards in [(3,1,2,1),(1,1,1,1),(1,2,2,1),(1,2,2,2),(1,2,1,1),(1,1,2,2),(2,2,2,1)]:
    o=OneCard(cards=cards,start=False)
    for _ in range(3000): o.step(); o.check()
    print(f"  {cards} total {sum(cards)}: TH {o.shipped/3000:.3f}")

print("\nOutage S2 for 8 rounds, starting after 100 warm up rounds, equal baseline TH=1, 7 cards each where possible")
down={2:set(range(101,109))}
def run(mk,label):
    l=mk(); s100=None; at=None
    for _ in range(200):
        l.step(); l.check()
        if l.t==100: s100=l.shipped
        if l.t==108: at=l.wip()
    print(f"  {label:<26} shipped rounds 101-200: {l.shipped-s100:>3} (no outage would be 100)  WIP at end of outage {at}  sum {sum(at.values())}")
run(lambda:OneCard(cards=(1,2,2,2),start=False,down=down),"1 card (1,2,2,2)")
run(lambda:OneCard(cards=(3,1,2,1),start=True,down=down),"1 card slide start")
run(lambda:Conwip(cap=7,down=down),"CONWIP 7")
run(lambda:Push(rate=0.95,down=down),"Push rate .95")

print("\nRobustness: settings tuned for p=.8 (capacity .8), then true capacity differs. 300000 rounds")
def ss(mk,n=300000):
    l=mk(); ws=[]
    for _ in range(n):
        l.step(); ws.append(sum(l.wip().values())+getattr(l,'free',0))
    return l.shipped/n, mean(ws[n//2:]), ws[-1]
for p in (.8,.76,.72):
    t,w,e=ss(lambda:Conwip(cap=7,p=p,seed=2)); print(f"  p={p} CONWIP 7     TH {t:.3f} WIP {w:8.1f} CT {w/t:8.1f}")
    t,w,e=ss(lambda:OneCard(cards=(1,2,2,2),start=False,p=p,seed=2)); print(f"  p={p} 1 card 7     TH {t:.3f} WIP {w:8.1f} CT {w/t:8.1f}")
    t,w,e=ss(lambda:Push(rate=.72,p=p,seed=2)); print(f"  p={p} Push .72      TH {t:.3f} WIP {w:8.1f} CT {w/t:8.1f}  final WIP {e}")
