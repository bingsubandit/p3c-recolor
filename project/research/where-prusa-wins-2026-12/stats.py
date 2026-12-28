from chk import *
import numpy as np
rng=np.random.default_rng(20261228)
from collections import OrderedDict
def grp(REC):
    s=[dict(zip(c,r)) for c,r in REC]; has=lambda i,f:f in s[i]
    n=len(s); I=range(n); G=OrderedDict()
    w=[s[i].get(5,0) for i in I]
    G['C+Y, no M or K']=[has(i,1) and has(i,3) and not has(i,2) and not has(i,4) for i in I]
    G['C+M only']=[set(s[i])=={1,2} for i in I]
    G['M+Y (no C, K)']=[has(i,2) and has(i,3) and not has(i,1) and not has(i,4) for i in I]
    G['C+M+Y']=[set(s[i])=={1,2,3} for i in I]
    G['C+M+W']=[set(s[i])=={1,2,5} for i in I]
    G['one colour + W']=[has(i,5) and len(s[i])==2 and not has(i,4) for i in I]
    G['Y+W only']=[set(s[i])=={3,5} for i in I]
    G['with K']=[has(i,4) for i in I]
    G['with W, no K']=[has(i,5) and not has(i,4) for i in I]
    G['W 45%+, no K']=[w[i]>=.445 and not has(i,4) for i in I]
    G['Y 45%+, no K']=[s[i].get(3,0)>=.445 and not has(i,4) for i in I]
    G['no Y, no K']=[not has(i,3) and not has(i,4) for i in I]
    return OrderedDict((k,np.array(v)) for k,v in G.items())
def boot(d,B=10000):
    m=d[rng.integers(0,len(d),(B,len(d)))].mean(1); return np.percentile(m,[2.5,97.5])
def maxT(d,G,B=20000):
    ks=[k for k in G if 2<=G[k].sum()<len(d)-1]; t=lambda x:np.array([(x[G[k]].mean()-x[~G[k]].mean())/np.sqrt(1/G[k].sum()+1/(~G[k]).sum()) for k in ks])/x.std()
    o=np.abs(t(d)); M=np.array([np.abs(t(rng.permutation(d))).max() for _ in range(B)])
    raw=np.array([np.abs(t(rng.permutation(d))) for _ in range(5000)])
    return {k:((raw[:,j]>=o[j]).mean(),(M>=o[j]).mean()) for j,k in enumerate(ks)}
def chance(a,b,B=20000):
    n=len(a); w=[(b[rng.permutation(n)]<a).sum() for _ in range(B)]; return (b<a).sum(),np.mean(w),np.percentile(w,[2.5,97.5]),np.corrcoef(a,b)[0,1]
def run(REC,a,b,name):
    d=np.array(a)-np.array(b); G=grp(REC); T=maxT(d,G)
    c=chance(np.array(a),np.array(b)); print('\n==',name,'n',len(d),'diff %+.2f [%+.2f %+.2f]'%(d.mean(),*boot(d)),'theirs nearer %d; by chance %.1f [%d,%d]; r %.2f'%(c[0],c[1],*c[2],c[3]))
    for k in G:
        g=G[k]
        if g.sum()<2: continue
        print('  %-16s n%3d ours %5.2f theirs %5.2f diff %+5.2f [%+.2f %+.2f] wins theirs %d  p %.3f family %.3f'%(k,g.sum(),np.array(a)[g].mean(),np.array(b)[g].mean(),d[g].mean(),*boot(d[g]),(d[g]>0).sum(),*T.get(k,(9,9))))
if __name__=='__main__':
    R=REC[:24]
    for a in('lmmap','estimate'):
        for b in('prusa','prusa-refit','prusa:a'):
            run(R,E[a][:24],E[b][:24],f'job1 {a} vs {b}')
