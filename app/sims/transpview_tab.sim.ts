import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { modelFromSet, type FilamentSet } from '../src/lib/filaments';
import { engineModel, engineObs, engineRgb } from '../src/lib/lightmodel/engine';
import { previewOptics, transmissiveParams } from '../src/lib/previewOptics';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { genericShared } from '../src/lib/genericOptics';
import { toDisplayLin } from '../src/lib/optimizer';
import type { RGB } from '../src/lib/color';
const set:FilamentSet={id:'x',name:'x',filaments:[['Cyan','#0086D6','tinted',100],['Magenta','#EC008C','tinted',100],['Yellow','#F4EE2A','tinted',100],['Clear','#e4e7e5','clear',100]].map(([name,hex,kind,td],i)=>({slot:i+1,name,hex,td,transparency:{kind}} as any))};
const R:Record<string,[number[],number[]]>={yellow:[[3],[1]],violet:[[1,2],[.5,.5]],pink:[[2],[1]],red:[[2,3],[.5,.5]],green:[[1,3],[.4,.6]],blue:[[1],[1]],clear:[[4],[1]]};
it('t',()=>{const ri=genericShared().ri;const N=64,MAX=4;
 const B0=modelFromSet(set,{photons:4000}),A0=modelFromSet(set,{transparentInit:'A',photons:4000});
 const out:any={N,MAX,names:Object.keys(R),after:[],afterB:[],before:[],beforeA:[]};
 for(const [slots,ratios] of Object.values(R)){
  for(const [key,A] of [['after',A0],['afterB',B0]] as any){const mut=[0,1,2].map(c=>slots.reduce((s,x,i)=>s+ratios[i]*A.filaments[x-1].mut[c],0));const mus=[0,1,2].map(c=>slots.reduce((s,x,i)=>s+ratios[i]*A.filaments[x-1].mut[c]*A.filaments[x-1].alb[c],0));
  const a:number[]=[],ts:number[]=[];
  for(let k=0;k<N;k++){const t=Math.max(.01,k*MAX/(N-1));for(let c=0;c<3;c++){
   const inp=(backing:any,mode:string)=>({geometry:{mode,theta:0,psi:0,depth:t,layer:t,backing},stack:{mat:Int32Array.of(0),zend:Float64Array.of(t)},materials:{mut:Float64Array.of(mut[c]),alb:Float64Array.of(mus[c]/mut[c]),g:Float64Array.of(0)},ri,photons:1,seed:1,lambertWeight:true,surface:{n:1.459}}) as any;
   a.push(adValue(inp({kind:'air',then:{kind:'lambert',r:0}},'top')).value);ts.push(adValue(inp({kind:'diffuser',r:0,specular:1},'transmit')).diffuser!.ts)}}
  out[key].push({a,ts,mua:mut.map((m,c)=>m-mus[c])});}
  for(const [key,B] of [['before',B0],['beforeA',A0]] as any){const m2=engineModel(B);const body=toDisplayLin(engineRgb(m2,engineObs(m2,slots.map(s=>s-1),ratios),6000,7).value as RGB);
  out[key].push({body,p:transmissiveParams(previewOptics({slots,ratios},B))});}
 }
 writeFileSync('proto/tables.json',JSON.stringify(out));
});
