// Intrinsic and time value under the analytical reference model.
// The lattice reuses the exact parameters a user can transfer to the simulator.
(()=>{
'use strict';
const $=id=>document.getElementById(id),canvas=$('surface'),ctx=canvas.getContext('2d');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), money=x=>x.toLocaleString('nb-NO',{minimumFractionDigits:2,maximumFractionDigits:2})+' kr';
const M=52,N=36;
let p,apply,grid,active,base,min,max,width,height,ratio;
function build(){
 const v0=Math.max(0,p.vol-Math.max(.32,p.vol*.85)),v1=Math.min(1.5,p.vol+Math.max(.32,p.vol*.85));
 const volSpan=Math.max(.001,v1-v0);
 const vs=clamp(Math.round((p.vol-v0)/volSpan*N),0,N);
 const spotLow=Math.max(.01,p.S*.56),spotHigh=Math.min(1e6,p.S*1.44);
 const ss=clamp(Math.round((p.S-spotLow)/(spotHigh-spotLow)*M),0,M);
 // Include the current contract exactly even when it is close to an axis boundary.
 function interpolate(i,k,n,lo,mid,hi){
   return i===k?mid:i<k?lo+(mid-lo)*i/k:mid+(hi-mid)*(i-k)/(n-k);
 }
 min=Infinity;max=-Infinity;
 grid=Array.from({length:N+1},(_,j)=>Array.from({length:M+1},(_,i)=>{
   const S=+interpolate(i,ss,M,spotLow,p.S,spotHigh).toFixed(2);
   const vol=+interpolate(j,vs,N,v0,p.vol,v1).toFixed(4);
   const price=Quant.bs({...p,S,vol}).price;
   min=Math.min(min,price);max=Math.max(max,price);
   return {i,j,S,vol,price,u:i/M,v:j/N};
 }));
 base=active=grid[vs][ss];
}
function point(x,y,r,color){
 ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();
}
function line(a,b,col,lw=.8,dash=[]){
 ctx.lineWidth=lw;ctx.strokeStyle=col;ctx.setLineDash(dash);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([]);
}
function draw(){
 if(!grid||!width||!height)return;
 ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);
 const slim=width<460;
 function project(u,v,z=0){return {x:width*(.34+.565*u-.25*v),y:height*((slim?.663:.70)+.13*u-.235*v-(slim?.425:.475)*z)}}
 const label=(s,xy,dy,c='#95a8c3',weight=400)=>{
   ctx.font=weight+' '+(slim?11:13)+'px "Segoe UI",system-ui,sans-serif';ctx.fillStyle=c;ctx.textAlign='center';ctx.textBaseline='middle';
   let w=ctx.measureText(s).width;
   ctx.fillText(s,clamp(xy.x,w/2+4,width-w/2-4),xy.y+dy);
 };
 for(let k=0;k<=20;k++){
   line(project(k/20,0),project(k/20,1),k%5?'#35537365':'#4d718590');
   line(project(0,k/20),project(1,k/20),k%5?'#35537365':'#4d718590');
 }
 for(const row of grid)for(const a of row){
   a.z=max-min<1e-9?0:(a.price-min)/(max-min);
   Object.assign(a,project(a.u,a.v,a.z));
 }
 for(const u of [0,1])for(const v of [0,1])line(project(u,v),project(u,v,1),'#627b9f52',.85,[2,5]);
 for(let i=0;i<=4;i++){
   line(project(0,1,i/4),project(1,1,i/4),'#48598052',.8,[4,5]);
   line(project(1,0,i/4),project(1,1,i/4),'#41577366',.8,[4,5]);
 }
 for(let i=0;i<=M;i+=2)line(project(i/M,0),grid[0][i],'#3aeec82c',.75);
 for(let j=0;j<=N;j+=2)line(project(1,j/N),grid[j][M],'#4ceacc40',.85);
 // Paint quads from the back edge to the front, with a continuous colour ramp.
 ctx.lineJoin='round';
 for(let j=N-1;j>=0;j--){
   for(let i=M-1;i>=0;i--){
     const a=grid[j][i],b=grid[j][i+1],c=grid[j+1][i+1],d=grid[j+1][i];
     const z=(a.z+b.z+c.z+d.z)*.25,t=.75*z+.25*a.u;
     const hue=267-104*Math.pow(t,.78);
     ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineTo(c.x,c.y);ctx.lineTo(d.x,d.y);ctx.closePath();
     ctx.fillStyle='hsl('+hue+' 76% '+(20+13*t+7*a.v)+'%)';ctx.fill();
     ctx.strokeStyle='hsla('+hue+',100%,'+(63+12*t)+'%,'+(i%4===0||j%4===0?.68:.47)+')';
     ctx.lineWidth=slim?.53:.8;ctx.stroke();
   }
 }
 for(let j=0;j<=N;j+=2)for(let i=0;i<=M;i+=2){
   const a=grid[j][i];point(a.x,a.y,slim?.64:1.02,'#b5f4ffba');
 }
 for(let k=0;k<M;k++)line(grid[0][k],grid[0][k+1],'#bde9ffa8',1.25);
 for(let k=0;k<N;k++)line(grid[k][M],grid[k+1][M],'#66f9d8',1.55);
 const n=slim?2:4;
 const round=x=>x.toLocaleString('nb-NO',{maximumSignificantDigits:4});
 for(let i=0;i<=n;i++){
   const t=i/n;
   label(round(grid[0][Math.round(t*M)].S),project(t,0),16);
   if(i>0)label(round(100*grid[Math.round(t*N)][0].vol)+' %',project(0,t),15);
 }
 label('Spotpris (kr)',project(.56,0),slim?35:42,'#bfcee0',500);
 label('Volatilitet',project(0,.63),slim?36:43,'#bfcee0',500);
 for(const arr of [grid[active.j],grid.map(row=>row[active.i])]){
   for(let i=1;i<arr.length;i++)line(arr[i-1],arr[i],'#e2ffffac',1.25);
 }
 const a=active;
 const marker=money(a.price);
 ctx.font='600 13px "Segoe UI",system-ui,sans-serif';
 const w=ctx.measureText(marker).width+20,x=clamp(a.x,5+w/2,width-5-w/2),y=Math.max(17,a.y-41);
 line(a,{x,y:y+10},'#e8ffffac',1.2,[2,3]);
 ctx.fillStyle='#10212f';ctx.beginPath();ctx.roundRect(x-w/2,y-13,w,26,7);ctx.fill();ctx.strokeStyle='#508d98';ctx.stroke();
 ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#edffff';ctx.fillText(marker,x,y);
 ctx.save();ctx.shadowColor='#4dffdf';ctx.shadowBlur=12;point(a.x,a.y,6,'#5af9db');ctx.restore();
 point(a.x,a.y,4.4,'#0a2c38');point(a.x,a.y,2.6,'#fff');
}
function update(){
 $('surfaceSpot').textContent=money(active.S);
 $('surfaceVol').textContent=(active.vol*100).toLocaleString('nb-NO',{maximumFractionDigits:2})+' %';
 $('surfacePrice').textContent=money(active.price);
 const diff=active.price-base.price;
 $('surfaceChange').textContent=(diff>=.005?'+':'')+money(Math.abs(diff)<.005?0:diff);
 $('usePoint').disabled=active.S===base.S&&active.vol===base.vol;
 draw();
}
function select(x,y){
 if(!grid)return;
 let near=active,best=Infinity;
 for(const row of grid)for(const a of row){
   const d=(a.x-x)**2+(a.y-y)**2;
   if(d<best){near=a;best=d}
 }
 if(near!==active&&best<45*45){active=near;update()}
}
canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);select(e.offsetX,e.offsetY)});
canvas.addEventListener('pointermove',e=>{if(e.buttons===1)select(e.offsetX,e.offsetY)});
canvas.addEventListener('keydown',e=>{
 if(e.key==='Enter'){$('usePoint').click();return}
 if(!e.key.startsWith('Arrow'))return;
 e.preventDefault();
 const i=clamp(active.i+({ArrowRight:1,ArrowLeft:-1}[e.key]||0),0,M);
 const j=clamp(active.j+({ArrowUp:1,ArrowDown:-1}[e.key]||0),0,N);
 active=grid[j][i];update();
});
$('usePoint').onclick=()=>apply(active);
$('surfaceReset').onclick=()=>{active=base;update()};
new ResizeObserver(()=>{
 const r=canvas.getBoundingClientRect();
 width=r.width;height=r.height;ratio=Math.min(devicePixelRatio||1,2.5);
 canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
 draw();
}).observe(canvas);
window.Surface={set(params,cb){p=params;apply=cb;build();update()}};
})();
