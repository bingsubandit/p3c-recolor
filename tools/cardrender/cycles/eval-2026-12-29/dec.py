import sys,json,itertools
sys.path[:0]=['/home/user/work/rendereval/tools/cardrender/cycles','/home/user/work/rendereval/tools/cardrender/render']
import numpy as np, diag, ridges
def lab(l):
    M=np.array([[.4124564,.3575761,.1804375],[.2126729,.7151522,.0721750],[.0193339,.1191920,.9503041]])
    x=M@np.clip(l,1e-6,None)/np.array([.95047,1,1.08883]); f=np.where(x>216/24389,np.cbrt(x),(24389/27*x+16)/116)
    return np.array([116*f[1]-16,500*(f[0]-f[1]),200*(f[1]-f[2])])
def de(a,b):
    from math import radians as r,degrees,atan2,hypot,sin,cos,exp,sqrt
    L1,a1,b1=a;L2,a2,b2=b;C=(hypot(a1,b1)+hypot(a2,b2))/2;G=.5*(1-sqrt(C**7/(C**7+25**7)))
    a1*=1+G;a2*=1+G;C1=hypot(a1,b1);C2=hypot(a2,b2);h1=degrees(atan2(b1,a1))%360;h2=degrees(atan2(b2,a2))%360
    dh=h2-h1
    if dh>180:dh-=360
    if dh<-180:dh+=360
    dH=2*sqrt(C1*C2)*sin(r(dh/2));Lm=(L1+L2)/2;Cm=(C1+C2)/2
    hm=(h1+h2)/2 if abs(h1-h2)<=180 else ((h1+h2+360)/2 if h1+h2<360 else (h1+h2-360)/2)
    T=1-.17*cos(r(hm-30))+.24*cos(r(2*hm))+.32*cos(r(3*hm+6))-.2*cos(r(4*hm-63))
    SL=1+.015*(Lm-50)**2/sqrt(20+(Lm-50)**2);SC=1+.045*Cm;SH=1+.015*Cm*T
    RT=-2*sqrt(Cm**7/(Cm**7+25**7))*sin(r(60*exp(-((hm-275)/25)**2)))
    x,y,z=(L2-L1)/SL,(C2-C1)/SC,dH/SH
    return sqrt(x*x+y*y+z*z+RT*y*z)
B=dict(W=np.array([.85]*3),K=np.array([.02213,.02226,.02546]))
def read(c,k,w): return (c-k)/(w-k)*(B['W']-B['K'])+B['K']
if __name__=='__main__':
    spec=json.load(open('/home/user/work/rendereval/tools/cardrender/render/scenes/card_0056.json'))
    ph=ridges.load(sys.argv[1]); P=diag.PATCHES['card-right-end-face']
    for f in sys.argv[2:]:
        im,facts=diag.on_grid(f); R=diag.patch_means(ph,facts['camera'],P); G=diag.patch_means(im,facts['camera'],P)
        print(f.split('/')[-1])
        for p in ('cell low','cell high'):
            real=read(R[p],R['black strip'],R['white strip'])
            out={}
            for n in range(8):
                s=[(G if n>>i&1 else R)[q] for i,q in enumerate((p,'black strip','white strip'))]
                out[''.join(q for i,q in enumerate('CKW') if n>>i&1) or '-']=round(de(lab(real),lab(read(*s))),2)
            g=read(G[p],G['black strip'],G['white strip'])
            print(' ',p,'photo lin',real.round(4),'Lab',lab(real).round(2),'| render lin',g.round(4),'Lab',lab(g).round(2)); print('    dE with rendered part(s):',out)
            # single level factor on white that best matches
            for k in (1/1.21,1/1.3):
                print('    render, white x %.3f:'%k, round(de(lab(real),lab(read(G[p],G['black strip'],G['white strip']*k))),2), ' whole face x: unchanged')
