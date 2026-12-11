// Orthographic projection. Time, log spot and path separation are independent
// world-space coordinates. Camera rotation only changes the projection.
(() => {
const canvas = document.querySelector('#space'), ctx=canvas.getContext('2d'), tip=document.querySelector('#pathTip');
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const PI=Math.PI, TAU=PI*2, log=Math.log, exp=Math.exp;
let W,H,dpr,mode='3d',az=.34,el=.34,zoom=1,progress=1,p,res,world,hover=-1,drag=null,queued=0;
const number=new Intl.NumberFormat('nb-NO',{minimumFractionDigits:2,maximumFractionDigits:2});
const f=x=>number.format(x);
const font=(s,weight=450)=>weight+' '+s+'px "Segoe UI",system-ui,sans-serif';
function line(a,b,color,width=1,dash=[]) {
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);
  ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();ctx.setLineDash([]);
}
function disc(x,y,r,color){
  ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();
}
function glow(x,y,r,rgb,opacity){
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,'rgba('+rgb+','+opacity+')');
  g.addColorStop(.33,'rgba('+rgb+','+opacity*.4+')');
  g.addColorStop(1,'rgba('+rgb+',0)');
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
}
function tag(text,x,y,textColor,back,stroke,align='center'){
  ctx.font=font(12,600);
  const w=ctx.measureText(text).width+16,h=24;
  x=clamp(x+(align==='start'?0:align==='end'?-w:-w*.5),6,W-w-6);
  y=clamp(y-h/2,8,H-28);
  ctx.beginPath();ctx.roundRect(x,y,w,h,6);ctx.fillStyle=back;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=textColor;ctx.fillText(text,x+w/2,y+12);
}
function gradient(a,b,stops){
  const g=ctx.createLinearGradient(...a,...b);for(const [x,c] of stops)g.addColorStop(x,c);return g;
}
let dust=Array.from({length:1250},(_,i)=>{
  let rand=j=>{const x=Math.sin(1.77+i*82.415+j*126.4)*12615;return x-Math.floor(x)};
  return [rand(0),rand(1),rand(2),rand(3)];
});
function background(flat,top){
  ctx.fillStyle='#0a101b';ctx.fillRect(0,0,W,H);
  if(flat)return;
  ctx.save();
  ctx.translate(W*.56,H*.53);ctx.scale(W/H*1.25,1);
  glow(0,-H*.08,H*.56,'4,85,104',.26);
  glow(0,H*.15,H*.43,'51,32,127',.25);
  ctx.restore();
  ctx.save();
  for(let i=0;i<Math.min(dust.length, Math.floor(W*H/410));i++){
    const [u,v,l,d]=dust[i];
    const x=((u+az*.08*d+1)%1)*W,y=((v+el*.17*d+1)%1)*H;
    if(y<top*.75)continue;
    ctx.globalAlpha=(.14+.41*d)*Math.min(1,(y-top*.75)/70);
    disc(x,y,l>.94?1:.35+l*.4,y<H*.5?'#52dedd':'#9caffd');
  }
  ctx.restore();
}
function nice(v){
  const a=10**Math.floor(Math.log10(v)),k=v/a;
  return (k<1.5?1:k<3.5?2:k<7.5?5:10)*a;
}
function makeProjection(flat){
  const top=W<560?101:80,bottom=flat?42:54,fw=W-(W<550?94:143),fh=Math.max(40,H-top-bottom);
  const cs=flat?1:Math.cos(az),sn=flat?0:Math.sin(az),ce=flat?1:Math.cos(el),se=flat?0:Math.sin(el);
  const depth=flat?0:.49;
  const extentX=Math.abs(cs)+Math.abs(sn)*depth;
  const extentY=(Math.abs(sn)+Math.abs(cs)*depth)*se;
  const kx=fw/(.55+.45*extentX), scale=flat?1:zoom;
  const ky=fh/Math.max(1,ce+extentY*1.43-.17);
  const ox=W*.5-(W<550?9:16),oy=top+fh*.51;
  function project(t,h,d) {
    const x=t-.5,z=d*depth;
    return [ox+(x*cs+z*sn)*kx*scale,oy+((z*cs-x*sn)*se*1.43-h*ce)*ky*scale];
  }
  return project;
}
let logLo,logHi,depths=[];
function setup(){
  const values=res.paths.flat().map(Math.log);
  let low=Math.min(...values),high=Math.max(...values),origin=log(p.S);
  const range=Math.max(.018,high-low);
  low=Math.min(low,origin-.35*range); high=Math.max(high,origin+.35*range);
  logLo=low-.05*range;logHi=high+.02*range;
  depths=res.paths.map((a,i)=>((i*97+23)%131/130-.5)*.96);
}
function height(v){return (log(v)-logLo)/(logHi-logLo)-.5}
function buildWorld(flat,proj){
  const n=progress*100,m=Math.floor(n),k=Math.min(100,Math.ceil(n));
  const total=res.paths.length;
  world=(p.vol===0?res.paths.slice(0,1):res.paths).map((path,i)=>{
    const pts=[],d=flat||p.vol===0?0:depths[i];
    for(let j=0;j<=m;j++){
      const t=j/100;
      pts.push(proj(t,height(path[j]),d*Math.pow(t,.7)));
    }
    const close=path[m]+(n-m)*(path[k]-path[m]);
    if(n>m)pts.push(proj(progress,height(close),d*Math.pow(progress,.7)));
    const final=path[100],up=final>=p.K;
    const strength=clamp(Math.abs((log(final)-log(p.K))/(logHi-logLo))*2.9,0,1);
    const scale=((i*13+2)%total)/total;
    const hue=up?183-strength*23+scale*10:254+strength*20-scale*10;
    const color=final===p.K?'#ffbe75':'hsl('+hue+' 100% '+(up?54+scale*13:64+scale*7)+'%)';
    return {i,pts,d,up,close,final,strength,color,scale,end:pts.at(-1)};
  });
  world.sort((a,b)=>a.d-b.d);
}
function grid(flat,project){
  const fg='#8797b2',base=-.5,sides=flat?0:.5,sz=W<590?11:12;
  ctx.lineCap='round';ctx.textBaseline='middle';ctx.font=font(sz);
  if(!flat){
    const corners=[[0,base,-.5],[0,base,.5],[1,base,.5],[1,base,-.5]].map(v=>project(...v));
    ctx.fillStyle='rgba(46,87,134,.045)';ctx.beginPath();corners.forEach(([x,y])=>ctx.lineTo(x,y));ctx.fill();
    for(let j=0;j<=16;j++)line(project(0,base,j/16-.5),project(1,base,j/16-.5),j===16?'#3f5575a6':j%4?'#28405a63':'#304a687e',.85);
    for(let j=0;j<=36;j++)line(project(j/36,base,-.5),project(j/36,base,.5),j%6?'#30496470':'#49739985',.8);
    for(let j=0;j<=6;j++){
      const x=j/6;
      line(project(x,base,-.5),project(x,.45,-.5),'#4967812f',.7,[3,5]);
    }
  }
  const nt=Math.min(p.days,W<490?3:6);
  ctx.textAlign='center';
  for(let j=0;j<=nt;j++){
    const t=Math.round(j*p.days/nt)/p.days;
    const a=project(t,base,sides);
    if(flat)line(a,project(t,.5,0),'#32466078',.7,[3,4]);
    if(j>0&&!flat)disc(a[0],a[1],1.6,'#7590ae');
    if(W>450||j===0||j===nt||j===1){
      ctx.fillStyle=fg;ctx.fillText(j===0?'I dag':Math.round(p.days*t)+' d',clamp(a[0],24,W-26),Math.min(H-12,a[1]+19));
    }
  }
  const hi=exp(logHi),lo=exp(logLo),delta=nice((hi-lo)/(H>470?5.5:4.5));
  const logTicks=hi/lo>7;
  let ticks=[];
  if(logTicks){for(let j=0;j<6;j++)ticks.push(exp(logLo+(logHi-logLo)*j/5))}
  else for(let v=Math.ceil(lo/delta)*delta;v<=hi;v+=delta)ticks.push(v);
  const strikeHeight=height(p.K),sEnd=project(1,strikeHeight,sides);
  let last=Infinity;
  for(let v of ticks){
    const h=height(v),a=project(1,h,sides),b=project(1,h,-sides),c=project(0,h,-sides);
    if(!flat)line(a,b,'#45628147',.75,[3,5]);
    line(c,b,flat?'#38516c82':'#405b7c3c',.75,[3,5]);
    if(Math.abs(a[1]-sEnd[1])<20||a[1]<65||a[1]>H-26||Math.abs(a[1]-last)<25)continue;
    ctx.fillStyle=fg;ctx.textAlign='left';
    const label=+v.toPrecision(4);
    const t=label.toLocaleString('nb-NO',{maximumSignificantDigits:4});
    ctx.fillText(t,Math.min(W-ctx.measureText(t).width-9,a[0]+15),a[1]);
    last=a[1];
  }
  if(!flat){
    for(const d of [-.5,.5])line(project(1,base,d),project(1,.5,d),'#6689b349',.75);
    if(strikeHeight>-.5&&strikeHeight<.5)
      for(let j=0;j<=9;j++)line(project(0,strikeHeight,j/9-.5),project(1,strikeHeight,j/9-.5),'#ffa95511',.7);
  }
}
function strokePath(a,width,alpha,color,end=a.pts.length-1) {
  ctx.strokeStyle=color||a.color;ctx.lineWidth=width;ctx.globalAlpha=alpha;
  ctx.beginPath();
  for(let j=0;j<=end;j++)ctx.lineTo(...a.pts[j]);
  ctx.stroke();
}
function render(){
  queued=0;
  if(!res||W<40||H<100)return;
  const flat=mode==='2d',proj=makeProjection(flat);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.lineJoin='round';ctx.lineCap='round';
  background(flat,W<560?100:76);
  grid(flat,proj);
  buildWorld(flat,proj);
  const dim=hover>=0;
  ctx.save();
  ctx.beginPath();ctx.rect(0,63,W,H-63);ctx.clip();
  if(!flat&&p.vol>0)for(const a of world){
    const bot=proj(progress,-.5,a.d*Math.pow(progress,.7));
    if(a.scale>.12)line(a.end,bot,gradient(a.end,bot,[[0,a.up?'#44efe92e':'#ad87ff33'],[1,'#526ec909']]),.75);
  }
  if(p.vol>0){
    ctx.globalCompositeOperation='lighter';
    if(!flat&&!dim&&progress>0){
      for(const a of world)if(a.scale>.3)strokePath(a,4,.026);
    }
    for(const a of world){
      const glowLine=a.i%9===1||a.strength>.92;
      const opacity=(.11+a.scale*.26+a.strength*.19)*(flat?.92:1);
      ctx.globalCompositeOperation=a.i%3?'lighter':'source-over';
      strokePath(a,glowLine?1.4:.6+a.scale*.34,dim?.095:glowLine?.85:opacity);
    }
    ctx.globalAlpha=1;ctx.globalCompositeOperation='lighter';
    for(const a of world){
      if(dim&&a.i!==hover)continue;
      const [x,y]=a.end;
      if(!flat){
        for(let j=1+a.i%13;j<a.pts.length-1;j+=13+(a.i%7)){
          const u=a.pts[j];
          ctx.globalAlpha=a.scale*.54+.26;disc(...u,.65+a.scale*.64,a.color);
        }
        ctx.globalAlpha=1;
        if(a.scale>.42)glow(x,y,8+a.scale*4,a.up?'25,255,211':'156,93,255',.48);
      }
      disc(x,y,1.25+a.scale*1.13,a.color);
      if(a.scale>.5)disc(x,y,.85,'#fbffff');
    }
  }else{strokePath(world[0],2.4,1);disc(...world[0].end,4,world[0].color)}
  ctx.restore();
  const sh=height(p.K),origin=proj(0,height(p.S),0),sA=proj(0,sh,0),sB=proj(1,sh,0);
  if(sh>=-.5&&sh<=.5){
    line(sA,sB,'#ffc479e8',1.35,[6,5]);
    disc(...sB,2.7,'#ffbd70');
    const a=proj(1,sh,flat?0:.5);
    if(!flat)line(sB,a,'#ffbe7199',1,[3,4]);
    tag('K '+Number(p.K.toFixed(2)).toLocaleString('nb-NO'),a[0]+6,a[1],'#ffca82','#29211bd9','#785432','start');
  }
  if(dim){const a=world.find(a=>a.i===hover);if(a){ctx.save();ctx.shadowColor=a.color;ctx.shadowBlur=7;strokePath(a,2.1,1,'#f4ffff');ctx.restore();disc(...a.end,4,'#fff')}}
  ctx.save();ctx.globalCompositeOperation='lighter';
  glow(...origin,45,'19,238,207',.30);glow(...origin,18,'84,255,229',.85);
  disc(...origin,4,'#fff');ctx.restore();
  ctx.beginPath();ctx.arc(...origin,8.5,0,TAU);ctx.strokeStyle='#84ffe5b5';ctx.lineWidth=1;ctx.stroke();
  if(origin[0]>0&&origin[0]<W&&origin[1]>90&&origin[1]<H)tag(f(p.S),origin[0]-8,origin[1]-28,'#abffef','#102c32f5','#295b61');
}
function draw(){if(!queued)queued=requestAnimationFrame(render)}
function resize(){
  const r=canvas.getBoundingClientRect();dpr=Math.min(2.5,window.devicePixelRatio||1);
  W=r.width;H=r.height;canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);draw();
}
function hideTip(){if(hover!==-1){hover=-1;tip.hidden=true;draw()}}
function nearest(x,y){
  if(!world||progress<.02)return;
  let min=11**2,best,idx;
  for(const a of world){
    for(let j=1;j<a.pts.length;j++){
      const u=a.pts[j],v=a.pts[j-1],dx=u[0]-v[0],dy=u[1]-v[1];
      const t=clamp(((x-v[0])*dx+(y-v[1])*dy)/(dx*dx+dy*dy||1),0,1);
      const d=(v[0]+t*dx-x)**2+(v[1]+t*dy-y)**2;
      if(d<min){min=d;best=a;idx=j-1+t}
    }
  }
  if(!best){hideTip();return}
  if(hover!==best.i){hover=best.i;draw()}
  const k=Math.round(Math.min(idx,progress*100));
  const spot=k>progress*100?best.close:res.paths[best.i][k];
  const payoff=Math.max(0,(p.type==='call'?1:-1)*(best.final-p.K));
  tip.innerHTML='<strong>Bane '+(best.i+1)+'</strong><div>Dag '+Math.round(Math.min(k/100,progress)*p.days)+' <em>'+f(spot)+' kr</em></div><div>Sluttkurs <em>'+f(best.final)+' kr</em></div><div>Utbetaling <em>'+f(payoff)+' kr</em></div>';
  tip.hidden=false;tip.style.left=clamp(x+16+tip.offsetWidth<W?x+16:x-tip.offsetWidth-15,4,W-tip.offsetWidth-4)+'px';
  tip.style.top=clamp(y-tip.offsetHeight/2,8,H-tip.offsetHeight-6)+'px';
}
canvas.addEventListener('pointerdown',e=>{
  if(!e.isPrimary)return;hideTip();drag={x:e.clientX,y:e.clientY,az,el,moved:false};canvas.setPointerCapture(e.pointerId);
  if(mode==='3d')canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove',e=>{
  if(drag&&mode==='3d'){
    let dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(Math.abs(dx)+Math.abs(dy)>3)drag.moved=true;
    az=clamp(drag.az+dx*.006,-1.18,1.18);el=clamp(drag.el-dy*.006,.015,.88);draw();return;
  }
  if(e.pointerType==='mouse'&&e.offsetY>72)nearest(e.offsetX,e.offsetY);else hideTip();
});
canvas.addEventListener('pointerup',e=>{if(drag&&!drag.moved)nearest(e.offsetX,e.offsetY);drag=null;canvas.classList.remove('dragging')});
canvas.addEventListener('pointercancel',()=>{drag=null;canvas.classList.remove('dragging')});
canvas.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')hideTip()});
canvas.addEventListener('dblclick',reset);
function reset(){az=.34;el=.34;zoom=1;hideTip();draw()}
canvas.addEventListener('keydown',e=>{
  if(mode==='3d'&&['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','+','-'].includes(e.key)){
    e.preventDefault();hideTip();
    if(e.key==='Home')reset();
    az=clamp(az+({ArrowLeft:-.09,ArrowRight:.09}[e.key]||0),-1.18,1.18);
    el=clamp(el+({ArrowDown:-.07,ArrowUp:.07}[e.key]||0),.015,.88);
    zoom=clamp(zoom+({'+':.05,'-':-.05}[e.key]||0),.7,1.25);draw();
  }
});
new ResizeObserver(resize).observe(canvas);
window.Space={set(params,result){p=params;res=result;hideTip();setup();draw()},reset,
  mode(value){mode=value;canvas.classList.toggle('flat',mode==='2d');hideTip();draw()},
  seek(t){progress=clamp(t,0,1);hideTip();draw()},render,hideTip};
})();
