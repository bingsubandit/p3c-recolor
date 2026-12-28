import * as THREE from 'three';
import tab from './tables.json' with {type:'json'};
const q=new URLSearchParams(location.search);const mode=q.get('mode')||'peel',W=+(q.get('w')||1100),H=+(q.get('h')||860),NL=+(q.get('n')||12),AA=+(q.get('aa')||8),SOLID=q.get('solid')==='1',scene_=q.get('scene')||'shapes';
const r=new THREE.WebGLRenderer({canvas:document.getElementById('c'),antialias:true,preserveDrawingBuffer:true});r.setSize(W,H);r.setClearColor(0xdadada);r.transmissionResolutionScale=.5;r.toneMapping=THREE.NoToneMapping;
const cam=new THREE.PerspectiveCamera(35,W/H,1,1000);cam.up.set(0,0,1);
const idx=Object.fromEntries(tab.names.map((n,i)=>[n,i]));
const O=q.get('optics')||'';if(O==='A')tab.before=tab.beforeA;if(O==='B')tab.after=tab.afterB;
const parts=[];const add=(g,n,x,y,z)=>{g=g.index?g.toNonIndexed():g;g.translate(x,y,z);g.computeVertexNormals();parts.push({g,n})};
if(scene_==='shapes'){
 const T=(r,n,x,y,rx=0)=>{const g=new THREE.TetrahedronGeometry(r);g.rotateX(rx);g.computeBoundingBox();add(g,n,x,y,-g.boundingBox.min.z)};
 const P=(G,n,x,y,rx=.4)=>{G.rotateX(rx);G.computeBoundingBox();add(G,n,x,y,-G.boundingBox.min.z)};
 T(17,'green',-26,4,.6);P(new THREE.DodecahedronGeometry(12),'yellow',0,14);P(new THREE.IcosahedronGeometry(13),'pink',-6,-14);
 const s=(x,y)=>add(new THREE.SphereGeometry(13,48,32),'violet',x,y,13);s(28,16);s(34,-12);
 P(new THREE.OctahedronGeometry(10),'red',14,-6);P(new THREE.DodecahedronGeometry(8),'blue',22,-26);
 cam.position.set(10,-120,85);cam.lookAt(4,0,8);
}else if(scene_==='heavy'){for(let i=0;i<4;i++)add(new THREE.SphereGeometry(13,400,310),['violet','pink','yellow','blue'][i],i*17-26,i%2*14,13);cam.position.set(10,-120,85);cam.lookAt(4,0,8);
}else if(scene_==='touch'){add(new THREE.BoxGeometry(16,16,16),'yellow',-8,0,8);add(new THREE.BoxGeometry(16,16,16),'blue',8,0,8);add(new THREE.BoxGeometry(16,16,10),'pink',0,0,21);const g=new THREE.BoxGeometry(14,14,14).toNonIndexed();const a=g.attributes.position.array;const cut=new THREE.BufferGeometry();cut.setAttribute('position',new THREE.BufferAttribute(a.slice(0,a.length-18),3));add(cut,'red',34,0,7);cam.position.set(20,-110,60);cam.lookAt(8,0,10);
}else{ // rows
 ['yellow','pink','blue','green','red','violet','clear'].forEach((n,i)=>add(new THREE.BoxGeometry(14,14,14),n,-54+i*18,0,7));add(new THREE.BoxGeometry(120,3,22),'blue',0,22,11);
 cam.position.set(0,-150,60);cam.lookAt(0,4,8);
}
const cv=document.createElement('canvas');cv.width=cv.height=64;const g2=cv.getContext('2d');g2.fillStyle='#e9e7df';g2.fillRect(0,0,64,64);g2.fillStyle='#8f8d84';g2.fillRect(0,0,32,32);g2.fillRect(32,32,32,32);
const tx=new THREE.CanvasTexture(cv);tx.colorSpace=THREE.SRGBColorSpace;tx.wrapS=tx.wrapT=THREE.RepeatWrapping;tx.repeat.set(10,10);tx.anisotropy=8;tx.generateMipmaps=true;
const floor=new THREE.Mesh(new THREE.PlaneGeometry(400,400),new THREE.MeshBasicMaterial({map:tx}));floor.position.z=-.4;
const base=new THREE.Scene();base.background=new THREE.Color(0xdadada);base.add(floor);
window.info={};
if(mode==='before'){
 base.add(new THREE.AmbientLight(0xffffff,Math.PI*.6));const d=new THREE.DirectionalLight(0xffffff,Math.PI*.4);d.position.copy(cam.position);base.add(d);
 for(const {g,n} of parts){const b=tab.before[idx[n]],p=b.p;const m=new THREE.MeshPhysicalMaterial({color:new THREE.Color().setRGB(...b.body,THREE.LinearSRGBColorSpace),transmission:p.transmission,thickness:p.thickness,attenuationColor:new THREE.Color().setRGB(...p.attenuationColor,THREE.LinearSRGBColorSpace),attenuationDistance:p.attenuationDistance,roughness:p.roughness,specularIntensity:0,ior:p.ior,side:THREE.DoubleSide});
  m.onBeforeCompile=sh=>{sh.fragmentShader=sh.fragmentShader.replace('#include <transmission_fragment>',THREE.ShaderChunk.transmission_fragment.replace('material.diffuseContribution,','vec3( 1.0 ),'))};base.add(new THREE.Mesh(g,m))}
 const t0=performance.now();for(let i=0;i<5;i++){r.render(base,cam);r.getContext().readPixels(0,0,1,1,6408,5121,new Uint8Array(4))}info.ms=(performance.now()-t0)/5;
}else{
 // one geometry, region attribute
 let n=0;for(const p of parts)n+=p.g.attributes.position.count;const pos=new Float32Array(n*3),nor=new Float32Array(n*3),reg=new Float32Array(n);let o=0;
 for(const p of parts){pos.set(p.g.attributes.position.array,o*3);nor.set(p.g.attributes.normal.array,o*3);reg.fill(idx[p.n],o,o+p.g.attributes.position.count);o+=p.g.attributes.position.count}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('normal',new THREE.BufferAttribute(nor,3));g.setAttribute('reg',new THREE.BufferAttribute(reg,1));
 const LN=Math.min(NL,12);
 const mk=()=>new THREE.WebGLRenderTarget(W,H,{type:THREE.HalfFloatType,format:THREE.RGBAFormat,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthTexture:new THREE.DepthTexture(W,H,THREE.FloatType)});
 const layers=Array.from({length:LN},mk);
 const bg=new THREE.WebGLRenderTarget(W,H,{type:THREE.HalfFloatType,samples:4});
 const pm=new THREE.ShaderMaterial({side:THREE.DoubleSide,uniforms:{prev:{value:null},first:{value:1}},vertexShader:`attribute float reg;varying float vr;varying vec3 vn,vp;void main(){vr=reg;vn=normalMatrix*normal;vec4 p=modelViewMatrix*vec4(position,1.);vp=p.xyz;gl_Position=projectionMatrix*p;}`,
  fragmentShader:`uniform highp sampler2D prev;uniform int first;varying float vr;varying vec3 vn,vp;
  void main(){float key=(vr+1.)*2.+(gl_FrontFacing?1.:0.);float z=floor(gl_FragCoord.z*2097152.)/2097152.+key*1.9e-8/1.;
   if(first==0&&z<=texelFetch(prev,ivec2(gl_FragCoord.xy),0).x+1e-8)discard;
   gl_FragDepth=z;gl_FragColor=vec4(vr+1.,abs(dot(normalize(vn),normalize(vp))),length(vp),gl_FrontFacing?1.:-1.);}`});
 const ps=new THREE.Scene();ps.add(new THREE.Mesh(g,pm));
 const N=tab.N,rows=tab.names.length;const mkT=k=>{const a=new Float32Array(N*rows*4);tab.after.forEach((t,j)=>{for(let i=0;i<N;i++){for(let c=0;c<3;c++)a[(j*N+i)*4+c]=t[k][i*3+c]}});const t=new THREE.DataTexture(a,N,rows,THREE.RGBAFormat,THREE.FloatType);t.needsUpdate=true;return t};
 const mua=tab.after.map(t=>new THREE.Vector3(...t.mua));
 const cm=new THREE.ShaderMaterial({uniforms:{L:{value:layers.map(l=>l.texture)},A:{value:mkT('a')},T:{value:mkT('ts')},bg:{value:bg.texture},mua:{value:mua}},vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:`uniform sampler2D L[${LN}];uniform sampler2D A,T,bg;uniform vec3 mua[${rows}];
  vec3 look(sampler2D s,float r,float t){float x=clamp(t/${tab.MAX.toFixed(1)}*${(N-1).toFixed(1)},0.,${(N-1).toFixed(1)}-.001);int i=int(x);return mix(texelFetch(s,ivec2(i,int(r)),0).rgb,texelFetch(s,ivec2(i+1,int(r)),0).rgb,fract(x));}
  void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 l[${LN}];int n=0;
   ${Array.from({length:LN},(_,i)=>`l[${i}]=texelFetch(L[${i}],p,0);if(l[${i}].x>.5)n=${i+1};`).join('\n')}
   vec3 acc=vec3(0.),tr=vec3(1.);
   // front to back: every crossing is one wall; between an entry and the next exit of the same part lies its infill
   for(int i=0;i<n;i++){float r=l[i].x-1.;float ci=l[i].y;float ct=sqrt(1.-(1.-ci*ci)/(1.459*1.459));
    float chord=1e3;bool enter=l[i].w>0.;
    if(enter){for(int k=i+1;k<n;k++)if(l[k].x==l[i].x&&l[k].w<0.){chord=l[k].z-l[i].z;break;}}
    else{for(int k=i-1;k>=0;k--)if(l[k].x==l[i].x&&l[k].w>0.){chord=l[i].z-l[k].z;break;}}
    float t=min(1.2/ct,chord*.5);
    acc+=tr*look(A,r,t)/.85;tr*=look(T,r,t);
    if(enter&&chord<999.){float inner=max(0.,chord-2.*t)*${SOLID?'1.0':'.05'};tr*=exp(-mua[int(r)]*inner);}
   }
   gl_FragColor=vec4(acc+tr*texelFetch(bg,p,0).rgb,1.);}`});
 const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),cm);quad.frustumCulled=false;const qs=new THREE.Scene();qs.add(quad);
 const acc=[0,1].map(()=>new THREE.WebGLRenderTarget(W,H,{type:THREE.FloatType,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter}));const one=new THREE.WebGLRenderTarget(W,H,{type:THREE.HalfFloatType,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
 const am=new THREE.ShaderMaterial({uniforms:{a:{value:null},b:{value:null},k:{value:0}},vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:'uniform sampler2D a,b;uniform float k;void main(){ivec2 p=ivec2(gl_FragCoord.xy);gl_FragColor=mix(texelFetch(a,p,0),texelFetch(b,p,0),k);}'});
 const out=new THREE.ShaderMaterial({uniforms:{a:{value:null}},vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:'uniform sampler2D a;void main(){gl_FragColor=linearToOutputTexel(vec4(clamp(texelFetch(a,ivec2(gl_FragCoord.xy),0).rgb,0.,1.),1.));}'});
 const as=new THREE.Scene(),aq=new THREE.Mesh(quad.geometry,am);aq.frustumCulled=false;as.add(aq);
 const frame=j=>{cam.setViewOffset(W,H,j[0],j[1],W,H);r.setRenderTarget(bg);r.render(base,cam);
  r.setClearColor(0,0);for(let i=0;i<LN;i++){pm.uniforms.first.value=i?0:1;pm.uniforms.prev.value=i?layers[i-1].depthTexture:null;r.setRenderTarget(layers[i]);r.clear();r.render(ps,cam)}
  r.setRenderTarget(one);r.render(qs,cam)};
 frame([0,0]);const px=new Uint8Array(4);r.setRenderTarget(null);aq.material=out;out.uniforms.a.value=one.texture;r.render(as,cam);r.getContext().readPixels(0,0,1,1,6408,5121,px);
 const t0=performance.now();for(let i=0;i<5;i++){frame([0,0]);r.setRenderTarget(null);r.render(as,cam);r.getContext().readPixels(0,0,1,1,6408,5121,px)}info.ms=(performance.now()-t0)/5;
 const h=(i,b)=>{let f=1,x=0;while(i){f/=b;x+=f*(i%b);i=Math.floor(i/b)}return x};
 for(let s=0;s<AA;s++){frame([h(s+1,2)-.5,h(s+1,3)-.5]);aq.material=am;am.uniforms.a.value=acc[s%2].texture;am.uniforms.b.value=one.texture;am.uniforms.k.value=1/(s+1);r.setRenderTarget(acc[(s+1)%2]);r.render(as,cam)}
 aq.material=out;out.uniforms.a.value=acc[AA%2].texture;r.setRenderTarget(null);r.render(as,cam);
}
info.tris=parts.reduce((s,p)=>s+p.g.attributes.position.count/3,0);info.gl=r.getContext().getError();document.title='done';
