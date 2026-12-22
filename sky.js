// The background: a small fluid simulation (velocity + pressure + dye on the GPU) that carries the
// plasma off the heat shield, drawn over a sky that changes from space to a dawn ocean as you scroll.
const Sky = (() => {
const cv = document.getElementById('sky');
const fallback = () => { cv.style.backgroundImage = `url(${ASSETS.poster})`; return { ok:false, splat(){}, burst(){} }; };
const gl = cv.getContext('webgl2', { antialias:false, alpha:false, powerPreference:'high-performance' });
if (!gl || !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
  const c = cv.cloneNode(); cv.replaceWith(c); c.style.backgroundImage = `url(${ASSETS.poster})`; return { ok:false, splat(){}, burst(){} };
}
gl.getExtension('OES_texture_float_linear');
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const phone = Math.min(screen.width, screen.height) < 600;

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv=p*.5+.5; gl_Position=vec4(p,0,1); }`;
const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D uNoise; uniform float asp,t,dt; uniform vec4 cap; uniform vec2 dir; uniform float heat;   // cap = x,y,radius
float N(vec2 p){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return texture(uNoise,(i+f+.5)/256.).r; }
float F(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*N(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=.5; } return s/.97; }
`;
const FS = {
velocity: `uniform sampler2D uVel; uniform vec4 poke; uniform vec2 push;
void main(){ vec2 v=texture(uVel,uv).xy; vec2 q=vec2(uv.x*asp,uv.y); v=texture(uVel,uv-dt*v/vec2(asp,1.)).xy*exp(-dt*.35);
 vec2 r=q-cap.xy; float a=dot(r,dir)/cap.z, b=dot(r,vec2(-dir.y,dir.x))/cap.z, w=1.02+.34*(1.-exp(-max(a,0.)/1.6))+.02*max(a,0.);
 float m=smoothstep(w+.14,w-.1,abs(b))*smoothstep(-.25,.1,a)*heat;
 vec2 go=dir*1.75*(.72+.56*N(vec2(b*5.,a*1.3-t*5.)))+vec2(-dir.y,dir.x)*(b*.09*exp(-max(a,0.)*.5)+.10*(N(vec2(a*.7-t*2.6,b*1.4+9.))-.5));
 v=mix(v,go,clamp(m*dt*(9.*exp(-max(a,0.)/3.)+1.3),0.,1.));
 vec2 d=q-poke.xy; v+=push*exp(-dot(d,d)/poke.z);
 o=vec4(clamp(v,-4.,4.),0,1); }`,
curl: `uniform sampler2D uVel; uniform vec2 px;
void main(){ float l=texture(uVel,uv-vec2(px.x,0)).y,r=texture(uVel,uv+vec2(px.x,0)).y,b=texture(uVel,uv-vec2(0,px.y)).x,u=texture(uVel,uv+vec2(0,px.y)).x; o=vec4(.5*(r-l-u+b)); }`,
swirl: `uniform sampler2D uVel,uCurl; uniform vec2 px;
void main(){ float l=abs(texture(uCurl,uv-vec2(px.x,0)).x),r=abs(texture(uCurl,uv+vec2(px.x,0)).x),b=abs(texture(uCurl,uv-vec2(0,px.y)).x),u=abs(texture(uCurl,uv+vec2(0,px.y)).x),c=texture(uCurl,uv).x;
 vec2 f=vec2(u-b,l-r); f/=length(f)+1e-4; o=vec4(texture(uVel,uv).xy+f*c*dt*2.2,0,1); }`,
diverge: `uniform sampler2D uVel; uniform vec2 px;
void main(){ float l=texture(uVel,uv-vec2(px.x,0)).x,r=texture(uVel,uv+vec2(px.x,0)).x,b=texture(uVel,uv-vec2(0,px.y)).y,u=texture(uVel,uv+vec2(0,px.y)).y; o=vec4(.5*(r-l+u-b)); }`,
pressure: `uniform sampler2D uP,uDiv; uniform vec2 px;
float Q(vec2 p){ return any(lessThan(p,vec2(0)))||any(greaterThan(p,vec2(1)))?0.:texture(uP,p).x; }   // open edges: the flow leaves the screen
void main(){ o=vec4((Q(uv-vec2(px.x,0))+Q(uv+vec2(px.x,0))+Q(uv-vec2(0,px.y))+Q(uv+vec2(0,px.y))-texture(uDiv,uv).x)*.25); }`,
project: `uniform sampler2D uVel,uP; uniform vec2 px;
void main(){ o=vec4(texture(uVel,uv).xy-.5*vec2(texture(uP,uv+vec2(px.x,0)).x-texture(uP,uv-vec2(px.x,0)).x,texture(uP,uv+vec2(0,px.y)).x-texture(uP,uv-vec2(0,px.y)).x),0,1); }`,
// dye = density, -, density*lane, density*age. "Lane" is where on the rim a streak started, so streaks bend with the flow.
dye: `uniform sampler2D uVel,uDye; uniform vec4 poke;
void main(){ vec2 v=texture(uVel,uv).xy; vec4 c=texture(uDye,uv-dt*v/vec2(asp,1.)); c.a+=c.r*dt; float age=c.a/max(c.r,1e-4); c*=exp(-dt*(.35+2.6*smoothstep(.75,2.2,age)));
 vec2 q=vec2(uv.x*asp,uv.y),r=q-cap.xy; float a=dot(r,dir)/cap.z,b=dot(r,vec2(-dir.y,dir.x))/cap.z;
 float m=smoothstep(1.08,1.02,abs(b))*smoothstep(-.12,.0,a)*smoothstep(.55,.2,a);
 float e=(.16+.80*pow(abs(b),3.5)+.75*pow(N(vec2(b*6.,t*1.6)),1.6))*smoothstep(1.05,.86,abs(b)); c=mix(c,vec4(e,0,e*(b*.5+.5),0),m*smoothstep(.0,.25,heat)*min(1.,dt*30.)*heat);
 vec2 d=q-poke.xy; float s=poke.w*exp(-dot(d,d)/(poke.z*.7)); float L=fract(poke.x*1.7+poke.y*2.3)*.4+.3+d.x*2.+d.y*2.; c+=vec4(s,0,s*L,s*.12);
 o=min(c,vec4(6.)); }`,
draw: `uniform sampler2D uDye,uCap,uMask,uChute; uniform float dep,chute,sea,fade,hz; uniform vec2 sun;
vec3 ramp(float x){ vec3 c=mix(vec3(1.,.72,.46),vec3(1.,.40,.17),smoothstep(0.,.14,x)); c=mix(c,vec3(1.,.15,.17),smoothstep(.10,.34,x)); c=mix(c,vec3(.92,.09,.42),smoothstep(.28,.58,x)); c=mix(c,vec3(.38,.07,.88),smoothstep(.55,.95,x)); return mix(c,vec3(.10,.05,.55),smoothstep(.9,1.5,x)); }
vec3 dawn(float y){ return vec3(.010,.009,.045)+vec3(.060,.020,.17)*exp(-y/.45)+vec3(.34,.045,.15)*exp(-y/.17)+vec3(.75,.22,.05)*exp(-y/.05); }
vec4 pic(sampler2D s,vec2 p){ if(any(greaterThan(abs(p),vec2(1.)))) return vec4(0); return texture(s,p*.5+.5); }
void main(){ vec2 q=vec2(uv.x*asp,uv.y); float A=smoothstep(1.75,2.9,dep),S=smoothstep(1.9,2.9,dep);
 float cx=q.x-asp*.62; float h=hz-mix(.105,0.,smoothstep(0.,2.7,dep))*cx*cx/max(asp,1.); vec3 c;
 if(q.y>h){ float y=q.y-h; vec3 sp=vec3(.0006,.0006,.0022)+vec3(.07,.42,1.25)*exp(-y/.014)*.95+vec3(.010,.085,.42)*exp(-y/.075)*.8;
  vec3 dn=dawn(y); float k=F(vec2(q.x*2.2+t*.012,y*13.)+3.); dn+=(vec3(1.,.28,.26)*exp(-y/.22)*.38+vec3(.022,.012,.06))*smoothstep(.52,.82,k)*smoothstep(0.,.05,y);
  dn*=.42+.85*exp(-pow((q.x-sun.x)/.62,2.)); c=mix(sp,dn,A);
  vec2 g=q*46.,i=floor(g); float r=N(i*7.13+.5),r2=N(i*3.71+90.5); vec2 f=fract(g)-.5-(vec2(r2,fract(r*37.))-.5)*.7; float tw=.75+.25*sin(t*1.7+r*90.);
  c+=vec3(.9,.94,1.)*smoothstep(.87,1.,r)*exp(-dot(f,f)*(170.-90.*step(.95,r)))*1.6*tw*(1.-exp(-y/.12))*(1.-.75*A); }
 else { float y=h-q.y,z=1./(y+.018); vec2 g=vec2((q.x-asp*.5)*z*.42,z*.55+t*.05);
  float k=smoothstep(.40,.66,F(g*1.1+2.)); vec3 e=mix(vec3(.003,.032,.15),vec3(.26,.42,.72),k*(.55+.45*F(g*4.))); e=mix(e,vec3(.05,.40,1.15),exp(-y/.022)*.85); e*=.55+.5*smoothstep(0.,asp,q.x);
  float w=F(vec2(g.x*7.,g.y*8.+t*.55)),w2=N(vec2(g.x*26.,g.y*22.-t*1.1)); vec3 o2=mix(vec3(.006,.010,.045),dawn(y*.55+.012)*.62,.20+.55*w*exp(-y*2.6)); o2*=(.55+.75*w)*(.45+.8*exp(-pow((q.x-sun.x)/.7,2.)));
  o2+=vec3(1.3,.55,.24)*pow(w*.62+w2*.5,7.)*mix(2.,5.,smoothstep(.6,1.2,asp))*exp(-pow((q.x-sun.x)/(.10+y*.9),2.))*exp(-y*1.4);
  c=mix(e,o2,S); }
 c+=vec3(1.4,.62,.24)*A*exp(-dot(q-vec2(sun.x,h),q-vec2(sun.x,h))*38.)*.8*step(h-.002,q.y);
 float veil=exp(-pow((dep-2.45)/.25,2.)); c+=vec3(.30,.13,.36)*veil*smoothstep(.42,.8,F(vec2(q.x*1.5,q.y*3.5-dep*5.)))*.35;
 // plasma
 c*=exp(-1.6*texture(uDye,uv).r);
 vec4 d=texture(uDye,uv); float n=max(d.r,1e-4),L=d.b/n,age=d.a/n;
 float s1=N(vec2(L*13.,age*1.6-t*.25)),s2=N(vec2(L*41.+30.,age*2.4)),s3=N(vec2(L*104.+70.,age*3.));
 float st=.05+4.6*pow(s1*.46+s2*.34+s3*.20,3.1); vec3 pl=ramp(age*1.25+.03)*d.r*st*1.05*(1.-.25*fade); pl+=vec3(1.,.55,.35)*pow(max(d.r*st-.75,0.),2.)*.45*exp(-age*2.);
 // capsule, parachutes
 vec2 r=q-cap.xy,sd=vec2(dir.y,-dir.x); vec2 l=vec2(dot(r,sd),dot(r,dir))/cap.z; vec4 cp=pic(uCap,l/1.7); float hot=smoothstep(.55,.92,pic(uMask,l/1.7).r);
 float wv=(N(vec2(q.x*26.,t*1.2))-.5)*.10+sin(q.x*30.+t*1.6)*.025, wl=l.y-(.06+wv); float cut=mix(1.,smoothstep(-.03,.03,wl),sea); cp.a*=cut; hot*=cut;
 c+=pl*.55;
 vec2 cl=(l-vec2(.015*sin(t*.9),4.13))/vec2(3.2*(.25+.75*chute),3.2)-vec2(0.); vec2 c2=vec2(cl.x,(cl.y+.93)/(.35+.65*chute)-.93); vec4 ch=pic(uChute,c2); c=mix(c,ch.rgb*ch.rgb*vec3(1.05,.92,.98),ch.a*smoothstep(0.,.25,chute));
 vec3 hull=cp.rgb*cp.rgb*mix(vec3(1.25,1.0,1.05),vec3(.75,.42,.40),heat); hull+=heat*vec3(1.,.35,.16)*cp.rgb*.35*smoothstep(1.3,0.,l.y); c=mix(c,hull,cp.a);
 c+=pl*(.75-.60*cp.a);
 c+=hot*heat*vec3(8.,7.3,6.9);
 vec2 fl=vec2(l.x,l.y/.52+.05); float R2=length(fl),fr=smoothstep(.55,-.3,l.y); c+=heat*(vec3(.95,.78,1.)*exp(-max(R2-.95,0.)*9.)*.52*fr+vec3(.34,.30,1.)*exp(-max(R2-.9,0.)*2.4)*.20*(.35+.65*fr))*(1.-cp.a*.8);
 float fo=exp(-pow(wl/.055,2.))*smoothstep(1.32,1.02,abs(l.x))*(.5+N(vec2(q.x*70.,t*2.))); c+=sea*fo*vec3(.75,.58,.66)*.8;
 // sparks
 for(int i=0;i<13;i++){ float f=float(i),sp=.75+.5*fract(f*.71),x=fract(t*sp*.62+f*.379); float la=x*(asp*1.3)/cap.z,lb=(fract(f*.618+floor(t*sp*.62+f*.379)*.37)*2.-1.)*1.15*(1.+.04*la); float dl=dot(r,dir)/cap.z-la,db=dot(r,vec2(-dir.y,dir.x))/cap.z-lb; c+=heat*heat*vec3(1.,.86,.72)*3.2*exp(-pow(db/.013,2.))*smoothstep(.24,0.,abs(dl))*smoothstep(0.,.12,x)*smoothstep(1.,.5,x); }
 c*=1.-.16*fade; c=1.-exp(-c*1.6); c=pow(c,vec3(1./2.2)); float gr=dot(c,vec3(.333)); c=max(gr+(c-gr)*1.16,0.); c=clamp((c-.035)/.95,0.,1.); c=mix(c,c*c*(3.-2.*c),.45);
 o=vec4(c+(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5)/170.,1); }`
};
const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
const vs = shader(gl.VERTEX_SHADER, VS), P = {}, errors = [];
for (const k in FS) {
  const p = gl.createProgram(), f = shader(gl.FRAGMENT_SHADER, HEAD + FS[k]);
  gl.attachShader(p, vs); gl.attachShader(p, f); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) errors.push(k + ': ' + gl.getShaderInfoLog(f) + gl.getProgramInfoLog(p));
  P[k] = { p, u:{} }; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
  for (let i=0;i<n;i++) { const a = gl.getActiveUniform(p, i); P[k].u[a.name] = gl.getUniformLocation(p, a.name); }
}
if (errors.length) { console.error(errors.join('\n')); const c = cv.cloneNode(); cv.replaceWith(c); c.style.backgroundImage = `url(${ASSETS.poster})`; return { ok:false, errors, splat(){}, burst(){} }; }

