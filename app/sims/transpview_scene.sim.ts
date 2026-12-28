// throwaway: 3D Monte Carlo of small see-through scenes against per-pixel composition rules
import { it } from 'vitest';
import { deltaE00, hexToLab, linToLab, type RGB } from '../src/lib/color';
import { transparentOptics } from '../src/lib/lightmodel/v2/transparent';
import { adDiffuseTransmittance, adValue } from '../src/lib/lightmodel/v2/ad';
import { genericShared } from '../src/lib/genericOptics';
const NN=1.459,ri=genericShared().ri, RW=.85, RK=.022;
const O:Record<string,{mut:RGB,alb:RGB}>={
 C:transparentOptics({kind:'tinted',attenuationMm:5},'#0086D6') as any, M:transparentOptics({kind:'tinted',attenuationMm:5},'#EC008C') as any,
 Y:transparentOptics({kind:'tinted',attenuationMm:5},'#F4EE2A') as any, L:transparentOptics({kind:'clear'}) as any};
// boxes: later wins. rho scales the medium; surf = has a surface
type Box={lo:number[],hi:number[],m:string|null,rho:number};
const part=(lo:number[],hi:number[],m:string,hollow:boolean):Box[]=>{const w=1.2;const a:Box[]=[{lo,hi,m,rho:1}];if(hollow)a.push({lo:lo.map(v=>v+w),hi:hi.map(v=>v-w),m,rho:.05});return a};
interface Scene{n:string;boxes:Box[];floor:(x:number,y:number)=>number;cam:number[];dir:number[]}
let sd=1;const rnd=()=>{sd=(Math.imul(sd,1664525)+1013904223)>>>0;let z=sd;z=Math.imul(z^(z>>>15),z|1);z^=z+Math.imul(z^(z>>>7),z|61);return((z^(z>>>14))>>>0)/4294967296};
const at=(b:Box[],p:number[])=>{for(let i=b.length-1;i>=0;i--){const q=b[i];if(p[0]>q.lo[0]&&p[0]<q.hi[0]&&p[1]>q.lo[1]&&p[1]<q.hi[1]&&p[2]>q.lo[2]&&p[2]<q.hi[2])return q}return null};
function mc(s:Scene,ch:number,N:number){let sum=0;
 for(let k=0;k<N;k++){let p=[...s.cam],d=[...s.dir],w=1;let cur=at(s.boxes,p);let first=true;
  for(let it=0;it<4000;it++){
   let t=Infinity,ax=-1;
   for(const q of s.boxes)for(let a=0;a<3;a++){if(Math.abs(d[a])<1e-12)continue;for(const v of[q.lo[a],q.hi[a]]){const tt=(v-p[a])/d[a];if(tt>1e-7&&tt<t){const u=p.map((x,i)=>x+d[i]*tt);let ok=true;for(let j=0;j<3;j++)if(j!==a&&(u[j]<q.lo[j]-1e-9||u[j]>q.hi[j]+1e-9))ok=false;if(ok){t=tt;ax=a}}}}
   let tf=Infinity;if(d[2]<0){tf=-p[2]/d[2];}
   const o=cur&&cur.m?O[cur.m]:null;const mu=o?o.mut[ch]*cur!.rho:0;const tc=mu>0?-Math.log(1-rnd())/mu:Infinity;
   const tm=Math.min(t,tf,tc);
   if(tm===Infinity){sum+=w;break}
   p=p.map((x,i)=>x+d[i]*tm);
   if(tm===tc){w*=o!.alb[ch];const z=2*rnd()-1,f=2*Math.PI*rnd(),r=Math.sqrt(1-z*z);d=[r*Math.cos(f),r*Math.sin(f),z];}
   else if(tm===tf){w*=s.floor(p[0],p[1]);const u=rnd(),f=2*Math.PI*rnd(),r=Math.sqrt(u);d=[r*Math.cos(f),r*Math.sin(f),Math.sqrt(1-u)];p[2]=1e-6;cur=at(s.boxes,p)}
   else{const e=1e-5;const q=[...p];q[ax]+=Math.sign(d[ax])*e;const nx=at(s.boxes,q);
     const solid=(b:Box|null)=>!!b&&b.rho===1;
     // two touching solids of different parts: no air, no reflection
     const s1=solid(cur),s2=solid(nx);if(s1===s2)cur=nx;else{const n1=s1?NN:1,n2=s2?NN:1;const ci=Math.abs(d[ax]);const st2=(n1/n2)**2*(1-ci*ci);
      let R=1;let ct=0;if(st2<1){ct=Math.sqrt(1-st2);const rs=(n1*ci-n2*ct)/(n1*ci+n2*ct),rp=(n1*ct-n2*ci)/(n1*ct+n2*ci);R=(rs*rs+rp*rp)/2}
      if(rnd()<R){if(!cur&&first){break}d[ax]=-d[ax]}else{d=d.map((v,i)=>i===ax?Math.sign(v)*ct:v*n1/n2);cur=nx;first=false}}}
   if(w<.02){if(rnd()<.5)break;w*=2}
  }}return sum/N}
