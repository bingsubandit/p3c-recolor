import sys; sys.path[:0]=['/home/user/work/rendereval/tools/cardrender/cycles','/home/user/work/rendereval/tools/cardrender/render']
import exact, render, mitsuba as mi
render.variant(mi)
s=[7.5,10,16]; a=[0.9992823201642784,0.9993613883778748,0.9993646983984512]
for c in range(3):
    ex=exact.radiance(s[c],a[c],6.0,96,32)
    m=[render.slab_reflectance(mi,s[c],a[c],al,256) for al in (0.02,0.1,0.2,0.4)]
    print(c,'exact smooth',round(ex,4),'mitsuba beckmann 0.02/.1/.2/.4',[round(x,4) for x in m],'exact/fit value',round(ex/m[2],3),flush=True)
