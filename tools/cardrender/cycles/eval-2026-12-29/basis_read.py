import sys,json,pickle; D='/tmp/claude-0/s/258095967343/scratchpad/rendereval/'; R='/home/user/work/rendereval/tools/cardrender/'
sys.path[:0]=[D,R+'cycles',R+'render']
import numpy as np, diag, ridges
from scipy.optimize import nnls
from dec import lab,de,read
spec=json.load(open(R+'render/scenes/card_0056.json')); cam=spec['camera']
P={**diag.PATCHES['card-right-end-face'],'base top':diag.PATCHES['card-right-end']['base top'],'paper':diag.PATCHES['card-right-end']['paper']}
ph=ridges.load(D+'dec/r0056'); real=diag.patch_means(ph,cam,P)
old=np.array([l['radiance'] for l in spec['lights']]); new=np.array([l['radiance'] for l in json.load(open(D+'scene_new.json'))['lights']])
TR={'cell low':np.array([42.0,0,0]),'cell high':None}
import truth
tw,tk=truth.W,truth.K; tl={n:lab(read(truth.R(s,r),tk,tw)) for n,s,r in (('cell low',[1,2,3],[.6,.25,.15]),('cell high',[4,5],[.45,.55]))}
ins={n:lab(read(truth.R(s,r)-truth.r0,tk-truth.r0,tw-truth.r0)) for n,s,r in (('cell low',[1,2,3],[.6,.25,.15]),('cell high',[4,5],[.45,.55]))}
print('truth of the rendered plastic, Lab:',{k:v.round(1).tolist() for k,v in tl.items()})
rl={n:lab(read(real[n],real['black strip'],real['white strip'])) for n in tl}
print('light-model part: truth against photo dE',{n:round(de(tl[n],rl[n]),2) for n in tl})
def show(name,G):
    print(' ',name,'green render/photo:',{k:round(float(G[k][1]/real[k][1]),2) for k in P})
    g={n:lab(read(G[n],G['black strip'],G['white strip'])) for n in tl}
    print('     reading vs photo dE',{n:round(de(g[n],rl[n]),2) for n in tl},'| vs true value of the plastic',{n:round(de(g[n],tl[n]),2) for n in tl})
for f in sys.argv[1:]:
    S=np.load(f+'/crop.npy'); x,y,w,h=cam['crop'] if 0 else json.load(open(f+'/facts.json'))['camera']['crop']
    print(f.split('/')[-1],S.shape)
    Rsp={k:np.zeros((48,3)) for k in P}
    for i in range(48):
        full=np.zeros((cam['height'],cam['width'],3),'f4'); full[y:y+h,x:x+w]=S[i]
        m=diag.patch_means(full,cam,P)
        for k in P: Rsp[k][i]=m[k]
    np.savez(D+'rsp_'+f.split('/')[-1]+'.npz',**{k.replace(' ','_'):v for k,v in Rsp.items()})
    lin=lambda L:{k:(Rsp[k]*L).sum(0) for k in P}
    show('lamps as fitted',lin(old)); show('lamps refitted with exact white',lin(new)); show('even room',lin(np.ones((48,3))*.5))
