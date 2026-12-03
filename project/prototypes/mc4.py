import numpy as np, numba, math
@numba.njit(cache=True)
def reflect_g(fil, zend, P, D, core, mut, alb, g, Rback, N, seed, Ri):
    # like mc2.reflect2 but with Henyey-Greenstein anisotropy g[f] per filament (full 3D direction tracked)
    np.random.seed(seed)
    mumax=0.0
    for k in range(fil.shape[0]):
        if mut[fil[k]]>mumax: mumax=mut[fil[k]]
    if core>=0 and mut[core]>mumax: mumax=mut[core]
    tot=0.0
    for n in range(N):
        x=0.0; z=np.random.random()*P
        u1=np.random.random(); u2=np.random.random()
        ux=math.sqrt(u1); r=math.sqrt(1-u1); uz=r*math.cos(2*math.pi*u2); uy=r*math.sin(2*math.pi*u2)
        w=1.0
        for step in range(30000):
            s=-math.log(1.0-np.random.random())/mumax
            x+=ux*s; z+=uz*s
            if x<0.0:
                if np.random.random()<Ri:
                    x=-x; ux=-ux; continue
                tot+=w; break
            if x>D:
                if core<0:
                    if np.random.random()<Rback:
                        x=2*D-x; ux=-ux; continue
                    break
                f=core
                if x>D+6.0: break
            else:
                zz=z%P; f=fil[fil.shape[0]-1]
                for k in range(fil.shape[0]):
                    if zz<zend[k]:
                        f=fil[k]; break
            if np.random.random()*mumax>mut[f]: continue
            w*=alb[f]
            if w<1e-4: break
            gg=g[f]; xi=np.random.random()
            if abs(gg)<1e-3: ct=2*xi-1
            else:
                t=(1-gg*gg)/(1-gg+2*gg*xi); ct=(1+gg*gg-t*t)/(2*gg)
            if ct>1: ct=1.0
            if ct<-1: ct=-1.0
            st=math.sqrt(1-ct*ct); ph=2*math.pi*np.random.random(); cp=math.cos(ph); sp=math.sin(ph)
            if abs(uz)>0.99999:
                nx=st*cp; ny=st*sp; nz=ct*(1.0 if uz>0 else -1.0)
            else:
                d=math.sqrt(1-uz*uz)
                nx=st*(ux*uz*cp-uy*sp)/d+ux*ct
                ny=st*(uy*uz*cp+ux*sp)/d+uy*ct
                nz=-st*cp*d+uz*ct
            ux=nx; uy=ny; uz=nz
    return tot/N
