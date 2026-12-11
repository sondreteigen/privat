(()=>{
'use strict';
const $=id=>document.getElementById(id), fmt=(v,d=2)=>v.toLocaleString('nb-NO',{minimumFractionDigits:d,maximumFractionDigits:d});
const compact=v=>v>=1e6?fmt(v/1e6,1)+' mill.':v>=1e3?fmt(v/1e3,v%1e3?1:0)+'k':fmt(v,0);
const label=v=>v.toLocaleString('nb-NO',{maximumSignificantDigits:4});
const clamp=(v,l,h)=>Math.min(h,Math.max(l,v));
let p,r;
const config={
  delta:['Δ','Delta'],gamma:['Γ','Gamma'],vega:['ν','Vega'],theta:['Θ','Theta'],rho:['ρ','Rho']
};
function greeks(){
 const ss=Array.from({length:51},(_,i)=>Quant.bs({...p,S:p.S*(.6+.8*i/50)}));
 $('sens').innerHTML=Object.entries(config).map(([key,[sign,name]],i)=>{
  const values=ss.map(b=>b[key]??0),max=Math.max(...values),min=Math.min(...values);
  const y=v=>max-min<1e-10?18:33-28*(v-min)/(max-min);
  const path=values.map((v,j)=>(j?'L':'M')+j*2+','+y(v).toFixed(2)).join(' ');
  const n=r.bs[key];
  const stroke=['#51e5cb','#66bbff','#af91fc','#f3af6a','#6ae5d2'][i];
  return '<div class="greek"><div class="label"><span>'+sign+'</span>'+name+'<button data-help="'+key+'"></button></div><div class="flex"><strong>'+(n==null?'—':fmt(n,4))+'</strong>'+
    '<svg class="spark" viewBox="0 0 100 38" aria-hidden="true"><path stroke="#354055" stroke-width="1" stroke-dasharray="2 3" d="M50 1V38"/><path stroke="'+stroke+'" d="'+path+'"/><circle cx="50" cy="'+y(values[25])+'" r="3" stroke="#111722" fill="'+stroke+'"/></svg></div></div>';
 }).join('');
}
function draw(id,mouse){
 if(!r)return;
 const canvas=$(id),tip=canvas.nextElementSibling,ctx=canvas.getContext('2d');
 const {width:w,height:h}=canvas.getBoundingClientRect(),ratio=Math.min(2.5,devicePixelRatio||1);
 if(w<80||h<60)return;
 canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);ctx.scale(ratio,ratio);
 ctx.font='12px "Segoe UI", system-ui, sans-serif';ctx.textBaseline='middle';
 const hist=id==='hist',a=hist?r.hist:r.curve;
 const top=15,left=hist?42:Math.max(48,ctx.measureText(fmt(r.price,2)).width+13),b=h-26,right=w-14;
 const x=i=>left+(right-left)*i;
 const select=mouse&&mouse.x>=left-5&&mouse.x<right+5&&mouse.y>=0&&mouse.y<=h;
 let idx=select?clamp(Math.floor((mouse.x-left)/(right-left)*a.length),0,a.length-1):-1;
 tip.hidden=true;
 function line(x0,y0,x1,y1,color,wide=1,dash=[]){
   ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=wide;ctx.setLineDash(dash);
   ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.stroke();ctx.setLineDash([]);
 }
 function text(s,x,y,align='center'){
   const ww=ctx.measureText(s).width;
   ctx.fillStyle='#93a1b8';ctx.textAlign=align;
   if(align==='center')x=clamp(x,ww/2+1,w-ww/2-1);
   ctx.fillText(s,x,y);
 }
 function axis(i,s){
   const y=b-(b-top)*i/4;
   line(left,y,right,y,'#263041',.85,i===0?[]:[3,4]);text(s,left-9,y,'right');
 }
 function tooltip(x,y,s){
   tip.innerHTML=s;tip.hidden=false;
   tip.style.left=clamp(x+tip.offsetWidth+14<w?x+12:x-tip.offsetWidth-12,0,w-tip.offsetWidth)+'px';
   tip.style.top=clamp(y-tip.offsetHeight*.5,0,h-tip.offsetHeight)+'px';
 }
 if(hist){
   const mx=Math.max(...a.map(s=>s.count)),limit=mx/p.n*1.14;
   const low=a[0].x0,high=a.at(-1).x1;
   const pos=v=>x(r.logBins?Math.log(v/low)/Math.log(high/low):(v-low)/(high-low));
   for(let i=0;i<=4;i++)axis(i,fmt(limit*25*i,limit<.2?1:0)+' %');
   const f=(right-left)/a.length, gap=Math.min(f*.24,2);
   const bar=(x1,x2,y,up,alpha)=>{
     if(x2<=x1)return;
     const g=ctx.createLinearGradient(0,b,0,top);
     g.addColorStop(0,up?'#127c78':'#553d9d');g.addColorStop(1,up?'#51f4cd':'#b893ff');
     ctx.fillStyle=g;ctx.globalAlpha=alpha;ctx.beginPath();ctx.roundRect(x1,y,x2-x1,b-y,[2,2,0,0]);ctx.fill();ctx.globalAlpha=1;
   };
   a.forEach(({x0,x1,count,itmCount},i)=>{
     if(!count)return;
     const xA=pos(x0)+gap/2,xB=pos(x1)-gap/2,y=b-(b-top)*count/(p.n*limit);
     const cut=pos(p.K),alpha=idx<0||idx===i?1:.55;
     if(p.vol===0&&r.percentiles.p50===p.K){ctx.fillStyle='#ffbe75';ctx.fillRect(xA,y,xB-xA,b-y);return;}
     const below=p.type==='put'?itmCount:count-itmCount;
     const split=below===0?xA:below===count?xB:clamp(cut,xA+.15*(xB-xA),xB-.15*(xB-xA));
     bar(xA,split,y,false,alpha);bar(split,xB,y,true,alpha);
   });
   if(p.K>=low&&p.K<=high)line(pos(p.K),top-4,pos(p.K),b+2,'#ffc47a',1.5,[5,4]);
   const nt=w<400?4:6;
   for(let j=0;j<=nt;j++){
     const v=r.logBins?low*(high/low)**(j/nt):low+(high-low)*j/nt;
     text(v<.001||v>1e6?v.toExponential(1).replace('.',','):label(v),x(j/nt),h-9);
   }
   if(idx>=0){
     const v=a[idx];
     const rng=(idx===0?'≤ '+fmt(v.x1):idx===a.length-1?'≥ '+fmt(v.x0):fmt(v.x0)+'–'+fmt(v.x1))+' kr';
     tooltip(mouse.x,mouse.y,'<strong>'+rng+'</strong><div>Andel <em>'+fmt(100*v.count/p.n)+' %</em></div><div>Antall <em>'+fmt(v.count,0)+'</em></div><div>ITM <em>'+fmt(v.itmCount,0)+'</em></div>');
   }
 }else{
   const hi=Math.max(r.bs.price,...a.map(v=>v.reliable?v.hi:v.price));
   const lo=Math.min(r.bs.price,...a.map(v=>v.reliable?v.lo:v.price));
   const span=Math.max(hi-lo,.00001),yMin=Math.max(0,lo-.08*span),yMax=Math.max(hi+.08*span,yMin+.00001);
   const y=v=>b-(b-top)*(v-yMin)/(yMax-yMin),pos=v=>x(v.n/p.n);
   const dig=clamp(Math.ceil(-Math.log10(yMax-yMin))+2,2,6);
   for(let i=0;i<=4;i++)axis(i,fmt(yMin+(yMax-yMin)*i/4,dig));
   const nt=w<420?4:5;
   for(let i=0;i<=nt;i++)text(compact(i*p.n/nt),x(i/nt),h-9);
   const g=ctx.createLinearGradient(0,top,0,b);g.addColorStop(0,'#53b8fa19');g.addColorStop(.45,'#43b5ff36');g.addColorStop(1,'#4b8eff21');
   for(let i=1;i<a.length;i++){
     const u=a[i-1],v=a[i];if(!u.reliable||!v.reliable)continue;
     ctx.beginPath();ctx.moveTo(pos(u),y(u.hi));ctx.lineTo(pos(v)+.25,y(v.hi));ctx.lineTo(pos(v)+.25,y(v.lo));ctx.lineTo(pos(u),y(u.lo));ctx.fillStyle=g;ctx.fill();
   }
   line(left,y(r.bs.price),right,y(r.bs.price),'#ffbe75',1.4,[6,5]);
   ctx.lineJoin='round';ctx.strokeStyle='#56c3ff';ctx.lineWidth=1.8;ctx.beginPath();
   for(const v of a)ctx.lineTo(pos(v),y(v.price));ctx.stroke();
   const chosen=a[idx<0?a.length-1:idx];
   if(idx>=0)line(pos(chosen),top,pos(chosen),b,'#a6badb70',1,[2,2]);
   ctx.beginPath();ctx.arc(pos(chosen),y(chosen.price),4,0,Math.PI*2);ctx.fillStyle='#66d2ff';ctx.fill();ctx.strokeStyle='#163344';ctx.stroke();
   if(idx>=0)tooltip(pos(chosen),mouse.y,'<strong>'+fmt(chosen.n,0)+' simuleringer</strong><div>Pris <em>'+fmt(chosen.price,4)+' kr</em></div><div>Standardfeil <em>'+(chosen.reliable?fmt(chosen.se,4):'—')+'</em></div>');
 }
}
for(const id of ['hist','curve']){
 const c=$(id);new ResizeObserver(()=>draw(id)).observe(c);
 c.addEventListener('pointermove',e=>draw(id,{x:e.offsetX,y:e.offsetY}));
 c.addEventListener('pointerleave',()=>draw(id));
}
window.Analysis={set(params,result){
  p=params;r=result;
  $('strikeInfo').textContent=(r.logBins?'Log · ':'')+'Strike '+fmt(p.K);
  $('seInfo').textContent='Standardfeil '+(r.reliable?fmt(r.se,4):'—');
  $('confKey').hidden=!r.curve.some(v=>v.reliable);
  const above=p.type==='call'?r.itm:(p.vol===0&&r.percentiles.p50===p.K?0:1-r.itm);
  const equal=p.vol===0&&r.percentiles.p50===p.K;
  $('below').textContent=equal?'På strike 100 %':'Under strike '+fmt(100*(1-above),1)+' %';
  $('above').textContent='Over strike '+fmt(100*above,1)+' %';
  greeks();draw('hist');draw('curve');
}};
})();
