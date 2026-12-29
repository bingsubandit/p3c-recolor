import sys; sys.path[:0]=[sys.path[0]]
import numpy as np, json
from dec import *
import exact
o=json.load(open('/home/user/work/rendereval/app/tests/fixtures/historical/model_cone.json'))
mt=np.array(o['mut']);al=np.array(o['albedo'])
def R(slots,r,depth=6.):
    out=[]
    for c in range(3):
        t=sum(q*mt[s-1,c] for s,q in zip(slots,r)); a=sum(q*mt[s-1,c]*al[s-1,c] for s,q in zip(slots,r))/t
        out.append(exact.radiance(t,a,depth,64,30))
    return np.array(out)
# infinite homogeneous slab, uniform light, smooth; with and without first-surface reflection
r0=((1.459-1)/(2.459))**2
W,K=R([5],[1]),R([4],[1])
print('W',W.round(4),'K',K.round(4),'K inside only',(K-r0).round(4))
if __name__=="__main__":
  for n,sl,ra in (('cell16 low',[1,2,3],[.6,.25,.15]),('cell8 high',[4,5],[.45,.55])):
      C=R(sl,ra); g=read(C,K,W); print(n,C.round(4),'reading lin',g.round(4),'Lab',lab(g).round(2))
