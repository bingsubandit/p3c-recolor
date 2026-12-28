from indep import *
def ap(r): return [max(1e-5,v*.83+.02) for v in r]
def rr(a,i): k,w=a['refK'],a['refW']; return ap([(a['lin'][i][c]-k[c])/(w[c]-k[c]) for c in range(3)])
rj={}
for n in 'AB':
    for x in rd[n]: rj[s['cellRecipe'][n][int(x['cell'][4:])-1]]=ap(x['rel'])
lmk=[k for k in o['arms'] if k!='estimate']
pr=F.predict_labs(arms['prusa'],F.BUILTIN,REC)
print('job 1: ln(measured/predicted) per channel R G B: lmmap | estimate | prusa')
for i in range(28):
    m=np.log(rj[i]); l=np.mean([np.log(rr(o['arms'][k],i)) for k in lmk],0); e=np.log(rr(o['arms']['estimate'],i)); q=np.log(np.maximum(1e-5,F.lab_to_lin(pr[i])))
    print(i,''.join('%s%02.0f'%('CMYKW'[a-1],100*b) for a,b in zip(*REC[i])).ljust(13),(m-l).round(2),(m-e).round(2),(m-q).round(2))
# same recipe across prints (dE00 and dL only)
cp=json.load(open(R+'data/benchmark/results.json'))['datasets']['ledger-check-print']['rows']
for r in cp:
    c=['CMYKW'.index(a)+1 for a,_ in r['mix']]; q=[b for _,b in r['mix']]
    for i in range(28):
        if key(c,q)==key(*REC[i]): print('same recipe, check print vs job1:',r['recipe'],'dE %.1f dL %+.1f'%(de00(r['measured_lab'],meas[i]),meas[i][0]-r['measured_lab'][0]))
