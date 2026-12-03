import sys,statistics as st,numpy as np,time
sys.path.insert(0,'/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models')
from common import *
LH=float(sys.argv[1]) if len(sys.argv)>1 else 0.2
NPH=2000
fit=[r for r in load('fitting-set.jsonl') if len(r['combinations'])>1]
hold=[r for r in load('holdout-set.jsonl') if len(r['combinations'])>1]
def alb(h): return [albedo_for(lin(c)) for c in h2r(h)]
ALB={}
def predict(r,mu,default):
    cs=r['combinations'];hx=[c['hex'].lower() for c in cs]
    for h in hx:
        if h not in ALB: ALB[h]=alb(h)
    pat=np.array(pattern([c['ratio'] for c in cs]))
    m=np.array([mu.get(h,default) for h in hx])
    out=[]
    for ch in range(3):
        a=np.array([ALB[h][ch] for h in hx])
        out.append(reflect(pat,LH,m,a,NPH,7+ch,Ri,6.0))
    return lab_lin(*out)
def errs(rows,mu,default=10.0):return [de(lab_hex(r['hex']),predict(r,mu,default)) for r in rows]
hexes=sorted({c['hex'].lower() for r in fit for c in r['combinations']})
mu={h:10.0 for h in hexes}
cache={i:e for i,e in enumerate(errs(fit,mu))}
print('start: fit median %.1f mean %.1f'%(st.median(cache.values()),st.mean(cache.values())),flush=True)
uses={h:[i for i,r in enumerate(fit) if h in [c['hex'].lower() for c in r['combinations']]] for h in hexes}
t=time.time()
for it in range(4):
    for h in hexes:
        idx=uses[h]
        best=sum(cache[i] for i in idx);bestv=mu[h];beste=None
        for f in (0.25,0.5,0.7,1.4,2,4):
            mu2=dict(mu);mu2[h]=mu[h]*f
            e={i:de(lab_hex(fit[i]['hex']),predict(fit[i],mu2,10.0)) for i in idx}
            s=sum(e.values())
            if s<best:best,bestv,beste=s,mu2[h],e
        if beste: mu[h]=bestv;cache.update(beste)
    print('iter',it,'fit median %.1f mean %.1f'%(st.median(cache.values()),st.mean(cache.values())),'%.0fs'%(time.time()-t),flush=True)
dflt=float(np.median(list(mu.values())))
he=errs(hold,mu,dflt)
print('LH',LH,'FINAL fit median %.1f | holdout median %.1f mean %.1f'%(st.median(cache.values()),st.median(he),st.mean(he)))
for h in hexes:print(h,'L=%.0f'%lab_hex(h)[0],'mu_t %.2f /mm'%mu[h])
