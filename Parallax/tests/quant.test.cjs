'use strict';
const assert = require('node:assert/strict');
require('../src/quant.js');
const {simulate, bs, cdf} = Quant;
const example = {S:100, K:105, days:180, vol:0.25, r:0.045, q:0.01, n:1e5, type:'call', seed:42};
const textbook = {...example, K:100, days:365, r:0.05, q:0, vol:0.20};
function near(actual, expected, tol=1e-10) {
  assert(Number.isFinite(actual) && Math.abs(actual-expected)<=tol,
    'Got '+actual+', expected '+expected+' ± '+tol);
}
for (const [x,y] of [[0,0.5],[0.1,0.539827837277029],[1,0.8413447460685429],
  [1.96,0.9750021048517795],[-2,0.022750131948179216],[-3,0.0013498980316300957],
  [-8,6.220960574271819e-16],[-20,2.7536241186063324e-89]]) near(cdf(x),y,5e-14*y);
for (const [key,expected] of Object.entries({
  price:10.450583572185565, delta:0.6368306511756191, gamma:0.0187620173458469,
  vega:0.375240346916938, theta:-0.01757267820941972, rho:0.5323248154537634
})) near(bs(textbook)[key],expected);
near(bs({...textbook,type:'put'}).price,5.573526022256971);
for (const type of ['call','put']) {
  const p = {...example, type}, a = bs(p);
  const f = (key,h) => bs({...p,[key]:p[key]+h}).price;
  const d = (key,h) => (f(key,h)-f(key,-h))/(2*h);
  near(a.delta,d('S',1e-4),1e-8);
  near(a.gamma,(f('S',0.01)+f('S',-0.01)-2*a.price)/1e-4,1e-8);
  near(a.vega,d('vol',1e-5)/100,1e-8);
  near(a.rho,d('r',1e-5)/100,1e-8);
  near(a.theta,-d('days',1e-2),1e-8);
  const sm = simulate({...p,n:128});
  assert.equal(sm.paths.length,128);
  sm.paths.forEach(path => {
    assert.equal(path.length,101);
    assert.equal(path[0],p.S);
    assert(path.every(value => value > 0 && Number.isFinite(value)));
  });
  const terminal = sm.paths.map(path => path.at(-1));
  const cash = spot => Math.exp(-p.r*p.days/365)*Math.max(0,(type==='call'?1:-1)*(spot-p.K));
  const avgs = [];
  for (let i=0; i<128; i+=2) avgs.push(0.5*(cash(terminal[i])+cash(terminal[i+1])));
  const mean = avgs.reduce((acc,x)=>acc+x,0)/avgs.length;
  const err = Math.sqrt(avgs.reduce((acc,x)=>acc+(x-mean)**2,0)/(avgs.length*(avgs.length-1)));
  near(sm.price,mean); near(sm.se,err); near(sm.itm,terminal.filter(x=>cash(x)>0).length/128);
  near(sm.lo,Math.max(0,mean-1.96*err)); near(sm.hi,mean+1.96*err);
  terminal.sort((a,b)=>a-b);
  for (const [key,value] of Object.entries(sm.percentiles)) {
    const r=Number(key.slice(1))*(terminal.length-1)/100;
    const l=Math.floor(r);
    near(value,terminal[l]+(terminal[l+1]-terminal[l])*(r-l));
  }
  const all = simulate(p);
  assert.deepEqual(sm.paths,all.paths);
  assert.deepEqual(all,simulate(p));
  assert.equal(all.curve.length,160);
  assert.equal(all.curve.at(-1).n,p.n);
  assert.equal(all.curve.at(-1).price,all.price);
  assert.equal(all.curve.at(-1).se,all.se);
  near(all.hist.reduce((sum,b)=>sum+b.count,0),p.n);
  near(all.hist.reduce((sum,b)=>sum+b.itmCount,0)/p.n,all.itm);
  const fixedHist = simulate(p,{histMin:95,histMax:110,bins:13});
  assert.equal(fixedHist.hist.length,13);
  near(fixedHist.hist.reduce((sum,b)=>sum+b.count,0),p.n);
  near(fixedHist.hist.reduce((sum,b)=>sum+b.itmCount,0)/p.n,all.itm);
  for (const n of [1000,5000,50000,1000000]) {
    const q = {...p,n};
    const batch = simulate(q);
    assert(batch.reliable);
    assert(Math.abs(batch.price-batch.bs.price)<4*batch.se);
    assert.equal(batch.curve.at(-1).n,n);
    const earlier = batch.curve[23];
    near(earlier.price,simulate({...q,n:earlier.n}).price);
  }
}
for (const vol of [0,0.01,0.25,1.2]) {
  for (const days of [0,1,37,365,1825]) {
    for (const S of [0,1,80,100,140,1000]) {
      const p={...example,days,vol,S,r:-0.03,q:0.02,n:1000};
      const call=bs(p), put=bs({...p,type:'put'});
      near(call.price-put.price,S*Math.exp(-p.q*days/365)-p.K*Math.exp(-p.r*days/365));
      assert(call.price>=0 && put.price>=0);
      if (days===0 || vol===0 || S===0) {
        const f=simulate(p);
        near(f.price,call.price);
        near(f.se,0);
        near(f.itm,call.itm);
      }
    }
  }
}
const missed = simulate({...example,S:0.01,n:1000});
assert.equal(missed.reliable,false);
assert.equal(missed.price,0);
const atm = bs({...textbook,r:0,vol:0});
assert.equal(atm.delta,null); assert.equal(atm.gamma,null);
assert.throws(()=>simulate({...example,n:1001}),RangeError);
assert.throws(()=>simulate({...example,n:0}),RangeError);
assert.throws(()=>simulate({...example,days:-3}),RangeError);
assert.throws(()=>simulate({...example,vol:-0.02}),RangeError);

// A broad deterministic seed sweep checks both pricing and paired SE calibration.
let zsum=0, z2sum=0, cover=0;
const runs=250;
for (let seed=0; seed<runs; ++seed) {
  const f=simulate({...example,seed,n:10000});
  const z=(f.price-f.bs.price)/f.se;
  zsum+=z; z2sum+=z*z;
  if (f.lo<=f.bs.price && f.hi>=f.bs.price) ++cover;
}
assert(Math.abs(zsum/runs)<0.2);
assert(Math.abs(z2sum/runs-1)<0.25);
assert(cover/runs>0.88 && cover/runs<1);
console.log('All quant checks passed.',{runs,meanZ:zsum/runs,rmsZ:Math.sqrt(z2sum/runs),coverage:cover/runs});

// Logarithmic and linear bins must account for all draws, including the tails.
for (const type of ['call', 'put']) {
  const p = { ...example, type, vol: 1.5, days: 1825, seed: 630 };
  const t = p.days / 365;
  const center = p.S * Math.exp((p.r - p.q - 0.5 * p.vol ** 2) * t);
  const width = 3.35 * p.vol * Math.sqrt(t);
  const reference = simulate(p);
  const hist = simulate(p, {
    histMin: center * Math.exp(-width), histMax: center * Math.exp(width), bins: 74, logBins: true
  });
  assert.equal(hist.price, reference.price);
  assert.equal(hist.hist.reduce((n, bin) => n + bin.count, 0), p.n);
  near(hist.hist.reduce((n, bin) => n + bin.itmCount, 0) / p.n, reference.itm);
  assert(hist.hist.every(bin => bin.x0 < bin.x1 && bin.itmCount <= bin.count));
}

