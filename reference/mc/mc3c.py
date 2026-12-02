import numpy as np, numba, math
COSC=math.cos(math.radians(19.47))
# Staircase (sloped) wall cross-section. Layer j occupies z in [jP,(j+1)P), x >= j*w (w=P/tan(theta)).
# theta=90 is a vertical wall (w=0). The top face of each step exposes that layer's top sublayer.
@numba.njit(cache=True)
def reflect_slope_c(fil, zend, P, D, core, mut, alb, Rback, N, seed, Ri, theta):
    np.random.seed(seed)
    w = P/math.tan(theta*math.pi/180) if theta < 89.999 else 0.0
    L = math.sqrt(P*P+w*w)
    nx = -P/L; nz = w/L          # outward macro normal
    tx = w/L;  tz = P/L          # macro tangent (up the slope)
    mumax = 60.0                 # caps free-flight steps at ~0.017 mm for facet detection
    for k in range(fil.shape[0]):
        if mut[fil[k]] > mumax: mumax = mut[fil[k]]
    if core >= 0 and mut[core] > mumax: mumax = mut[core]
    tot = 0.0
    for n in range(N):
        s0 = (np.random.random()-0.5)*200*L
        x = 0.0 + tx*s0 - nx*1e-6*0 + nx*1e-4
        z = P + tz*s0 + nz*1e-4
        u1 = np.random.random(); u2 = np.random.random()
        a = math.sqrt(u1); b = math.sqrt(1-u1)*math.cos(2*math.pi*u2)
        ux = -a*nx + b*tx; uz = -a*nz + b*tz
        wt = 1.0
        inside = False
        for step in range(200000):
            s = -math.log(1.0-np.random.random())/mumax
            x1 = x+ux*s; z1 = z+uz*s
            j = math.floor(z1/P)
            in1 = x1 >= j*w
            if not in1:
                if inside:
                    # leaving material: find facet of the layer we were in
                    j0 = math.floor(z/P)
                    if np.random.random() < Ri:
                        if z1 >= (j0+1)*P and x1 >= j0*w:
                            uz = -uz          # top facet
                        else:
                            ux = -ux          # side facet
                        continue
                    inside = False
                x = x1; z = z1
                h = (x-0.0)*nx + (z-P)*nz
                if h > 0 and ux*nx+uz*nz > 0:
                    if ux*nx+uz*nz > COSC: tot += wt
                    break
                continue
            inside = True
            x = x1; z = z1
            d = x - j*w
            if d > D:
                if core < 0:
                    if np.random.random() < Rback:
                        x = j*w + 2*D - x + j*w if False else 2*(j*w+D) - x
                        ux = -ux; continue
                    break
                f = core
                if d > D+6.0: break
            else:
                zz = z - j*P; f = fil[fil.shape[0]-1]
                for k in range(fil.shape[0]):
                    if zz < zend[k]:
                        f = fil[k]; break
            if np.random.random()*mumax > mut[f]: continue
            wt *= alb[f]
            if wt < 1e-4: break
            cz = 2*np.random.random()-1; ph = 2*math.pi*np.random.random(); sz = math.sqrt(1-cz*cz)
            ux = cz; uz = sz*math.cos(ph)
    return tot/N/(1-COSC*COSC)
