"""Whole card (coarse frame, one picture per lamp): do any lamps give paper, 4 white and 5 black strips of APC_0056 at once? Leave-one-out per strip section."""
import sys,json,pickle; D='/tmp/claude-0/s/258095967343/scratchpad/rendereval/'; R='/home/user/work/rendereval/tools/cardrender/'
sys.path[:0]=[D,R+'cycles',R+'render']
import numpy as np, diag, ridges
from scipy.optimize import nnls
from scipy.ndimage import map_coordinates, uniform_filter
cam=json.load(open(R+'render/scenes/card_0056.json'))['camera']; old=np.array([l['radiance'] for l in json.load(open(R+'render/scenes/card_0056.json'))['lights']]); new=np.array([l['radiance'] for l in json.load(open(D+'scene_new.json'))['lights']])
ph=ridges.load(D+'dec/r0056'); cap=pickle.load(open(D+'cap.pkl','rb'))
W=[(13,19),(42,48),(71,77),(100,106)]; K=[(0,3),(29,32),(58,61),(87,90),(116,119)]
P={}
for t,L in (('W',W),('K',K)):
    for i,(a,b) in enumerate(L):
        m=(b-a)*.25
        for h,z in (('lo',3),('hi',11)): P[f'{t}{i+1}{h}']=ridges.patch([a+m,0,z],[b-a-2*m,0,0],[0,0,6],1)
P['base top']=diag.PATCHES['card-right-end']['base top']
rng=np.random.default_rng(0); idx=rng.choice(len(cap['points']),150,replace=False); pts=cap['points'][idx]; pv=cap['values'][idx]
def samp(im,p,k):
    q=ridges.project(cam,p)/k; return np.stack([map_coordinates(im[...,c],[q[...,1]-.5,q[...,0]-.5],order=1,mode='nearest') for c in range(3)],-1)
def pat(im,p,k):
    s,t=np.meshgrid((np.arange(12)+.5)/12,(np.arange(24)+.5)/24); return samp(im,p['origin']+s[...,None]*p['along']+t[...,None]*p['across'],k).mean((0,1))
small=ph[:1512,:2016].reshape(378,4,504,4,3).mean((1,3))
real={k:pat(small,p,4) for k,p in P.items()}
for f in (sys.argv[1:] if __name__=="__main__" else []):
    S=np.load(f+'/frame.npy'); st=json.load(open(f+'/facts.json'))['step']; assert st==4
    Rsp={k:np.stack([pat(s,p,4) for s in S]) for k,p in P.items()}; Rp=np.stack([samp(uniform_filter(s,(3,3,0)),pts,4) for s in S])  # lamps, points, 3
    ks=[k for k in P if k!='base top']
    def fit(use,c,smooth=.05):
        A=np.vstack([(Rp[:,:,c].T/pv[:,c:c+1])*np.sqrt(10/len(pts))]+[(Rsp[k][:,c]/real[k][c])[None] for k in use]); b=np.r_[np.full(len(pts),np.sqrt(10/len(pts))),np.ones(len(use))]
        return nnls(np.vstack([A,smooth*np.eye(48)*A.mean()]),np.r_[b,np.zeros(48)])[0]
    print(f.split('/')[-1]); fm=lambda v:' '.join('%.2f'%x for x in v)
    for n,L in (('fitted lamps',old),('refit exact white',new)):
        print('  %-18s'%n,'W',fm([(Rsp[k][:,1]@L[:,1])/real[k][1] for k in ks if k[0]=='W']),'| K',fm([(Rsp[k][:,1]@L[:,1])/real[k][1] for k in ks if k[0]=='K']),'| base top %.2f'%((Rsp['base top'][:,1]@L[:,1])/real['base top'][1]),'| paper %.2f rms %.2f'%tuple((lambda r:(r.mean(),r.std()))(Rp[:,:,1].T@L[:,1]/pv[:,1])))
    for n,use in (('free: paper+W',[k for k in ks if k[0]=='W']),('free: paper+W+K',ks)):
        l=fit(use,1); print('  %-18s'%n,'W',fm([(Rsp[k][:,1]@l)/real[k][1] for k in ks if k[0]=='W']),'| K',fm([(Rsp[k][:,1]@l)/real[k][1] for k in ks if k[0]=='K']),'| base top %.2f'%((Rsp['base top'][:,1]@l)/real['base top'][1]),'| paper %.2f rms %.2f'%tuple((lambda r:(r.mean(),r.std()))(Rp[:,:,1].T@l/pv[:,1])))
    out=[]
    for i in range(5):
        l=fit([k for k in ks if k[:2]!=f'K{i+1}'],1); out+=[(Rsp[k][:,1]@l)/real[k][1] for k in ks if k[:2]==f'K{i+1}']
    print('   black strip left out, predicted/real',fm(out))
    # surface share: response of black strips, min over lamps etc.
    print('   real K % of W', fm([100*real[f'K{i}{h}'][1]/real[f'W{min(i,4)}{h}'][1] for i in range(1,6) for h in ('lo','hi')]))