const cache=new Map<string,{a:number,ts:number,rs:number,td:number}>();
function slab(m:string,t:number,ch:number){const key=m+t.toFixed(3)+ch;let v=cache.get(key);if(v)return v;const o=O[m];
 const inp=(backing:any,mode:string)=>({geometry:{mode,theta:0,psi:0,depth:t,layer:t,backing},stack:{mat:Int32Array.of(0),zend:Float64Array.of(t)},materials:{mut:Float64Array.of(o.mut[ch]),alb:Float64Array.of(o.alb[ch]),g:Float64Array.of(0)},ri,photons:1,seed:1,lambertWeight:true,surface:{n:NN}}) as any;
 const d=adValue(inp({kind:'diffuser',r:0,specular:1},'transmit')).diffuser!;
 const a=adValue(inp({kind:'air',then:{kind:'lambert',r:0}},'top')).value;
 const td=adDiffuseTransmittance(inp({kind:'escape'},'transmit'));
 v={a,ts:d.ts,rs:d.rs,td};cache.set(key,v);return v}
const beer=(m:string,t:number,ch:number)=>Math.exp(-O[m].mut[ch]*(1-.5*O[m].alb[ch])*t);
type L={m:string,t:number};
function layers(s:Scene):{ls:L[],B:number}{ // straight ray
 let p=[...s.cam];const d=s.dir;const ls:L[]=[];const ev:number[]=[0];const tf=d[2]<0?-p[2]/d[2]:200;
 for(const q of s.boxes)for(let a=0;a<3;a++)for(const v of[q.lo[a],q.hi[a]]){const tt=(v-p[a])/d[a];if(tt>0&&tt<tf)ev.push(tt)}ev.push(tf);ev.sort((a,b)=>a-b);
 for(let i=0;i+1<ev.length;i++){if(ev[i+1]-ev[i]<1e-6)continue;const mid=p.map((x,j)=>x+d[j]*(ev[i]+ev[i+1])/2);const b=at(s.boxes,mid);if(!b)continue;const t=(ev[i+1]-ev[i])*b.rho;const last=ls[ls.length-1];ls.push({m:b.m!,t:b.rho===1?t:-t});void last}
 const e=p.map((x,j)=>x+d[j]*tf);return{ls,B:d[2]<0?s.floor(e[0],e[1]):1}}
