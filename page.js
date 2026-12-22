{
const $ = id => document.getElementById(id), clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x)), ease = x => x*x*(3-2*x);
document.querySelectorAll('[data-img]').forEach(i => i.src = ASSETS[i.dataset.img]);

// ---- the journey: five stops, blended by scroll
const secs = [...document.querySelectorAll('main section')];
//            x    y    size ang heat chute sea fade alt(km)
const wide = [[.34,.545,1,   19, 1,   0,   0,  0, 122],[.56,.885,.25,14,1,0,0,.4,95],[.45,.835,.30,17,.95,0,0,.6,60],[.755,.20,.40,90,0,1,0,.2,3],[.745,.235,.60,90,0,0,1,0,0]];
const tall = [[.27,.665,1.05,28,1,   0,   0,  0, 122],[.15,.842,.30,12,1,0,0,.4,95],[.15,.842,.30,12,.95,0,0,.5,60],[.52,.545,.42,90,0,1,0,0,3],[.66,.625,.95,90,0,0,1,0,0]];
const line = [[.125,.14,.16,.30,.33],[.125,.14,.16,.47,.70]];      // horizon height at each stop: wide, tall
let d = 0, first = true;
function where(){
  const max = document.documentElement.scrollHeight-innerHeight, y = scrollY, tops = secs.map(s => Math.min(s.offsetTop, max));
  let i = 0; while (i < tops.length-2 && y >= tops[i+1]) i++; const u = i + clamp((y-tops[i])/Math.max(1,tops[i+1]-tops[i]));
  return u < 1 ? u : u < 2 ? 2*u-1 : u+1;      // the games section covers two stops: the last of the plasma, then the parachutes
}
function stop(dt){
  const goal = where(); d = first ? goal : d+(goal-d)*(1-Math.exp(-dt*7)); if (Math.abs(goal-d) > .0005) Sky.S && (Sky.S.moved = true); first = false;
  for (const k of [1,2]) { tall[k][1] = 1-124/innerHeight; tall[k][2] = .30*Math.min(1,700/innerHeight); }      // sits between the menu and the heading
  const K = (Sky.aspect||1.6) < .95 ? tall : wide, i = Math.min(3,Math.floor(d)), f = ease(clamp((d-i-.1)/.85)), a = K[i], b = K[i+1], m = a.map((v,j) => v+(b[j]-v)*f), S = Sky.S;
  $('alt').textContent = m[8] >= 10 ? Math.round(m[8])+' km' : m[8] > .04 ? m[8].toFixed(1)+' km' : 'Landed';
  if (!S) return;
  S.x=m[0]; S.y=m[1]; S.r=.225*m[2]*Math.min(K===tall?.74:1,(Sky.aspect||1)*1.25); S.ang=m[3]; S.fade=m[7]; S.dep=d; const Z = line[K===tall?1:0]; S.hz = Z[i]+(Z[i+1]-Z[i])*f;
  S.heat = i===2 ? .95*(1-ease(clamp((d-2.1)/.45))) : i>2 ? 0 : m[4]; if (i===2) S.ang = K[2][3]+(90-K[2][3])*ease(clamp((d-2.2)/.5));
  S.chute = i<2 ? 0 : i===2 ? ease(clamp((d-2.55)/.35)) : 1-ease(clamp((d-3.45)/.3)); S.sea = i===3 ? ease(clamp((d-3.45)/.3)) : i>3 ? 1 : 0;
  if (d > 3.3) S.y += Math.sin(performance.now()/1100)*.006*S.sea;
}
if (Sky.ok) Sky.start(stop); else { const go = () => { first = true; stop(0); }; addEventListener('scroll',go,{passive:true}); go(); }

// ---- contact
$('copy').addEventListener('click', async e => { const b = e.currentTarget, r = b.getBoundingClientRect(); Sky.burst((r.left+r.width/2)/innerWidth, 1-(r.top+r.height/2)/innerHeight); let ok = true; try { await navigator.clipboard.writeText('perigrade'); } catch { ok = false; } b.textContent = ok ? 'Copied: perigrade' : 'It’s perigrade'; setTimeout(() => b.textContent = 'Copy my Discord', 2600); });
window.__site = { get d(){ return d; } };
}
