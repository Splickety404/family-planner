// Three cats on the Home hillside. They keep their own place and pose, so redrawing the page never resets them.
const HEAD='M-13-37L-12-54-2-47H2L12-54 13-37C13-29 7-26 0-26S-13-29-13-37Z';
const BODY: Record<string, string>={sit:'M-15 0C-20-18-11-31 0-31S20-18 15 0Z',nap:'M-27 0C-31-19-14-25 4-24S30-13 27 0Z',walk:'M-19-13C-19-23-8-22 2-22S19-22 19-14 10-6 0-6-19-5-19-13Z'};
const TAIL: Record<string, string>={sit:'M13-4C29-2 32-18 24-23',nap:'M26-3C16 2 4 1-5-2',walk:'M-17-16C-28-18-22-32-30-35'};
const spot=(c: string,x: number,y: number,rx: number,ry: number)=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${c}"/>`,lines=(c: string,d: string)=>`<path d="${d}" stroke="${c}" stroke-width="2" stroke-linecap="round" fill="none"/>`;
const GI='#d08a52',DK='#4d4740';
type Pose = 'sit' | 'nap' | 'walk'
type Cat = { id: string; x: number; y: number; k: number; dir: number; pose: Pose; c: string; t: string; l: string; e: string; m: Partial<Record<Pose | 'head', string>> }
const CATS: Cat[]=[
{id:'shadow',x:262,y:92,k:.82,dir:1,pose:'sit',c:DK,t:DK,l:'#6b6358',e:'#f5cf86',m:{}},
{id:'ginger',x:306,y:95,k:.68,dir:1,pose:'sit',c:'#d39a68',t:'#d39a68',l:'#f8ead8',e:'#3a342d',m:{head:lines('#b0703f','M0-47v5M-5-46v4M5-46v4'),sit:lines('#b0703f','M-16-12h5M-15-18h5M11-12h5M10-18h5'),nap:lines('#b0703f','M4-23v6M11-22v6M18-19v5'),walk:lines('#b0703f','M-9-21v6M-2-21v6M5-21v6')}},
{id:'calico',x:428,y:96,k:.72,dir:1,pose:'nap',c:'#fffaf1',t:DK,l:'',e:'#3a342d',m:{head:spot(GI,-9,-47,9,10)+spot(DK,10,-48,8,9),sit:spot(GI,-12,-11,8,10)+spot(DK,12,-21,8,8),nap:spot(GI,2,-21,10,9)+spot(DK,20,-12,9,10),walk:spot(GI,-8,-19,8,7)+spot(DK,7,-12,7,7)}}];
const catArt=(c: Cat)=>{const p=c.pose,clip=(n: string,d: string,m?: string)=>m?`<clipPath id="k-${c.id}-${n}"><path d="${d}"/></clipPath><g clip-path="url(#k-${c.id}-${n})">${m}</g>`:'',leg=(x: number,n: string)=>`<path class="lg ${n}" d="M${x}-10V-1" stroke="${c.c}" stroke-width="5" stroke-linecap="round"/>`,tail=`<path d="${TAIL[p]}" fill="none" stroke="${c.t}" stroke-width="5" stroke-linecap="round"/>`;
const eyes=p==='nap'?'<path d="M-7-37q2 2 4 0M3-37q2 2 4 0" fill="none" stroke="#3a342d" stroke-width="1.500" stroke-linecap="round"/>':`<circle cx="-5" cy="-38" r="2" fill="${c.e}"/><circle cx="5" cy="-38" r="2" fill="${c.e}"/>`;
return (p==='nap'?'':tail)+(p==='walk'?leg(-13,'a')+leg(-8,'b')+leg(9,'b')+leg(14,'a'):'')+`<path d="${BODY[p]}" fill="${c.c}"/>`+clip(p,BODY[p],c.m[p])+(p==='sit'&&c.l?`<path d="M-7 0C-9-13-5-22 0-22S9-13 7 0Z" fill="${c.l}"/>`:'')+(p==='nap'?tail:'')+`<g transform="${{sit:'',nap:'translate(-19 20) scale(.76)',walk:'translate(19 9) scale(.82)'}[p]}"><path d="${HEAD}" fill="${c.c}"/>${clip('head',HEAD,c.m.head)}<path d="M-10-45L-10-50-6-47ZM10-45L10-50 6-47Z" fill="#e0a79e"/>${eyes}<path d="M-1.500-34h3L0-32.300Z" fill="#c97f76"/></g>`};
const catAt=(c: Cat)=>`translate(${c.x.toFixed(1)} ${c.y}) scale(${c.k*c.dir} ${c.k})`,catScene=()=>CATS.map(c=>`<g id="cat-${c.id}" transform="${catAt(c)}">${catArt(c)}</g>`).join('');
const pose=(c: Cat,p: Pose)=>{c.pose=p;const g=document.getElementById('cat-'+c.id);if(g){g.innerHTML=catArt(c);g.setAttribute('transform',catAt(c))}};
const still=matchMedia('(prefers-reduced-motion:reduce)'),rest=(): Pose=>Math.random()<.6?'sit':'nap';
const stroll=(c: Cat,to: number)=>{c.dir=to>c.x?1:-1;pose(c,'walk');let t0=0;const step=(t: number)=>{const d=t0?Math.min(.05,(t-t0)/1000)*26:0;t0=t;c.x=c.dir>0?Math.min(to,c.x+d):Math.max(to,c.x-d);if(c.x===to||still.matches)return pose(c,rest());document.getElementById('cat-'+c.id)?.setAttribute('transform',catAt(c));requestAnimationFrame(step)};requestAnimationFrame(step)};
let timer: ReturnType<typeof setTimeout>|undefined
const wander=()=>{const svg=document.querySelector('.land');if(svg&&!document.hidden&&!still.matches&&!CATS.some(c=>c.pose==='walk')){const c=CATS[Math.floor(Math.random()*3)],w=svg.clientWidth,h=svg.clientHeight,half=Math.min(400,w/Math.max(w/800,h/118)/2)-28;
let to=0;for(let i=0;i<20&&!to;i++){const x=400-half+Math.random()*half*2;if(Math.abs(x-c.x)>50&&CATS.every(o=>o===c||Math.abs(o.x-x)>46))to=x}
if(to&&Math.random()<.75)stroll(c,to);else pose(c,c.pose==='nap'?'sit':'nap')}
timer=setTimeout(wander,4000+Math.random()*5000)};

export { catScene }
export const startCats = () => { clearTimeout(timer); timer = setTimeout(wander, 2500); return () => clearTimeout(timer) }
