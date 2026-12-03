import sys,statistics as st,numpy as np,random,json
sys.path.insert(0,'/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models')
from common import *
model=sys.argv[1]; fold=int(sys.argv[2]); K=int(sys.argv[3]) if len(sys.argv)>3 else 0
LH=0.2;NPH=2000
fit=[r for r in load('fitting-set.jsonl') if len(r['combinations'])>1]
hold=[r for r in load('holdout-set.jsonl') if len(r['combinations'])>1]
ALB={}
def hexes_of(r):return [c['hex'].lower() for c in r['combinations']]
def pred_mc(r,p,d):
    hx=hexes_of(r)
    for h in hx:
        if h not in ALB: ALB[h]=[albedo_for(lin(c)) for c in h2r(h)]
    pat=np.array(pattern([c['ratio'] for c in r['combinations']]))
    m=np.array([p.get(h,d) for h in hx])
    return lab_lin(*[reflect(pat,LH,m,np.array([ALB[h][ch] for h in hx]),NPH,7+ch,Ri,6.0) for ch in range(3)])
def pred_st(r,p,d,n=2.36):
    cs=r['combinations'];ws=[c['ratio']*p.get(c['hex'].lower(),d) for c in cs];s=sum(ws)
    return lab_lin(*[sum(w/s*lin(h2r(c['hex'])[i])**(1/n) for c,w in zip(cs,ws))**n for i in range(3)])
pred=pred_mc if model=='mc' else pred_st
d0=10.0 if model=='mc' else 1.0
def err(r,p,d=d0):return de(lab_hex(r['hex']),pred(r,p,d))
if fold<0:  # uncalibrated holdout
    e=[err(r,{},d0) for r in hold];print(model,'uncalibrated holdout median %.1f mean %.1f'%(st.median(e),st.mean(e)));sys.exit()
random.seed(1);idx=list(range(len(fit)));random.shuffle(idx)
test=[fit[i] for i in idx[fold::K]];train=[fit[i] for i in idx if i not in idx[fold::K]]
hexes=sorted({h for r in train for h in hexes_of(r)})
p={h:d0 for h in hexes}
cache={i:err(r,p) for i,r in enumerate(train)}
uses={h:[i for i,r in enumerate(train) if h in hexes_of(r)] for h in hexes}
for it in range(3):
    for h in hexes:
        best=sum(cache[i] for i in uses[h]);bv=None
        for f in (0.25,0.5,0.7,1.4,2,4):
            p2=dict(p);p2[h]=p[h]*f
            e={i:err(train[i],p2) for i in uses[h]};s=sum(e.values())
            if s<best:best,bv,be=s,p2[h],e
        if bv: p[h]=bv;cache.update(be)
et=[err(r,p) for r in test]
print(json.dumps({'model':model,'fold':fold,'train_med':st.median(cache.values()),'test':et}))
