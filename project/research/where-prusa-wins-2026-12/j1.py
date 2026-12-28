import json,sys,math,glob
R='/home/user/work/wherePrusa/'; sys.path.insert(0,R+'tools/bench')
import numpy as np
import fair_comparison as F
from colorlib import de00
P=R+'data/benchmark/production/eval-2b/'
s=json.load(open(P+'score-backing-assumed/job1_score.json'));rd=json.load(open(P+'score-backing-assumed/readings.json'))['combined']
v=json.load(open(P+'freeze-3/recipes-v2.json')); REC=[(q['c'],q['r']) for q in v['unseen']+v['repeats']]
meas={}
for n in 'AB':
    for x in rd[n]: meas[s['cellRecipe'][n][int(x['cell'][4:])-1]]=F.rel_lab(x['rel'])
def fz(d):
    k,w=d['refK'],d['refW']; return [F.rel_lab([(p[i]-k[i])/(w[i]-k[i]) for i in range(3)]) for p in d['lin'][:28]]
pred={a:fz(json.load(open(P+f'freeze-3/freeze-{a}.json'))) for a in('estimate','prusa','prusa-refit','bambu')}
E={a:[de00(meas[i],p) for i,p in enumerate(L)] for a,L in pred.items()}
J=json.load(open(P+'fair-comparison/results.json'))['perRecipeDE00']
if __name__=='__main__':
    print('check',max(abs(a-b) for k in E for a,b in zip(E[k],J[k][:28])))
E={**{k:x[:28] for k,x in J.items()}}
def sgn(p,m):
    C=lambda q:math.hypot(q[1],q[2]); dH=2*math.sqrt(C(p)*C(m))*math.sin(math.radians((math.degrees(math.atan2(p[2],p[1])-math.atan2(m[2],m[1]))+180)%360-180)/2)
    return (p[0]-m[0],C(p)-C(m),dH)
cells=json.load(open(P+'score-backing-assumed/cells.json'))
lm={c['recipe']:(c['lmmap']['dL'],c['lmmap']['dC']) for c in cells}
c_={c['recipe']:c for c in cells}
if __name__=='__main__':
    for i in range(28):
        g=lambda a:'%+5.0f%+5.0f%+5.0f'%sgn(pred[a][i],meas[i])
        x=c_[i]['lmmap']
        print(i,''.join('%s%02.0f'%('CMYKW'[a-1],100*b) for a,b in zip(*REC[i])).ljust(13),'lmmap %4.1f %+4.0f%+4.0f %+4.0fdeg'%(E['lmmap'][i],x['dL'],x['dC'],x['dhDeg']),'| est %4.1f'%E['estimate'][i],g('estimate'),'| pr %4.1f'%E['prusa'][i],g('prusa'))