const tex = (w,h,int,fmt,type,data,filter=gl.LINEAR,wrap=gl.CLAMP_TO_EDGE) => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texImage2D(gl.TEXTURE_2D, 0, int, w, h, 0, fmt, type, data); return x; };
const target = (w,h) => { const t = tex(w,h,gl.RGBA16F,gl.RGBA,gl.HALF_FLOAT,null), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT); return { t, f, w, h }; };
const pair = (w,h) => ({ a:target(w,h), b:target(w,h), swap(){ [this.a,this.b] = [this.b,this.a]; } });
const free = o => o && [o.a||o, o.b].forEach(x => x && (gl.deleteTexture(x.t), gl.deleteFramebuffer(x.f)));
let seed = 7; const rnd = () => (seed = seed*16807 % 2147483647) / 2147483647;
const noise = tex(256,256,gl.R8,gl.RED,gl.UNSIGNED_BYTE,Uint8Array.from({length:65536},()=>rnd()*256),gl.LINEAR,gl.REPEAT);
const picture = src => { const x = tex(1,1,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4)); const im = new Image(); im.onload = () => { gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR); dirty = true; }; im.src = src; return x; };
let dirty = true, quality = phone ? 1 : 1.25, W, H, asp, vel, prs, dye, curl, div;
const pics = { uCap:picture(ASSETS.capsule), uMask:picture(ASSETS.mask), uChute:picture(ASSETS.chutes) };

