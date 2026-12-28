import os
import sys; sys.argv=['x']
from stats import *
from colorlib import lab_of_lin,hex_lin
import prusa as PR
p_='/tmp/claude-0/s/258095967343/scratchpad/wp/hi/pf.json' if os.path.exists('/tmp/claude-0/s/258095967343/scratchpad/wp/hi/pf.json') else '/tmp/claude-0/s/258095967343/scratchpad/wp/pf.json'
D=[x for x in json.load(open(p_)) if len(x['hs'])>1]
rows={r['recipe']:r for r in json.load(open(R+'data/benchmark/results.json'))['datasets']['prusa-fitting']['rows']}
refit=json.load(open(R+'data/benchmark/production/comparators/prusa-refit-fitting-set.json'))['constants']
def hue(h): 
    L,a,b=lab_of_lin(*hex_lin(h)); C=math.hypot(a,b)
    if L<30: return 'K'
    if C<12: return 'W' if L>80 else 'N'
    a=math.degrees(math.atan2(b,a))%360
    return 'R' if a<20 or a>=340 else 'O' if a<65 else 'Y' if a<110 else 'G' if a<190 else 'C' if a<285 else 'M'
X=[]
for x in D:
    m=[x['lab'][k] for k in 'Lab']; r=rows[x['hex']]; q=r['predictions']
    e=lab_of_lin(*[max(1e-5,v) for v in x['lin']]); P_=PR.predict(list(zip(x['hs'],x['rt'])))
    X.append(dict(h=''.join(sorted(hue(h) for h in x['hs'])),rt=x['rt'],hs=x['hs'],m=m,est=e,pr=P_,cal=q['ours_cal']['lab'],lin=x['lin'],est0=q['ours_uncal']['lab']))
for k in('est','pr','cal','est0'):
    for x in X: x['E'+k]=de00(x['m'],x[k]); x['S'+k]=sgn(x[k],x['m'])
if __name__=='__main__':
    print(len(X),{k:round(np.mean([x['E'+k] for x in X]),2) for k in('est','pr','cal','est0')},p_)
    print({h:hue(h) for x in X for h in x['hs']})
    from collections import Counter
    c=Counter(x['h'] for x in X)
    for h,n in c.most_common():
        g=[x for x in X if x['h']==h]
        print(h.ljust(5),n,' '.join('%s %5.2f (%+.0f %+.0f) |'%(k,np.mean([x['E'+k] for x in g]),*np.mean([x['S'+k] for x in g],0)[:2]) for k in('cal','est','pr')),'pr<cal',sum(x['Epr']<x['Ecal'] for x in g),'pr<est',sum(x['Epr']<x['Eest'] for x in g))
