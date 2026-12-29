import json,numpy as np,sys
sys.path.insert(0,D:='/tmp/claude-0/s/258095967343/scratchpad/rendereval'); 
from dec import lab,de
d=json.load(open('/home/user/p3c-keep/u20-reader/harness-final/loo.json'))['before']; ex={'0080','0086','0089','0094','0097','0099'}
B=np.array([.85]*3);K=np.array([.02213,.02226,.02546]); L=lambda r:lab(np.array(r)*(B-K)+K)
rs=json.load(open('/home/user/p3c-keep/job1/samecard/samecard.json')); info=rs['info']
base=[];kk=[];ww=[];both=[]; T=np.zeros(4)
for n in sorted({x['n'] for x in d}-ex):
    q=[x for x in d if x['n']==n]; r=np.array([x['rel'] for x in q]); mu=np.array([x['mu'] for x in q]); w=1/np.hypot([x['typ'] for x in q],[x['sm'] for x in q])
    out={}
    for name in ('K','W','KW'):
        f=np.zeros_like(r); c=0
        for ch in range(3):
            # K error dk: rel = (mu - dk)/(1-dk) ; W gain g: rel=mu*(1+g)
            A={'K':(1-mu[:,ch])[:,None],'W':mu[:,ch][:,None],'KW':np.stack([1-mu[:,ch],mu[:,ch]],1)}[name]
            y=r[:,ch]-mu[:,ch]; b=np.linalg.lstsq(A*w[:,ch:ch+1],y*w[:,ch],rcond=None)[0]; f[:,ch]=r[:,ch]-A@b
        out[name]=[de(L(a),L(m)) for a,m in zip(f,mu)]
    b=[de(L(a),L(m)) for a,m in zip(r,mu)]
    base+=b;kk+=out['K'];ww+=out['W'];both+=out['KW']
    i=info.get('APC_%s.dng'%n,{})
    print(n,'median dE %.2f | after best black %.2f, white %.2f, both %.2f'%tuple(map(np.median,(b,out['K'],out['W'],out['KW']))),'black strips mean/max %% of white %.1f %.1f uneven white %.1f angle %.0f width %.0f'%(i['blackStripMean'],i['blackStripMax'],i['unevenWhite'],i['angleDeg'],i['widthPx']))
print('all median',[round(np.median(v),2) for v in (base,kk,ww,both)],'mean',[round(np.mean(v),2) for v in (base,kk,ww,both)],'mean sq share left',[round(np.mean(np.square(v))/np.mean(np.square(base)),2) for v in (kk,ww,both)])
per={}
for x in d:
    if x['n'] not in ex: per.setdefault((x['card'],x['i']),[]).append(x['de'])
