import sys,json; R='/home/user/work/rendereval/tools/cardrender/'
sys.path[:0]=[R+'render',R]
import numpy as np, make_scene as ms, lightfit
cap={}
of=lightfit.fit
def fit(points,values,centre,floor,boxes,walls=None):
    cap.update(points=points,values=values,centre=centre,floor=floor,boxes=boxes,walls=walls); return of(points,values,centre,floor,boxes,walls)
lightfit.fit=fit
for name,alb in (('old',None),('new',[.8662,.875,.8763]),('nowall',0)):
    if alb: ms.white_reflectance=lambda a=alb:a
    ms.card_scene('/tmp/claude-0/s/258095967343/scratchpad/rendereval/dec/r0056','/tmp/claude-0/s/258095967343/scratchpad/rendereval/scene_%s.json'%name,1626.0) if name!='nowall' else None
    if name=='nowall':
        L,f=of(*[cap[k] for k in ('points','values','centre','floor','boxes')]); print('nowall',f)
    else:
        s=json.load(open('/tmp/claude-0/s/258095967343/scratchpad/rendereval/scene_%s.json'%name)); L=s['lights']
    rad=np.array([l['radiance'] for l in L])
    wp,wv,wa=cap['walls']; lights=lightfit.room(cap['centre'],cap['floor'])[0]
    unit=lightfit.upright(wp,lights,cap['boxes'],cap['floor'],cap['centre'],1.0)   # radiance of albedo-1 matt wall
    E=unit@rad
    print(name,'wall light (matt albedo 1) green per point',E[:,1].round(3),'photo wall/that',(wv/E).mean(0).round(3), 'x true 0.875 / photo', (E*[.8662,.875,.8763]/wv).mean(0).round(3), 'right strip',(E*[.8662,.875,.8763]/wv)[-2:].round(3).tolist())
np.save('/tmp/claude-0/s/258095967343/scratchpad/rendereval/pts.npy',cap['points'])
import pickle;pickle.dump(cap,open('/tmp/claude-0/s/258095967343/scratchpad/rendereval/cap.pkl','wb'))
