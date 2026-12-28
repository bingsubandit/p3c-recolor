import json,sys
sys.path.insert(0,'/tmp/claude-0/s/258095967343/scratchpad/wp')
from j1 import *
o=json.load(open('/tmp/claude-0/s/258095967343/scratchpad/wp/own.json'))
def rl(a): 
    k,w=a['refK'],a['refW']; return [F.rel_lab([(p[i]-k[i])/(w[i]-k[i]) for i in range(3)]) for p in a['lin']]
own={k:rl(a) for k,a in o['arms'].items()}
if __name__=='__main__':
    print('estimate vs freeze',max(de00(a,b) for a,b in zip(own['estimate'],pred['estimate'])))
    lm=[sum(de00(meas[i],own[k][i]) for k in own if k!='estimate')/10 for i in range(28)]
    print('lmmap err vs frozen',max(abs(a-b) for a,b in zip(lm,E['lmmap'])), len(own))