function size(){
  const w = cv.clientWidth, h = cv.clientHeight, s = Math.min(devicePixelRatio||1, quality); if (!w || !h) return;
  const nw = Math.round(w*s), nh = Math.round(h*s); if (nw===W && nh===H) return; const was = asp; W = cv.width = nw; H = cv.height = nh; asp = w/h; dirty = true;
  if (was && Math.abs(was-asp) < .02) return;
  [vel,prs,dye,curl,div].forEach(free); const g = phone ? 128 : 160, k = phone ? 384 : 512, f = n => Math.max(48, Math.round(n*asp));
  vel = pair(f(g),g); prs = pair(f(g),g); dye = pair(f(k),k); curl = target(f(g),g); div = target(f(g),g); primed = false;
}
const S = { x:.5, y:.5, r:.2, ang:19, heat:1, dep:0, chute:0, sea:0, fade:0, hz:.125 };           // what the page asks for
let time = 0, primed = false, pokes = [];
function run(k, out, set, pics2){
  const { p, u } = P[k]; gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.f : null); gl.viewport(0,0,out?out.w:W,out?out.h:H);
  let i = 0; const T = { uNoise:noise, ...pics2 }; for (const n in T) if (u[n]) { gl.activeTexture(gl.TEXTURE0+i); gl.bindTexture(gl.TEXTURE_2D, T[n]); gl.uniform1i(u[n], i++); }
  const a = S.ang*Math.PI/180, V = { asp, t:time%600, cap:[S.x*asp,S.y,S.r,0], dir:[Math.cos(a),Math.sin(a)], heat:S.heat, px:[1/vel.a.w,1/vel.a.h], ...set };
  for (const n in V) if (u[n]) { const v = V[n]; Array.isArray(v) ? gl[`uniform${v.length}fv`](u[n], v) : gl.uniform1f(u[n], v); }
  gl.drawArrays(gl.TRIANGLES,0,3);
}
function step(dt){
  time += dt; const k = pokes.shift() || { x:0,y:0,vx:0,vy:0,r:.004,d:0 }, poke = [k.x*asp,k.y,k.r,k.d];
  run('velocity',vel.b,{dt,poke,push:[k.vx,k.vy]},{uVel:vel.a.t}); vel.swap();
  run('curl',curl,{},{uVel:vel.a.t}); run('swirl',vel.b,{dt},{uVel:vel.a.t,uCurl:curl.t}); vel.swap();
  run('diverge',div,{},{uVel:vel.a.t}); for (let i=0;i<14;i++) { run('pressure',prs.b,{},{uP:prs.a.t,uDiv:div.t}); prs.swap(); }
  run('project',vel.b,{},{uVel:vel.a.t,uP:prs.a.t}); vel.swap();
  run('dye',dye.b,{dt,poke},{uVel:vel.a.t,uDye:dye.a.t}); dye.swap();
}
const paint = () => run('draw',null,{dep:S.dep,chute:S.chute,sea:S.sea,fade:S.fade,hz:S.hz,sun:[asp*(asp<.8?.6:.6),0]},{uDye:dye.a.t,...pics});
const prime = () => { for (let i=0;i<70;i++) step(1/40); primed = true; dirty = true; };
let last = 0, slow = 0, seen = 0, before;
function frame(now){
  requestAnimationFrame(frame); size(); if (!vel) return; before?.(Math.min((now-last)/1000||0,.1)); if (!primed) prime();
  const ms = now-last; last = now;
  if (calm) { if (dirty || S.moved) { for (let i=0;i<8;i++) step(1/40); paint(); dirty = S.moved = false; } return; }
  if (ms < 200) { slow += ms; if (++seen === 45) { if (slow/45 > 23 && quality > .55) quality *= .8; slow = seen = 0; } }
  step(Math.min(ms/1000, 1/30) || 1/60); while (pokes.length > 2) step(1/240); paint();
}
const splat = (x,y,vx,vy,d=.5,r=.0035) => { if (!calm && pokes.length < 12) pokes.push({x,y,vx,vy,d,r}); };
const burst = (x,y,n=6) => { for (let i=0;i<n;i++) { const a = i/n*6.283; splat(x+Math.cos(a)*.012,y+Math.sin(a)*.012,Math.cos(a)*.32,Math.sin(a)*.32,.16,.005); } };
let px, py, mx = 0, my = 0;      // pointer, and its smoothed push (capped low so the plasma drifts rather than whips)
addEventListener('pointermove', e => { const x = e.clientX/innerWidth, y = 1-e.clientY/innerHeight; if (px != null) { const dx=(x-px)*asp, dy=y-py, m=Math.hypot(dx,dy); const g = Math.min(8,.42/m||0); mx += (dx*g-mx)*.35; my += (dy*g-my)*.35; if (m > .002) splat(x,y,mx,my,Math.min(.10,m*2.5)*(.2+.8*S.heat),.0065); } px=x; py=y; }, { passive:true });
addEventListener('pointerdown', e => { px=e.clientX/innerWidth; py=1-e.clientY/innerHeight; burst(px,py); }, { passive:true });
addEventListener('pointerup', () => { if (matchMedia('(hover:none)').matches) px = null; }, { passive:true });
return { ok:true, S, splat, burst, start(f){ before = f; requestAnimationFrame(frame); }, get aspect(){ return cv.clientWidth/cv.clientHeight; },
  test(n=60){ size(); before?.(.1); if(!primed) prime(); for (let i=0;i<n;i++) { before?.(1/30); step(1/30); } paint(); return gl.getError(); } };
})();
