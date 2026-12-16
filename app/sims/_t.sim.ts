import { it } from 'vitest';
import { BUILTIN_SET, modelFromSet } from '../src/lib/filaments';
import { engineModel, engineObs, engineRgb } from '../src/lib/lightmodel/engine';
it('t',()=>{
const t0=Date.now();
const m = modelFromSet(BUILTIN_SET,{photons:3000,iters:14});
console.log('modelFromSet ms',Date.now()-t0, JSON.stringify(m.filaments.map(f=>f.alb.map(x=>+x.toFixed(4)))));
const e=engineModel(m);
for (const rec of [[[0],[1]],[[0,4],[0.5,0.5]],[[0,1,3],[0.4,0.4,0.2]],[[3],[1]],[[3,4],[0.1,0.9]]] as [number[],number[]][]) {
 const o=engineObs(e,rec[0],rec[1]);
 const t=Date.now(); const r=engineRgb(e,o,10000,7); console.log(rec[0],'engine 10k ms',Date.now()-t, r.value.map(x=>x.toFixed(4)), r.variance.map(x=>Math.sqrt(x).toExponential(2)));
}},300000);
