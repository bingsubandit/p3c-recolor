import sys,json,itertools,numpy as np
from multiprocessing import Pool
sys.path.insert(0,'.')
import photofit_cone as P
from mc3c import reflect_slope_c as reflect_slope
from black_patch import effective_ratios
r=json.load(open('res_cone/mc_1_-1.json'));mu=np.array(r['info']['mu']);Rb=r['info']['Rb'];alb=P.invert(mu,Rb)
ANG=[90,60,30,10]
recs=[((i,),(1.0,)) for i in range(5)]
for a,b in itertools.combinations(range(5),2):
  for p in range(1,20): recs.append(((a,b),(p/20,1-p/20)))
for a,b,c in itertools.combinations(range(5),3):
  for p in range(1,19):
    for q in range(1,20-p):
      recs.append(((a,b,c),(p/20,q/20,(20-p-q)/20)))
def run(i):
  comps,rat=recs[i];er=effective_ratios(list(comps),list(rat))
  fil,z=P.stack(list(comps),er)
  keep=[j for j in range(len(fil))]; # stack already ordered; drop zero-thickness handled by sim
  out=[]
  for th in ANG:
    out.append([float(reflect_slope(fil,z,P.LH,1.2,-1,np.ascontiguousarray(mu[:,c]),np.ascontiguousarray(alb[:,c]),Rb,20000,7+c,P.Ri,float(th))) for c in range(3)])
  return {'c':[x+1 for x in comps],'r':[round(x,4) for x in rat],'lin':[[round(v,5) for v in o] for o in out]}
if __name__=='__main__':
  with Pool(4) as pool: res=pool.map(run,range(len(recs)),chunksize=20)
  base=[[round(float(v),5) for v in b] for b in P.base]
  json.dump({'version':'2026-12-02 camera-angle fit + black patch (x3, floor 5%)','filaments':[{'slot':1,'name':'Cyan (Snapmaker)','hex':'#0086D6'},{'slot':2,'name':'Magenta (Snapmaker)','hex':'#EC008C'},{'slot':3,'name':'Yellow (Snapmaker)','hex':'#F4EE2A'},{'slot':4,'name':'Black (Overture)','hex':'#000000'},{'slot':5,'name':'White (Bambu)','hex':'#FFFFFF'}],
    'measured_base_lin':base,'angles_deg':ANG,'angle_note':'angle between the face and horizontal: 90 = vertical wall, 10 = nearly flat top','recipes':res},open('/home/claude/fs-app/data/recipes_cone.json','w'))
  print('done',len(res))
