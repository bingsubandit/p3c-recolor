import re,collections,json
G='/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/gc/Metadata/plate_1.gcode'
tool=None;x=y=z=0.0;feat='';obj=None
ev=[]  # (tool,obj,feat,z,x,y,kind,e)
num=re.compile(r'([XYZEIJ])(-?[\d.]+)')
for line in open(G):
    if line.startswith('; FEATURE:'):feat=line[10:].strip();continue
    if line.startswith('; start printing object, unique label id:'):obj=int(line.split(':')[1]);continue
    if line.startswith('; stop printing object'):obj=None;continue
    if line[:1]=='T' and line[1:].strip().isdigit():tool=int(line[1:]);continue
    if not (line.startswith('G1 ') or line.startswith('G0 ') or line.startswith('G2 ') or line.startswith('G3 ')):continue
    code=line.split(';')[0]
    d=dict(num.findall(code))
    nx=float(d.get('X',x));ny=float(d.get('Y',y));nz=float(d.get('Z',z))
    if 'E' in d:
        e=float(d['E'])
        if e<0: kind='retract'
        elif 'X' in d or 'Y' in d: kind='path'
        else: kind='prime'
        ev.append((tool,obj,feat,nz,(x+nx)/2,(y+ny)/2,kind,e,nx,ny))
    x,y,z=nx,ny,nz
json.dump(ev,open('/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/gc/ev.json','w'))
c=collections.Counter((k,o is not None) for t,o,f,zz,xx,yy,k,e,a,b in ev);print(c)
objs=collections.Counter(o for t,o,f,zz,xx,yy,k,e,a,b in ev);print(objs)
print(collections.Counter(f for t,o,f,zz,xx,yy,k,e,a,b in ev if o is not None))