const thin=(m:string,t:number,ch:number)=>{const e=Math.exp(-O[m].mut[ch]*(1-O[m].alb[ch])*t);return e};
const F0=((NN-1)/(NN+1))**2;const lay=(l:L,ch:number)=>l.t<0?{a:0,ts:thin(l.m,-l.t,ch),rs:0,td:thin(l.m,-l.t,ch)}:slab(l.m,l.t,ch);
const up=(ls:L[],B:number,f:(s:any,v:number)=>number,ch:number)=>{let v=B;for(let i=ls.length-1;i>=0;i--)v=f(lay(ls[i],ch),v);return v};
const rules:Record<string,(ls:L[],B:number,ch:number)=>number>={
 'slab R,T; background lit through the part (T2)':(ls,B,ch)=>up(ls,B,(s,v)=>s.a+s.ts*s.td*v/(1-s.rs*v),ch),
 'slab R,T; background lit freely (T)':(ls,B,ch)=>up(ls,B,(s,v)=>s.a+s.ts*v,ch),
 'slab R,T with interreflection; lit freely':(ls,B,ch)=>up(ls,B,(s,v)=>s.a+s.ts*v/(1-s.rs*v),ch),
 'absorption and Fresnel only (T)':(ls,B,ch)=>ls.reduce((v,l)=>v*thin(l.m,Math.abs(l.t),ch)*(l.t>0?(1-F0)**2:1),B),
 'today (three.js params, front face only)':(ls,B,ch)=>{if(!ls.length)return B;const m=ls[0].m;const T=[0,1,2].map(c=>beer(m,1.2,c));const tm=(T[0]+T[1]+T[2])/3;return tm*T[ch]*B+(1-tm)*(slab0(m,ch))},
};
const slab0=(m:string,ch:number)=>{const o=O[m];return adValue({geometry:{mode:'face',theta:90,psi:0,depth:1.2,layer:.2,backing:{kind:'mirror',r:ri}},stack:{mat:Int32Array.of(0),zend:Float64Array.of(.2)},materials:{mut:Float64Array.of(o.mut[ch]),alb:Float64Array.of(o.alb[ch]),g:Float64Array.of(0)},ri,photons:1,seed:1} as any).value};
const W=()=>RW,K=()=>RK;const n=(v:number[])=>{const l=Math.hypot(...v);return v.map(x=>x/l)};
const look=(to:number[],dir:number[])=>{const d=n(dir);return{cam:to.map((x,i)=>x-d[i]*80),dir:d}};
const big=200;
const S:Scene[]=[
 {n:'M slab 3 mm on white',boxes:part([-big,-big,0],[big,big,3],'M',false),floor:W,...look([0,0,0],[.001,.001,-1])},
 {n:'M slab 3 mm on black',boxes:part([-big,-big,0],[big,big,3],'M',false),floor:K,...look([0,0,0],[.001,.001,-1])},
 {n:'C slab 2 mm over Y slab 2 mm, 5 mm air, on white',boxes:[...part([-big,-big,0],[big,big,2],'Y',false),...part([-big,-big,7],[big,big,9],'C',false)],floor:W,...look([0,0,0],[.001,.001,-1])},
 {n:'M solid 10 mm cube on white, 35 deg',boxes:part([-5,-5,0],[5,5,10],'M',false),floor:W,...look([.1,.2,5],[.8,.15,-.57])},
 {n:'M hollow 20 mm cube on white, 35 deg',boxes:part([-10,-10,0],[10,10,20],'M',true),floor:W,...look([.1,.2,10],[.8,.15,-.57])},
 {n:'M hollow 20 mm cube on black, 35 deg',boxes:part([-10,-10,0],[10,10,20],'M',true),floor:K,...look([.1,.2,10],[.8,.15,-.57])},
 {n:'Y hollow cube 20 mm in front of C hollow cube, white floor, 20 deg',boxes:[...part([-22,-10,0],[-2,10,20],'Y',true),...part([2,-10,0],[22,10,20],'C',true)],floor:W,...look([0,.2,9],[.93,.05,-.34])},
 {n:'C hollow cube 20 mm, floor 60 mm behind it (raised), 35 deg',boxes:part([-10,-10,60],[10,10,80],'C',true),floor:W,...look([.1,.2,70],[.8,.15,-.57])},
 {n:'M hollow wall panel pair, checker floor white square',boxes:part([-3,-40,0],[3,40,40],'M',true),floor:W,...look([0,.2,20],[.8,.15,-.57])},
 {n:'Clear hollow cube on white, 35 deg',boxes:part([-10,-10,0],[10,10,20],'L',true),floor:W,...look([.1,.2,10],[.8,.15,-.57])},
];
it('scenes',()=>{const lb=(v:number[])=>{const l=linToLab(v.map(x=>Math.min(1,x/.85)) as RGB);return `L${l[0].toFixed(0)} C${Math.hypot(l[1],l[2]).toFixed(0)}`};
 for(const L of [2.5,5,10])for(const [n,h] of [['C','#0086D6'],['M','#EC008C'],['Y','#F4EE2A']]){O['X'+n+L]=transparentOptics({kind:'tinted',attenuationMm:L},h) as any;const f=(ts:number[],B:number)=>[0,1,2].map(c=>ts.reduce((v,t)=>{const s=slab('X'+n+L,t,c);return s.a+s.ts*v},B));console.log(`tint length ${L} ${n}: hollow part over white ${lb(f([1.2,1.2],.85))}, over black ${lb(f([1.2,1.2],.022))}`)}
 const T7=['#1e1e1e','#c42f88','#3f98cf','#5fb050','#e85cc4','#d03535','#f8dc48'].map(h=>{const l=hexToLab(h);return Math.hypot(l[1],l[2])});console.log('target mean chroma',T7.reduce((a,b)=>a+b)/7);
 const tot:Record<string,number[]>={};
 for(const s of S){const ref=[0,1,2].map(c=>{sd=7+c;return mc(s,c,120000)}) as RGB;const{ls,B}=layers(s);
  const lab=(v:number[])=>linToLab(v.map(x=>Math.min(1,Math.max(0,x/.85))) as RGB);const show=(v:number[])=>{const l=lab(v);return`L${l[0].toFixed(0)} C${Math.hypot(l[1],l[2]).toFixed(0)}`};
  console.log(`\n${s.n}: MC ${show(ref)}  layers ${ls.map(l=>l.m+l.t.toFixed(1)).join(',')}`);
  for(const[k,f]of Object.entries(rules)){const v=[0,1,2].map(c=>f(ls,B,c)) as RGB;const de=deltaE00(lab(ref),lab(v));(tot[k]??=[]).push(de);console.log(`   ${k}: ${show(v)} dE00 ${de.toFixed(1)}`)}}
 for(const[k,v]of Object.entries(tot))console.log(`flat ${k}: ${(v.slice(0,3).reduce((a,b)=>a+b)/3).toFixed(1)} bodies ${(v.slice(3).reduce((a,b)=>a+b)/(v.length-3)).toFixed(1)}`);console.log('\nmean dE00');for(const[k,v]of Object.entries(tot))console.log(`  ${k}: ${(v.reduce((a,b)=>a+b)/v.length).toFixed(1)} max ${Math.max(...v).toFixed(1)}`)});
