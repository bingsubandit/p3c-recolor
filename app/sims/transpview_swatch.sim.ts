import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { deltaE00, hexToLab, linToLab, linToHex, type RGB } from '../src/lib/color';
import { modelFromSet, muPrior, type FilamentSet } from '../src/lib/filaments';
import { engineModel, engineObs, engineRgb } from '../src/lib/lightmodel/engine';
import { planRecipes } from '../src/lib/lightmodel/model';
import type { Backing } from '../src/lib/lightmodel/v2/types';
const T: Record<string,string> = { black:'#1e1e1e', magenta:'#c42f88', blue:'#3f98cf', green:'#5fb050', pink:'#e85cc4', red:'#d03535', yellow:'#f8dc48' };
const mk=(id:string,fs:[string,string,'clear'|'tinted'|undefined,number|undefined][]):FilamentSet=>({id,name:id,filaments:fs.map(([name,hex,k,td],i)=>({slot:i+1,name,hex,...(td?{td}:{}),...(k?{transparency:{kind:k}}:{})}))});
const cmy=(td?:number)=>[['Cyan','#0086D6','tinted',td],['Magenta','#EC008C','tinted',td],['Yellow','#F4EE2A','tinted',td],['Clear','#e4e7e5','clear',td&&100]] as any;
const sun=(td:boolean)=>[['Clear','#e4e7e5','clear',td?100:undefined],['Red','#e20010','tinted',td?39:undefined],['Orange','#f67405','tinted',td?100:undefined],['Blue','#0066d9','tinted',td?34.5:undefined]] as any;
const sets=[mk('CMYclear_TD30',cmy(30)),mk('CMYclear_noTD',cmy()),mk('SUNLU_TD',sun(true)),mk('SUNLU_noTD',sun(false)),mk('CMYopaque',cmy().slice(0,3).map((f:any)=>[f[0],f[1],undefined,undefined]))];
it('swatches',()=>{
  const out:any[]=[];
  for(const s of sets){
    for(const init of ['B','A'] as const){
      const model=modelFromSet(s,{transparentInit:init,photons:3000});
      const m=engineModel(model);
      const plan=planRecipes(s.filaments.length,3).specs.filter(r=>r.ratios.every(x=>Math.abs(x*10-Math.round(x*10))<1e-6));
      const geos:Record<string,(r:any)=>Backing|undefined>={
        app:()=>undefined,
        black:()=>({kind:'escape'}),
        white:()=>({kind:'lambert',r:.85}),
        hollowWhite:(r)=>({kind:'cavity',gap:8,farWall:{recipe:r,depth:1.2},then:{kind:'lambert',r:.85}}),
      };
      for(const g of Object.keys(geos)){
        let cand:{r:any,lin:RGB,lab:any}[];
        try{ cand=plan.map(r=>{const o=engineObs(m,r.comps,r.ratios);const b=geos[g](o.recipe);if(b)o.geom={...o.geom,backing:b};
          const v=engineRgb(m,o,1200,7).value.map(x=>Math.min(1,Math.max(0,x/.85))) as RGB;return{r,lin:v,lab:linToLab(v)}});
        }catch(e){console.log(s.id,init,g,'ERR',String(e));continue}
        const pure=cand.filter(c=>c.r.comps.length===1).map(c=>`${s.filaments[c.r.comps[0]].name}:L${c.lab[0].toFixed(0)}C${Math.hypot(c.lab[1],c.lab[2]).toFixed(0)}`).join(' ');
        const rows=Object.entries(T).map(([n,h])=>{const t=hexToLab(h);let best:any;for(const c of cand){const de=deltaE00(t,c.lab)+(c.r.comps.length-1);if(!best||de<best.de)best={de,c}}
          return{n,hex:linToHex(best.c.lin),L:best.c.lab[0],C:Math.hypot(best.c.lab[1],best.c.lab[2]),de:deltaE00(t,best.c.lab),r:best.c.r.comps.map((i:number,k:number)=>s.filaments[i].name[0]+s.filaments[i].name[1]+Math.round(best.c.r.ratios[k]*100)).join('+')}});
        const mean=(k:string)=>rows.reduce((a,b:any)=>a+b[k],0)/rows.length;
        const maxC=Math.max(...cand.map(c=>Math.hypot(c.lab[1],c.lab[2])));
        console.log(`${s.id} ${init} ${g}: meanC ${mean('C').toFixed(1)} meanDE ${mean('de').toFixed(1)} maxC ${maxC.toFixed(0)} | ${pure}`);
        out.push({set:s.id,init,g,rows,maxC});
      }
      console.log('  mut',model.filaments.map(f=>f.mut.map(x=>x.toFixed(2)).join('/')).join(' '),'alb',model.filaments.map(f=>f.alb.map(x=>x.toFixed(2)).join('/')).join(' '));
    }
  }
  writeFileSync(process.env.SIM_OUT!,JSON.stringify(out,null,1));
});
