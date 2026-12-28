from stats import *
import re,os
LST=json.load(open('/tmp/claude-0/s/258095967343/scratchpad/wp/list.json'))
key=lambda c,r:tuple(sorted((a,round(b,3)) for a,b in zip(c,r)))
K={key(x['c'],x['r']):i for i,x in enumerate(LST)}
hi='/tmp/claude-0/s/258095967343/scratchpad/wp/hi/own.json'
if os.path.exists(hi): own['estimate']=rl(json.load(open(hi))['arms']['estimate'])
arms=F.blind_arms(F.BUILTIN)
A_=[{k:F._slots(v) for k,v in json.load(open(R+'data/benchmark/production/eval-2b/fair-comparison/card-fits.json'))['pairs'][p].items()} for p in('pairA','pairB')]
def table(rows,name,cal=True):
    # rows: (c,r,lab)
    rows=[x for x in rows if len(x[0])>1]
    RR=[(c,r) for c,r,_ in rows]; idx=[K[key(c,r)] for c,r in RR]; M=[l for _,_,l in rows]
    es=[own['estimate'][i] for i in idx]; pr=F.predict_labs(arms['prusa'],F.BUILTIN,RR); pf=F.predict_labs(arms['prusa-refit'],F.BUILTIN,RR)
    ee=[de00(a,b) for a,b in zip(M,es)]; ep=[de00(a,b) for a,b in zip(M,pr)]
    lmk=[k for k in own if k!='estimate']; el=[np.mean([de00(m,own[k][i]) for k in lmk]) for m,i in zip(M,idx)]
    sl=[np.mean([sgn(own[k][i],m) for k in lmk],0) for m,i in zip(M,idx)]
    print('\n#',name)
    for j,(c,r) in enumerate(RR):
        print('  ',''.join('%s%02.0f'%('CMYKW'[a-1],100*b) for a,b in sorted(zip(c,r))).ljust(13),('lm %4.1f %+3.0f%+4.0f%+4.0f'%(el[j],*sl[j]) if cal else ''),'| est %4.1f %+3.0f%+4.0f%+4.0f'%(ee[j],*sgn(es[j],M[j])),'| pr %4.1f %+3.0f%+4.0f%+4.0f'%(ep[j],*sgn(pr[j],M[j])))
    if cal: run(RR,el,ep,name+' lmmap vs prusa')
    run(RR,ee,ep,name+' estimate vs prusa')
    return RR,el,ee,ep
def card13():
    a={}
    for p in('pairA','pairB'):
        for c,r,rel in F.card(p): a.setdefault((tuple(c),tuple(r)),[]).append(rel)
    return [(list(c),list(r),F.rel_lab(np.mean(v,0))) for (c,r),v in a.items()]
def setD():
    m=[x for x in json.load(open(R+'data/measurements/measurements.json')) if x['print'].startswith("Plate v3 A'") and '_F_' in (x.get('photo_key') or '')]
    P_={};rec={}
    for x in m:
        P_.setdefault(x['photo_key'],{})[x['face']]=x['measured']['lin_raw']
        if x.get('recipe'): rec[x['face']]=x['recipe']
    out=[]
    for i in range(16):
        s=rec.get(f'F:wall:{i}'); q=[]
        for k,v in P_.items():
            if k not in ('D14_F_A','D17_F_B'): continue
            o=0 if i<8 else 1; w,a,b=v.get(f'F:wall:{i}'),v.get(f'F:pinMid:{i+o}'),v.get(f'F:pinMid:{i+o+1}')
            if not(w and a and b): continue
            if a[0]<b[0]: a,b=b,a
            q.append([(w[c]-b[c])/(a[c]-b[c]) for c in range(3)])
        t=re.findall(r'([CMYKW])(\d*)',s); c=['CMYKW'.index(a)+1 for a,_ in t]; r=[int(b)/100 if b else 1. for _,b in t]
        out.append((c,r,F.rel_lab(np.mean(q,0)))); 
        L=[F.rel_lab(z) for z in q]; print(s,len(q),'frame spread',['%.1f'%de00(x,out[-1][2]) for x in L])
    return out
if __name__=='__main__':
    table(card13(),'Dec 13 card',cal=False); table(setD(),'plate v3 set D walls')
