import sys,json; R='/home/user/work/rendereval/tools/cardrender/'
sys.path[:0]=[R+'render',R]
import numpy as np, make_scene as ms
P='/home/user/p3c-keep/u20-reader/dec/APC_%s.f32'; O='/home/user/p3c-keep/u20-reader/harness-final/opt-%s.json'
ns='0056 0057 0059 0060 0075 0076 0077 0078 0079 0081 0082 0083 0084 0085 0087 0088 0092'.split()
Wu=[(13,19),(42,48),(71,77),(100,106)]; Ku=[(0,3),(29,32),(58,61),(87,90),(116,119)]
world=np.array([[0,0,20],[119,0,20],[119,0,0],[0,0,0]],float)
print('photo  dist view  W/paper by strip(green)        z top/bot W   K%ofW by strip (green)        K top/bottom   paper x-grad y-grad  paper R/G B/G')
for n in ns:
    a=np.fromfile(P%n,'f4').reshape(1512,2016,-1)[...,:3].astype(float)
    try: c=json.load(open(O%n))['corners']
    except Exception as e:
        if n=='0056': c=json.load(open('dec/r0056.json') if 0 else open('/tmp/claude-0/s/258095967343/scratchpad/rendereval/dec/r0056.json'))['corners']
        else: print(n,'no corners'); continue
    px=np.array([[q['x'],q['y']] for q in c]); size=(2016,1512)
    pose,f,rms=ms.pose_fit(world,px,size,np.array([59.5,-200.,50]),[59.5,0,10],1500.0)
    eye=pose[3:6]
    def win(u0,u1,z0,z1,y=0.,plane='wall',y0=0,y1=0):
        s,t=np.meshgrid(np.linspace(0.12,0.88,16),np.linspace(0.05,.95,24))
        if plane=='wall': p=np.stack([u0+s*(u1-u0),0*s,z0+t*(z1-z0)],-1)
        else: p=np.stack([u0+s*(u1-u0),y0+t*(y1-y0),0*s-1.5],-1)
        q,d=ms.project(pose,f,size,p); q=q.reshape(-1,2).astype(int); ok=(q[:,0]>=0)&(q[:,0]<2016)&(q[:,1]>=0)&(q[:,1]<1512)
        return np.median(a[q[ok,1],q[ok,0]],0) if ok.mean()>.8 else np.full(3,np.nan)
    W=np.array([win(u0,u1,3,17) for u0,u1 in Wu]); K=np.array([win(u0,u1,3,17) for u0,u1 in Ku])
    Wt=np.array([win(u0,u1,12,18) for u0,u1 in Wu]);Wb=np.array([win(u0,u1,2,8) for u0,u1 in Wu]); Kt=np.array([win(u0,u1,12,18) for u0,u1 in Ku]);Kb=np.array([win(u0,u1,2,8) for u0,u1 in Ku])
    pa=np.array([win(u0,u1,0,0,plane='p',y0=-22,y1=-12) for u0,u1 in Wu]); far=win(40,80,0,0,plane='p',y0=-40,y1=-32); near=win(40,80,0,0,plane='p',y0=-14,y1=-9)
    ki=np.interp([1.5,30.5,59.5,88.5,117.5],[16,45,74,103],W[:,1]) 
    v=eye-np.array([59.5,0,10]); 
    print(n,'%4.0f az%4.0f el%3.0f'%(np.linalg.norm(v),np.degrees(np.arctan2(v[0],-v[1])),np.degrees(np.arcsin(v[2]/np.linalg.norm(v)))),(W[:,1]/pa[:,1]).round(2),(np.nanmean(Wt[:,1]/Wb[:,1])).round(2),(100*K[:,1]/ki).round(1),(Kt[:,1]/Kb[:,1]).round(2), (pa[3,1]/pa[0,1]).round(2),(near[1]/far[1]).round(2),(pa[1]/pa[1,1]).round(2)[[0,2]],'rms%.1f'%rms, 'W R/G,B/G rel paper',((W/pa)/(W/pa)[:,1:2]).mean(0).round(3)[[0,2]])
