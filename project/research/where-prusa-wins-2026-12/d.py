from chan import *
print('SETD ln(meas/pred) lmmap | estimate | prusa; signed')
sd=setD()
for c,r,l in sd:
    if len(c)>1 and 4 not in c:
        i=K[key(c,r)]; m=np.log(np.maximum(1e-4,F.lab_to_lin(l)))
        print(c,r,(m-np.mean([np.log(rr(o['arms'][k],i)) for k in lmk],0)).round(2),(m-np.log(rr(o['arms']['estimate'],i))).round(2))
