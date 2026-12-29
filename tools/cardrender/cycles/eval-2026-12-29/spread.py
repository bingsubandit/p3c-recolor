import sys,json; D='/tmp/claude-0/s/258095967343/scratchpad/rendereval/'; R='/home/user/work/rendereval/tools/cardrender/'
sys.path[:0]=[D,R+'cycles',R+'render',R]
import numpy as np, diag, ridges, truth
from frame_fit import samp,real,cam,old,new
from dec import lab,de,read,B
import card
lay=card.layout(); C=lay['cells']; T=[lab(read(truth.R(c['slots'],c['ratios']),truth.K,truth.W)) for c in C]
Wm=[16,45,74,103]; Km=[1.5,30.5,59.5,88.5,117.5]
def box(im,u0,u1,z0,z1):
    s,t=np.meshgrid(np.linspace(u0,u1,10),np.linspace(z0,z1,16)); return samp(im,np.stack([s,0*s,t],-1),4).mean((0,1))
def prep(S):
    return dict(c=np.stack([[box(s,c['u0']+3,c['u1']-3,20-c['v1']+2,20-c['v0']-2) for c in C] for s in S]),k=np.stack([[[box(s,u-.7,u+.7,z,z+6) for u in Km] for z in (2,12)] for s in S]),w=np.stack([[[box(s,u-1.8,u+1.8,z,z+6) for u in Wm] for z in (2,12)] for s in S]))
def reading(P,L):
    q={k:np.einsum('l...c,lc->...c',v,L) for k,v in P.items()}; out=[]
    for i,c in enumerate(C):
        r=1 if c['v0']==0 else 0; u=(c['u0']+c['u1'])/2
        k=np.array([np.exp(np.interp(u,Km,np.log(np.maximum(q['k'][r,:,x],1e-6)))) for x in range(3)]); w=np.array([np.polyval(np.polyfit(Wm,q['w'][r,:,x],1),u) for x in range(3)])
        out.append(lab(read(q['c'][i],k,w)))
    kk=q['k'][:,:,1]/q['w'][:,:,1].mean()
    return np.array(out),100*kk
blk=np.array([4 in c['slots'] for c in C])
if __name__=='__main__':
  for f in sys.argv[1:]:
    P=prep(np.load(f+'/frame.npy')); print(f.split('/')[-1]); one=np.ones(3)
    for n,L in (('fitted lamps',old),('refit',new),('even room',np.ones((48,3)))):
        r,k=reading(P,L); e=np.array([de(a,b) for a,b in zip(r,T)]); print(' ',n,'reader error vs truth: median %.2f max %.2f, with black %.2f without %.2f'%(np.median(e),e.max(),np.median(e[blk]),np.median(e[~blk])),'| cells',e.round(1),'| K%% %.1f-%.1f'%(k.min(),k.max()))
    rng=np.random.default_rng(1); RR=[];E=[];KK=[]
    lights=json.load(open(R+'render/scenes/card_0056.json'))['lights']; ctr=np.array([l['centre'] for l in lights])
    for s in range(200):
        i=rng.integers(16,48); L=np.ones((48,3)); near=np.argsort(((ctr-ctr[i])**2).sum(1))[:rng.integers(1,4)]; L[near]*=rng.uniform(5,40)
        r,k=reading(P,L); RR.append(r); KK.append([k.min(),k.max()]); E.append([de(a,b) for a,b in zip(r,T)])
    RR=np.array(RR);E=np.array(E);KK=np.array(KK)
    dd=[]
    for s in range(200):
        o=rng.choice(200,5); m=RR[o].mean(0); dd.append([de(a,b) for a,b in zip(RR[s],m)])
    dd=np.array(dd); print('  200 lightings (one window of 1-3 lamps, 5-40x the room): error vs truth median %.2f p90 %.2f; photo against mean of 5 others median %.2f, with black %.2f without %.2f; common to all lightings (error of the mean reading) median %.2f'%(np.median(E),np.percentile(E,90),np.median(dd),np.median(dd[:,blk]),np.median(dd[:,~blk]),np.median([de(a,b) for a,b in zip(RR.mean(0),T)])),'K%% min..max over strips: median %.1f..%.1f, largest %.1f'%(np.median(KK[:,0]),np.median(KK[:,1]),KK.max()))
    print('  per cell: own spread',np.median(dd,0).round(1),'\n            bias of mean',np.array([de(a,b) for a,b in zip(RR.mean(0),T)]).round(1))
