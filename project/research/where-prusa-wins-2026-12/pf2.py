from pf import *
from colorlib import hex_lin
def L2(l): return np.maximum(1e-3,F.lab_to_lin(l))
print('C+Y rows: ln(measured/pred) R G B for estimate | calibrated CV | prusa')
for x in X:
    if x['h'] in('CY','CWY','WY','CW','CK','GY','CG'):
        m=np.log(L2(x['m'])); print(x['h'],x['rt'],(m-np.log(np.maximum(1e-3,x['lin']))).round(2),(m-np.log(L2(x['cal']))).round(2),(m-np.log(L2(x['pr']))).round(2),'E est %.1f cal %.1f pr %.1f'%(x['Eest'],x['Ecal'],x['Epr']))
# group test
def G_(x):
    h=set(x['h']); return h
GG=OrderedDict()
GG['C+Y (+W)']=np.array([x['h'] in('CY','CWY') for x in X])
GG['with W, no K']=np.array(['W' in x['h'] and 'K' not in x['h'] for x in X])
GG['with K']=np.array(['K' in x['h'] for x in X])
GG['Y+W, one colour+W']=np.array([len(x['h'])==2 and 'W' in x['h'] and 'K' not in x['h'] for x in X])
GG['has Y, no K']=np.array(['Y' in x['h'] and 'K' not in x['h'] for x in X])
GG['has C, no K']=np.array(['C' in x['h'] and 'K' not in x['h'] for x in X])
GG['has O/R']=np.array([bool(set('OR')&set(x['h'])) for x in X])
GG['has G']=np.array(['G' in x['h'] for x in X])
for a in('Ecal','Eest'):
    A=np.array([x[a] for x in X]);B=np.array([x['Epr'] for x in X]);d=A-B;T=maxT(d,GG,5000);c=chance(A,B,5000)
    print('\n',a,'vs prusa %+.2f [%+.2f %+.2f] theirs nearer %d chance %.0f [%d %d]'%(d.mean(),*boot(d),c[0],c[1],*c[2]))
    for k,g in GG.items(): print('  %-18s n%3d %5.2f %5.2f %+.2f [%+.2f %+.2f] wins %d p %.3f fam %.3f'%(k,g.sum(),A[g].mean(),B[g].mean(),d[g].mean(),*boot(d[g]),(d[g]>0).sum(),*T[k]))
# what in Prusa's formula does it: switch off terms
var={'published':PR.PUBLISHED,'no lightness term':{**PR.PUBLISHED,'LS':0,'LI':0,'LKS':0},'no chroma term':{**PR.PUBLISHED,'CS':0,'CI':0},'no hue term':{**PR.PUBLISHED,'HP':0},'mixing only':{**PR.PUBLISHED,'PK':0}}
def cls(c): 
    s=set(c); return 'C+Y(+W)' if s in({1,3},{1,3,5}) else 'Y+W' if s=={3,5} else 'M/C+W' if 5 in s and 4 not in s else 'C+M(+Y)' if 4 not in s and s!={2,3} else 'M+Y' if s=={2,3} else 'K'
print('\nPrusa terms on job 1 and on its fitting set: mean dE (dL dC)')
for n,Pv in var.items():
    arm=dict(formula='prusa',colours=F.BUILTIN.hex,constants=Pv); p=F.predict_labs(arm,F.BUILTIN,REC[:24]); out=[]
    for g in('C+Y(+W)','Y+W','M/C+W','C+M(+Y)','M+Y','K'):
        I=[i for i in range(24) if cls(REC[i][0])==g]; out.append('%s %.1f (%+.0f %+.0f)'%(g,np.mean([de00(meas[i],p[i]) for i in I]),*np.mean([sgn(p[i],meas[i])[:2] for i in I],0)))
    I=[x for x in X if x['h'] in('CY','CWY')]; q=[PR.predict(list(zip(x['hs'],x['rt'])),Pv) for x in I]
    print(n.ljust(18),' | '.join(out),'all %.2f'%np.mean([de00(meas[i],p[i]) for i in range(24)]),'|| fitting-set C+Y %.1f (%+.0f %+.0f)'%(np.mean([de00(x['m'],y) for x,y in zip(I,q)]),*np.mean([sgn(y,x['m'])[:2] for x,y in zip(I,q)],0)),'all %.2f'%np.mean([de00(x['m'],PR.predict(list(zip(x['hs'],x['rt'])),Pv)) for x in X]))
