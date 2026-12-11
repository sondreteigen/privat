'use strict';
const $=id=>document.getElementById(id),all=(sel,el=document)=>[...el.querySelectorAll(sel)];
const icons={
bookmark:'<path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z"/>',
download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
down:'<path d="m6 9 6 6 6-6"/>',
sliders:'<path d="M3 6h4m4 0h10M3 12h11m4 0h3M3 18h3m4 0h11"/><circle cx="9" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
reset:'<path d="M3 4v6h6M3.5 10a8.6 8.6 0 1 1 1.8 8"/>',
rotate:'<path d="M5.7 5.6A9 9 0 1 1 3 12M5.7 1.8v4.5h4.5"/><path d="m8.8 10.5 3.2-2 3.2 2v3.8L12 16l-3.2-1.7z"/>',
call:'<path d="M3 17h7l10-11"/>',put:'<path d="m3 6 10 11h8"/>',
settings:'<path d="m10 3 .6-1h2.8l.6 2 2.1.9 1.9-1 2.1 2.1-1 1.9.9 2.1 2 .6v2.8l-2 .6-.9 2.1 1 1.9-2.1 2.1-1.9-1-2.1.9-.6 2h-2.8l-.6-2-2.1-.9-1.9 1L3.9 18l1-1.9L4 14l-2-.6v-2.8l2-.6.9-2.1-1-1.9L6 3.9l1.9 1L10 4z"/><circle cx="12" cy="12" r="3.3"/>',
play:'<path d="M6 4.5a1.1 1.1 0 0 1 1.7-.91l12 7.5a1.07 1.07 0 0 1 0 1.82l-12 7.5A1.1 1.1 0 0 1 6 19.5z"/>',
pause:'<rect x="5" y="4" width="4.5" height="16" rx=".8"/><rect x="14.5" y="4" width="4.5" height="16" rx=".8"/>',
box:'<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/>',
line:'<path d="M3 3v17h18M6 15l5-5 4 3 6-8"/>',
expand:'<path d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>',
collapse:'<path d="M9 4v5H4m16 0h-5V4M9 20v-5H4m11 5v-5h5"/>',
book:'<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>',
close:'<path d="m6 6 12 12M6 18 18 6"/>',
info:'<circle cx="12" cy="12" r="9.25"/><path d="M12 11v5m0-9v.4"/>',
picture:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8" r="1.7"/><path d="m5 20 10-11 6 6"/>',
file:'<path d="M4 3h11l5 5v13H4zm11 0v5h5M8 12h8m-8 4h6"/>',
activity:'<path d="M2 12h4l4-9 4 18 4-9h4"/>',
trash:'<path d="M3 6h18M5 6l1 15h12l1-15M9 6V3h6v3m-5 4v7m4-7v7"/>'
};
function icon(id){return '<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[id]+'</svg>'}
function putIcon(id){return '<i data-icon="'+id+'">'+icon(id)+'</i>'}
all('i[data-icon]').forEach(i=>i.innerHTML=icon(i.dataset.icon));
const defaults={type:'call',S:100,K:105,days:180,vol:.30,r:.045,q:.01,n:100000,seed:630};
let p={...defaults},res,locked=false,pos=1,playing=false,animation=0,speed=1,start=0;
const format=(x,d=2)=>x.toLocaleString('nb-NO',{minimumFractionDigits:d,maximumFractionDigits:d});
const int=x=>format(x,0),percent=(v,d=1)=>format(v*100,d)+' %',clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
function priceText(x,d=2){
 if(x!==0&&Math.abs(x)<.0001)return '< 0,0001';
 return format(x,Math.abs(x)>0&&Math.abs(x)<.1?4:d)
}
const fields=[
 ['S','Spotpris','S₀','kr',1,250,.5,2,.01,1000000],
 ['K','Innløsningskurs','K','kr',1,250,.5,2,.01,1000000],
 ['days','Tid til forfall','T','dager',1,730,1,0,1,1825],
 ['vol','Volatilitet','σ','%',0,100,.5,1,0,150],
 ['r','Risikofri rente','r','%',-2,12,.05,2,-10,40],
 ['q','Utbytteavkastning','q','%',0,10,.05,2,0,40]
];
const factor=k=>['vol','r','q'].includes(k)?100:1;
const help={
 price:'Nåverdien av gjennomsnittlig utbetaling for én europeisk opsjon per enhet underliggende. Prisen vises i kroner.',
 bs:'Analytisk pris for samme europeiske opsjon og samme forutsetninger. Bruk den til å kontrollere Monte Carlo-estimatet.',
 confidence:'Omtrentlig 95 % konfidensintervall for modellprisen. Det måler usikkerhet fra trekningene og dekker ikke usikkerhet i markedsforutsetningene.',
 itm:'Andel med positiv utbetaling ved forfall. For call må sluttkursen være over strike, for put under. Dette er risikonøytral sannsynlighet, før fradrag for premien.',
 hist:'Y-aksen viser andelen av alle simuleringer i hvert kursintervall. Ytterste søyler inkluderer halene. Ved stor spredning brukes en logaritmisk kursakse merket «Log».',
 curve:'Den blå linjen viser prisestimatet når stadig flere trekninger tas med. Feltet rundt er et omtrentlig 95 % konfidensintervall. Den stiplede linjen viser analytisk pris.',
 greeks:'Hver kurve viser en følsomhet når spotprisen varierer fra 60 % til 140 % av dagens verdi. Punktet markerer nåværende spotpris. Øvrige parametere holdes faste.',
 delta:'Endringen i opsjonspris ved én krone høyere spotpris, tilnærmet lokalt.',
 gamma:'Endringen i delta per krone økning i spotprisen.',
 vega:'Anslått endring i kroner når årlig volatilitet øker med ett prosentpoeng.',
 theta:'Anslått endring i kroner når det går én kalenderdag, med alt annet likt.',
 rho:'Anslått endring i kroner når den risikofrie renten øker med ett prosentpoeng.'
};
let msgTimer,hintTarget;
function notify(msg){clearTimeout(msgTimer);$('toast').textContent=msg;$('toast').hidden=false;msgTimer=setTimeout(()=>$('toast').hidden=true,3100)}
function showHint(el){
 hintTarget=el;const box=$('hint'),r=el.getBoundingClientRect();box.hidden=false;box.textContent=help[el.dataset.help];
 box.style.left=clamp(r.left+r.width/2-box.offsetWidth/2,9,innerWidth-box.offsetWidth-9)+'px';
 box.style.top=(r.top-box.offsetHeight>14?r.top-box.offsetHeight-8:r.bottom+9)+'px';
}
function hideHint(){hintTarget=null;$('hint').hidden=true}
function initHelp(){
 for(const el of all('button[data-help]:not(.help)')){
  el.className='help';el.innerHTML=icon('info');
  el.setAttribute('aria-label',help[el.dataset.help]);
  el.onpointerenter=e=>{if(e.pointerType==='mouse')showHint(el)};
  el.onpointerleave=e=>{if(e.pointerType==='mouse')hideHint()};
  el.onfocus=()=>showHint(el);el.onblur=hideHint;el.onclick=()=>showHint(el);
 }
}
function fill(range){range.style.setProperty('--p',100*(+range.value-Number(range.min))/(range.max-range.min)+'%')}
function syncField(field,resetBounds=false){
 const [k,,,unit,min,max,step,d]=field,v=+(p[k]*factor(k)).toFixed(6);
 const range=$('range-'+k),input=$(k);
 input.value=format(v,k==='vol'&&Number.isInteger(v)?0:(k==='vol'&&Math.abs(v*10-Math.round(v*10))>.0001?2:d));
 input.parentNode.classList.toggle('wide',input.value.length>9);
 if(resetBounds||v<+range.min||v>+range.max){
  range.min=Math.min(min,v);range.max=v>max?Math.min(field[9],Math.ceil(v*1.4)):max;
  if(k==='S'||k==='K'){range.min=v<1?.01:1;range.step=v>300?1:step}
 }
 if(resetBounds)range.step=Math.abs((v-range.min)/step-Math.round((v-range.min)/step))>1e-6?.01:step;
 range.value=v;range.setAttribute('aria-valuetext',input.value+' '+unit);fill(range);
}
fields.forEach(field=>{
 const [k,name,symbol,unit,min,max,step,d,lower,upper]=field;
 const node=document.createElement('div');node.className='field';
 node.innerHTML='<div class="flex"><label for="'+k+'">'+name+'<small aria-hidden="true">'+symbol+'</small></label><div class="number"><input id="'+k+'" inputmode="'+(k==='days'?'numeric':'decimal')+'" autocomplete="off" spellcheck="false" maxlength="16" aria-label="'+name+' i '+unit+'"><span>'+unit+'</span></div></div><input id="range-'+k+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'" aria-label="Juster '+name.toLowerCase()+'">';
 $('inputs').appendChild(node);
 const input=$(k),range=$('range-'+k);
 range.oninput=()=>{p[k]=(+range.value)/factor(k);syncField(field);schedule()};
 input.onfocus=()=>input.select();
 input.parentNode.onclick=e=>{if(e.target!==input)input.focus()};
 input.onkeydown=e=>{if(e.key==='Enter')input.blur();if(e.key==='Escape'){syncField(field);input.blur()}};
 input.onblur=()=>{
  const s=input.value.replace(/\s/g,'').replace(',','.');
  let v=Number(s);
  if(!s||!Number.isFinite(v)||v<lower||v>upper||(k==='days'&&!Number.isInteger(v))){
    notify(name+' må være '+(k==='days'?'et heltall ':'')+'mellom '+format(lower,lower%1?2:0)+' og '+int(upper)+' '+unit+'.');
  }else{v=Number(v.toFixed(k==='days'?0:2));if(p[k]!==v/factor(k)){p[k]=v/factor(k);schedule()}}
  syncField(field,true);
 };
});
function sync(){
 fields.forEach(v=>syncField(v,true));
 $('n').value=p.n;
 all('[data-type]').forEach(el=>el.setAttribute('aria-pressed',p.type===el.dataset.type));
 $('seedBtn').classList.toggle('locked',locked);
 $('seedBtn').title='Tilfeldighetsfrø '+p.seed+(locked?' · låst':'');
}
function result(id,s,n,limit){
 const node=$(id);node.className='num'+(n>limit+4?' tiny':n>limit?' smaller':'');node.innerHTML=s;
}
let pending=0;
function calculate(){
 cancelAnimationFrame(pending);pending=0;stop();seek(1);hideHint();
 const t=p.days/365,std=p.vol*Math.sqrt(t),center=p.S*Math.exp((p.r-p.q-p.vol**2/2)*t);
 const params={...p};
 res=Quant.simulate(params,std?{histMin:center*Math.exp(-3.35*std),histMax:center*Math.exp(3.35*std),bins:74,logBins:std>.4}:{});
 const unit='<span class="unit">kr</span>';
 const mid=priceText(res.price),analytic=priceText(res.bs.price);
 result('price',mid+unit,mid.length,7);result('bs',analytic+unit,analytic.length,8);
 const bounds=res.reliable?priceText(res.lo)+' – '+priceText(res.hi):'—';
 result('interval',bounds+(res.reliable?unit:''),bounds.length,14);
 result('itm','<span class="ring" aria-hidden="true" style="--amount:'+(res.itm*100)+'%"></span>'+percent(res.itm),6,10);
 $('warning').hidden=res.reliable;
 $('warning').textContent='For få representative utbetalinger. Estimatet er usikkert, og intervallet er skjult. Øk antall simuleringer eller bruk Black–Scholes-prisen.';
 $('runInfo').textContent=int(p.n)+' simuleringer';
 Space.set(params,res);Analysis.set(params,res);initHelp();
 Surface.set(params,chosen=>{
   p.S=chosen.S;p.vol=chosen.vol;
   sync();calculate();Space.reset();
   window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
   notify('Nytt punkt simulert med samme trekninger');
 });
 $('seedBtn').title='Tilfeldighetsfrø '+p.seed+(locked?' · låst':'');
}
function schedule(){if(!pending)pending=requestAnimationFrame(calculate)}
function flush(){if(pending)calculate()}
all('[data-type]').forEach(el=>el.onclick=()=>{p.type=el.dataset.type;sync();calculate()});
$('n').onchange=()=>{p.n=+$('n').value;calculate()};
$('reset').onclick=()=>{p={...defaults};locked=false;sync();calculate();Space.reset();mode('3d');speed=1;$('speed').textContent='1×';notify('Standardverdiene er gjenopprettet')};
function drawPlay(){
 $('play').innerHTML=putIcon(playing?'pause':'play');
 const label=playing?'Pause':'Spill av kursbaner';$('play').setAttribute('aria-label',label);$('play').title=label;
}
function seek(t){
 pos=clamp(t,0,1);$('time').value=Math.round(pos*1000);fill($('time'));
 $('day').innerHTML='Dag '+Math.round(pos*p.days)+' <span>/ '+p.days+'</span>';
 $('time').setAttribute('aria-valuetext',$('day').textContent);
 Space.seek(pos);
}
function stop(){playing=false;cancelAnimationFrame(animation);drawPlay()}
function frame(now){
 if(!playing)return;
 seek(pos+Math.max(0,Math.min(140,now-start))*speed/7500);start=now;
 if(pos>=1)stop();else animation=requestAnimationFrame(frame);
}
function startPlaying(){if(pos>=1)seek(0);playing=true;start=performance.now();drawPlay();animation=requestAnimationFrame(frame)}
$('time').oninput=()=>{stop();seek(+$('time').value/1000)};
$('play').onclick=()=>playing?stop():startPlaying();
$('speed').onclick=()=>{speed=speed===4?.5:speed*2;$('speed').textContent=String(speed).replace('.',',')+'×'};
$('run').onclick=()=>{
 if(!locked)p.seed=crypto.getRandomValues(new Uint32Array(1))[0];
 calculate();
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)startPlaying();
 if(innerWidth<841)$('workbench').scrollIntoView({block:'start',behavior:'instant'});
 if(locked)notify('Samme trekninger med låst frø '+p.seed);
};
function mode(v){all('[data-mode]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.mode===v));Space.mode(v);$('camera').disabled=v==='2d'}
all('[data-mode]').forEach(el=>el.onclick=()=>mode(el.dataset.mode));
$('camera').onclick=Space.reset;
function expand(){
 const isOpen=document.body.classList.toggle('expanded');
 $('expand').innerHTML=putIcon(isOpen?'collapse':'expand');
 $('expand').title=isOpen?'Avslutt fullskjerm':'Fullskjerm';
 $('expand').setAttribute('aria-label',$('expand').title);
 all('header,aside,.metrics,#analysis,footer').forEach(n=>n.inert=isOpen);
 $('expand').focus({preventScroll:true});
}
$('expand').onclick=expand;
function toggleExport(force){const next=force??$('exportMenu').hidden;$('exportMenu').hidden=!next;$('export').setAttribute('aria-expanded',next)}
$('export').onclick=()=>toggleExport();
document.addEventListener('pointerdown',e=>{if(!e.target.closest('[data-help]'))hideHint();if(!e.target.closest('.relative'))toggleExport(false)});
window.addEventListener('scroll',hideHint,{passive:true});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){toggleExport(false);hideHint();if(document.body.classList.contains('expanded'))expand()}
 if(e.key===' '&&document.activeElement===$('space')){e.preventDefault();$('play').click()}
});
function showModal(title,html){
 hideHint();toggleExport(false);stop();
 $('modalTitle').textContent=title;$('body').innerHTML=html;$('dialog').setAttribute('aria-labelledby','modalTitle');
 $('dialog').showModal();$('body').scrollTop=0;
}
$('close').onclick=()=>$('dialog').close();
$('dialog').onclick=e=>{if(e.target===$('dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close()}};
$('seedBtn').onclick=()=>{
 showModal('Tilfeldighetsfrø','<form id="seedForm"><p>Et frø bestemmer de tilfeldige trekningene. Når du endrer parametere, beholder simulatoren frøet slik at du kan sammenligne resultatene.</p><label for="seed">Frø</label><input class="text" id="seed" type="number" required min="0" max="4294967295" value="'+p.seed+'"><label class="check"><input id="lock" type="checkbox" '+(locked?'checked':'')+'> Behold frøet ved ny simulering</label><button class="primary">Bruk frø</button></form>');
 $('seedForm').onsubmit=e=>{e.preventDefault();p.seed=+$('seed').value;locked=$('lock').checked;sync();calculate();$('dialog').close()};
};
const storeKey='parallax-v1';
let saved=[];
try{const list=JSON.parse(localStorage.getItem(storeKey)||'[]');if(Array.isArray(list))saved=list.filter(item=>item&&item.p&&typeof item.name==='string'&&typeof item.price==='number'&&fields.every(([k])=>Number.isFinite(item.p[k])))}catch{}
function badge(){$('badge').textContent=saved.length||''}
function persist(){
 try{localStorage.setItem(storeKey,JSON.stringify(saved));badge();return true}
 catch{notify('Nettleseren tillater ikke lagring her. Du kan eksportere resultatene i stedet.');return false}
}
const cap=t=>t==='call'?'Call':'Put';
function esc(s){const el=document.createElement('span');el.textContent=s;return el.innerHTML}
$('save').onclick=()=>{
 flush();
 showModal('Lagre scenario','<form id="saveForm"><label for="name">Scenarionavn</label><input class="text" id="name" maxlength="55" required autocomplete="off"><div class="preview"><b>'+cap(p.type)+' · '+int(p.days)+' dager</b><strong>'+priceText(res.price)+' kr</strong></div><p>Parametere, pris og tilfeldighetsfrø lagres i denne nettleseren.</p><button class="primary">'+putIcon('bookmark')+'Lagre scenario</button></form>');
 $('name').value=cap(p.type)+' · K '+format(p.K)+' · '+percent(p.vol);
 $('name').focus();$('name').select();
 $('saveForm').onsubmit=e=>{
  e.preventDefault();const name=$('name').value.trim();if(!name){$('name').focus();return}
  saved.unshift({name,p:{...p},price:res.price,locked,itm:res.itm});
  if(!persist()){saved.shift();return}
  $('dialog').close();notify('Scenarioet er lagret');
 };
};
function scenarios(){
 flush();
 function row(a,index){
   const v=a.p,diff=a.price-res.price;
   return '<article><div class="flex"><h3>'+esc(a.name)+'</h3><strong>'+priceText(a.price)+' kr</strong></div>'+
    '<p>'+cap(v.type)+' · Spot '+format(v.S)+' · Strike '+format(v.K)+' · '+int(v.days)+' dager · σ '+percent(v.vol,2)+'</p>'+
    '<p>Rente '+percent(v.r,2)+' · Utbytte '+percent(v.q,2)+' · '+int(v.n)+' simuleringer</p>'+
    '<div class="flex"><span class="diff">Prisforskjell '+(diff>0?'+':'')+format(diff,4)+' kr</span><div class="buttons"><button class="btn" data-load="'+index+'">Åpne</button><button class="tool" data-del="'+index+'" title="Slett scenario" aria-label="Slett scenario">'+putIcon('trash')+'</button></div></div></article>';
 }
 showModal('Scenarier','<div class="preview">Nåværende pris <strong>'+priceText(res.price)+' kr</strong></div>'+
   (saved.length?'<p>Prisforskjellen er lagret pris minus nåværende pris.</p>'+saved.map(row).join(''):'<p>Du har ingen lagrede scenarier ennå. Lagre den første simuleringen for å sammenligne den med nye beregninger.</p>')+
   '<button class="primary" id="saveHere">'+putIcon('bookmark')+'Lagre nåværende scenario</button>');
 $('saveHere').onclick=()=>$('save').click();
 all('[data-load]').forEach(b=>b.onclick=()=>{
    const item=saved[+b.dataset.load];p={...item.p};locked=item.locked;sync();calculate();Space.reset();$('dialog').close();notify('Scenarioet er åpnet');
 });
 all('[data-del]').forEach(b=>b.onclick=()=>{
    const idx=+b.dataset.del,entry=saved[idx];
    if(b.dataset.sure!=='yes'){b.textContent='Bekreft sletting';b.className='btn danger';b.dataset.sure='yes';return}
    saved.splice(idx,1);if(!persist())saved.splice(idx,0,entry);scenarios();
 });
}
function method(){
 flush();
 showModal('Modell og metode',`
 <div class="method">
 <p>Simulatoren beregner verdien av en europeisk kjøpsopsjon (call) eller salgsopsjon (put) per enhet av underliggende. En slik opsjon kan bare innløses ved forfall.</p>
 <h3>Pris med Monte Carlo</h3>
 <p>Vi trekker ${int(p.n)} sluttkurser under det risikonøytrale sannsynlighetsmålet. For hver standardnormal trekning Z bruker vi også −Z. Disse antitetiske parene reduserer normalt støyen i prisanslaget.</p>
 <div class="formula">S<sub>T</sub> = S₀ exp[(r − q − σ²/2)T + σ√T Z]</div>
 <p>S₀ er dagens kurs, K er innløsningskursen (strike) og T er antall kalenderdager delt på 365. Rente r, kontinuerlig utbytteavkastning q og volatilitet σ er konstante årlige størrelser.</p>
 <p>Utbetalingen er maks(S<sub>T</sub> − K, 0) for en call og maks(K − S<sub>T</sub>, 0) for en put. Gjennomsnittlig utbetaling diskonteres med exp(−rT).</p>
 <div class="preview">Gjennomsnittlig utbetaling <strong>${format(res.price*Math.exp(p.r*p.days/365),4)} kr</strong></div>
 <h3>Presisjon og kontroll</h3>
 <p>Black–Scholes gir en analytisk referanse for de samme forutsetningene. Prisforskjellen i denne kjøringen er ${format(res.price-res.bs.price,5)} kr. Standardfeilen beregnes fra ${int(p.n/2)} uavhengige pargjennomsnitt av de diskonterte utbetalingene.</p>
 <p>Intervallet er anslaget ± 1,96 standardfeil, med nedre grense avkortet ved null. Vi skjuler intervallet ved færre enn 30 par med utbetaling eller et estimat under √30 standardfeil når volatiliteten er positiv. Ved sjeldne utbetalinger kan simuleringen vise null selv om opsjonen har verdi.</p>
 <h3>Slik leser du grafen</h3>
 <p>De 128 viste banene følger simulerte sluttkurser. Brownske broer fyller inn 100 tidssteg. Tiden går mot høyre, høyden viser kurs på en logaritmisk skala og dybden skiller banene visuelt. Fargen viser hvilken side av strike sluttkursen ligger på. Strike utenfor synlig område vises ikke i grafen.</p>
 <p>Dra for å rotere, dobbeltklikk for å nullstille eller bruk piltastene. Pek eller trykk på en bane for å lese av kurs og utbetaling. Avspillingen endrer kun visningen. Nøkkeltallene gjelder ved full løpetid.</p>
 <h3>Forutsetninger</h3>
 <p>Eksempelet bruker fiktive priser i kroner. Modellen forutsetter en friksjonsfri handel og ser bort fra hopp, gebyrer og tidlig innløsning. ITM (in the money) beskriver risikonøytral sannsynlighet for positiv utbetaling. Den er ingen markedsprognose eller sannsynlighet for netto gevinst.</p>
 <p>Når du endrer parametere, brukes samme frø. «Kjør simulering» trekker et nytt frø med mindre du låser det i innstillingene ved antall simuleringer. Nåværende frø er ${p.seed}.</p>
 <h3>Fagkilder</h3>
 <p><a target="_blank" rel="noopener" href="https://business.columbia.edu/sites/default/files-efs/pubfiles/4336/monte_carlo_methods_security_pricing.pdf">Boyle, Broadie og Glasserman, Monte Carlo Methods for Security Pricing</a></p>
 <p><a target="_blank" rel="noopener" href="https://pages.stern.nyu.edu/~adamodar/pdfiles/country/option.pdf">Damodaran, opsjonsprising med utbytte</a></p>
 </div>`);
}
all('nav button').forEach(b=>b.onclick=({simulation:()=>window.scrollTo({top:0,behavior:'smooth'}),scenarios,method})[b.dataset.nav]);
$('footMethod').onclick=method;
function download(blob,name){
 if(!blob)return;
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='Parallax-'+name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function csv(rows,name){
 const serialize=x=>typeof x==='number'?String(+x.toPrecision(12)).replace('.',','):String(x??'');
 const content='\uFEFF'+rows.map(row=>row.map(serialize).join(';')).join('\r\n');
 download(new Blob([content],{type:'text/csv;charset=utf-8;'}),name+'.csv');
}
function exportData(file){
 flush();toggleExport(false);
 if(file==='analysis'){
  csv([['Parallax','Europeisk '+cap(p.type)],['Valuta','NOK'],...fields.map(([k,n,,u])=>[n+' ('+u+')',p[k]*factor(k)]),['Antall simuleringer',p.n],['Frø',p.seed],['Monte Carlo',res.price],['Black-Scholes',res.bs.price],['Andel ITM',res.itm],['Standardfeil',res.reliable?res.se:null],['95 % KI nedre',res.reliable?res.lo:null],['95 % KI øvre',res.reliable?res.hi:null],['Tilstrekkelig utvalg',res.reliable?'Ja':'Nei'],...['delta','gamma','vega','theta','rho'].map(k=>[k,res.bs[k]]),[],['Sluttkurs','Kvantiler'],...Object.entries(res.percentiles),[],['Antall','Pris','Standardfeil','KI nedre','KI øvre'],...res.curve.map(v=>[v.n,v.price,...(v.reliable?[v.se,v.lo,v.hi]:[null,null,null])])],'resultater');
 }else if(file==='paths'){
  csv([['Tid (dager)',...res.paths.map((_,i)=>'Bane '+(i+1))],...Array.from({length:101},(_,j)=>[p.days*j/100,...res.paths.map(path=>path[j])])],'kursbaner');
 }else{
  stop();Space.hideTip();Space.render();
  const src=$('space'),c=document.createElement('canvas'),g=c.getContext('2d'),w=Math.max(900,src.width),h=Math.round(src.height*(w/src.width));
  c.width=w;c.height=h+70;g.fillStyle='#0a101b';g.fillRect(0,0,w,h+70);g.drawImage(src,0,0,w,h);
  const fs=Math.max(15,Math.round(w/55));g.fillStyle='#edf6ff';g.font='600 '+fs+'px Segoe UI,sans-serif';g.fillText('Parallax   /   Monte Carlo    ·    '+cap(p.type)+'    ·    '+int(p.n)+' simuleringer',28,fs+10);
  g.fillStyle='#52efce';g.font='500 '+Math.round(fs*.83)+'px Segoe UI,sans-serif';g.fillText('Pris '+priceText(res.price)+' kr     ·     Strike '+format(p.K)+'     ·     Dag '+Math.round(pos*p.days)+' / '+p.days,28,h+30);
  g.fillStyle='#a6b6cb';g.font='16px Segoe UI,sans-serif';g.fillText('Turkis over strike   /   Fiolett under strike   /   Oransje strike',28,h+55);
  c.toBlob(blob=>download(blob,'Monte-Carlo.png'));
 }
}
all('[data-file]').forEach(btn=>btn.onclick=()=>exportData(btn.dataset.file));
sync();badge();calculate();

