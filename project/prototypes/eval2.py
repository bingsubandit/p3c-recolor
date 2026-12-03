import sys,json,statistics as st,numpy as np
sys.path.insert(0,'/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models')
import photofit2 as p
R='/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models/'
for d in ('res','res2'):
  for m,pc in (('st','0'),('st','1'),('mc','0'),('mc','1')):
    try: info=json.load(open(R+f'{d}/{m}_{pc}_-1.json'))['info']
    except Exception: continue
    p.PAR['floor']=info.get('floor',0.0)
    if m=='mc':
        mu=np.array(info['mu']);Rb=info['Rb'];alb=p.invert(mu,Rb);P=lambda it:p.mc_pred(it,mu,alb,Rb)
    else:
        s,n=info['s'],info['n'];P=lambda it:p.st_pred(it,s,n) if it[3]<0 else p.base[it[1][0]]
    e=[(it[0],p.score(P(it),it[5])) for it in p.items]
    mix=[x for nm,x in e if 'core' not in nm];cr=[x for nm,x in e if 'core' in nm]
    print(f"{d} {m} perch={pc} floor={info.get('floor',0)}: photo-2 mixes median {st.median(mix):.1f} mean {st.mean(mix):.1f} | cores median {st.median(cr):.1f}")
