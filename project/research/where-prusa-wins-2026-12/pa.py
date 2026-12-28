from indep import *
for v in('prusa:a','prusa:c'):
    for i in (18,22,8,11,9,4,5):
        q=[F.predict_labs(A_[p][v],F.BUILTIN,REC)[i] for p in(0,1)]
        print(v,REC[i],[('%.1f'%de00(meas[i],x),'%+.0f%+.0f'%sgn(x,meas[i])[:2]) for x in q])
B={k:F.predict_labs(arms[k],F.BUILTIN,REC) for k in arms}
print('all methods on C+Y in job1, signed dL dC:',{k:['%.1f %+.0f%+.0f'%(de00(meas[i],B[k][i]),*sgn(B[k][i],meas[i])[:2]) for i in(18,22)] for k in B})
