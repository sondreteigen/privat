// European options under risk-neutral geometric Brownian motion (ACT/365).
// Rates, continuous dividend yield and annual volatility are decimal fractions.
(function () {
  'use strict';
  const ROOT_2PI = Math.sqrt(2 * Math.PI);
  const pdf = z => Math.exp(-0.5 * z * z) / ROOT_2PI;

  function cdf(z) {
    const x = Math.abs(z);
    if (x < 2) {
      // Integrate the Gaussian using a series with positive terms.
      let sum = x, term = x;
      for (let k = 3; k < 100; k += 2) {
        term *= x * x / k;
        if (sum + term === sum) break;
        sum += term;
      }
      return 0.5 + (z < 0 ? -1 : 1) * pdf(x) * sum;
    }
    // Mills' continued fraction keeps even very small tails positive.
    let tail = 0;
    for (let k = 120; k; --k) tail = k / (x + tail);
    tail = pdf(x) / (x + tail);
    return z < 0 ? tail : 1 - tail;
  }

  function bs({ S, K, days, vol, r, q = 0, type = 'call' }) {
    if (![S,K,days,vol,r,q].every(Number.isFinite) || S < 0 || K < 0 ||
        days < 0 || vol < 0 || (type !== 'call' && type !== 'put')) {
      throw new RangeError('Ugyldige opsjonsparametere.');
    }
    const dir = type === 'call' ? 1 : -1;
    const t = days / 365, sqrtT = Math.sqrt(t), std = vol * sqrtT;
    const dq = Math.exp(-q*t), dr = Math.exp(-r*t);
    const a = S * dq, b = K * dr;
    if (std === 0 || !S || !K) {
      const intrinsic = dir * (S * Math.exp((r-q)*t) - K);
      const atm = intrinsic === 0, itm = +(intrinsic > 0);
      return {
        price: Math.max(0, intrinsic) * dr, itm,
        delta: atm ? null : itm * dir * dq,
        gamma: atm ? null : 0,
        vega: atm ? a * sqrtT * pdf(0) / 100 : 0,
        theta: atm && (vol || q !== r) ? null : itm * dir * (q*a-r*b) / 365,
        rho: atm && t ? null : itm * dir * t * b / 100
      };
    }
    const d = (Math.log(S/K) + (r-q)*t) / std;
    const d1 = d + std/2, d2 = d - std/2;
    const phi = pdf(d1), n1 = cdf(dir*d1), itm = cdf(dir*d2);
    return {
      price: Math.max(0, dir * (a*n1 - b*itm)), itm,
      delta: dir * dq * n1,
      gamma: dq * phi / (S*std),
      vega: a * phi * sqrtT / 100,
      theta: (-a * phi * vol / (2 * sqrtT) + dir * (q*a*n1 - r*b*itm)) / 365,
      rho: dir * t * b * itm / 100
    };
  }

  function gaussian(seed) {
    // Initialize xoshiro128** from a 32-bit seed with a SplitMix-style mixer.
    function split() {
      let x = seed = (seed + 0x9e3779b9) | 0;
      x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
      x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
      return x ^ (x >>> 15);
    }
    let a = split(), b = split(), c = split(), d = split(), spare = null;
    function uniform() {
      const x = Math.imul(b, 5), t = b << 9;
      const out = Math.imul((x << 7) | (x >>> 25), 9) >>> 0;
      c ^= a; d ^= b; b ^= c; a ^= d; c ^= t;
      d = (d << 11) | (d >>> 21);
      return (out + 0.5) / 4294967296;
    }
    return function normal() {
      if (spare !== null) {
        const old = spare;
        spare = null;
        return old;
      }
      let x, y, l;
      do {
        x = 2*uniform()-1;
        y = 2*uniform()-1;
        l = x*x + y*y;
      } while (l >= 1 || l === 0);
      const f = Math.sqrt(-2 * Math.log(l) / l);
      spare = f * y;
      return f * x;
    };
  }

  // Common random numbers across parameter edits. Sorting |Z| once also
  // yields exact sample quantiles because the other half of the sample is -Z.
  let cached;
  function shocks(pairs, seed) {
    if (cached && cached.seed === seed && cached.pairs === pairs) return cached;
    const normal = gaussian(seed), z = new Float64Array(pairs);
    const sorted = new Float64Array(pairs);
    for (let i=0; i<pairs; ++i) sorted[i] = Math.abs(z[i] = normal());
    sorted.sort();
    return cached = {seed, pairs, z, sorted};
  }

  function bridges(S, drift, std, z, seed) {
    // Conditional on each actual terminal normal Z, sample W on [0,1]
    // given W(1)=Z. Mirror the entire bridge for its antithetic partner.
    const normal = gaussian(seed ^ 0xd9b4e927), paths = [];
    const steps = 100, count = Math.min(z.length, 64);
    for (let i=0; i<count; ++i) {
      const up = [S], down = [S];
      let w = 0;
      for (let j=1; j<=steps; ++j) {
        const left = steps-j+1;
        w = left === 1 ? z[i] : w + (z[i]-w)/left + Math.sqrt((left-1)/(left*steps)) * normal();
        const center = S * Math.exp(drift * (j/steps)), f = Math.exp(std*w);
        up.push(center*f);
        down.push(center/f);
      }
      paths.push(up,down);
    }
    return paths;
  }

  function simulate(p, {histMin, histMax, bins = 64, logBins = false} = {}) {
    const analytic = bs(p);
    const { S, K, days, r, vol, q = 0, n = 100000, seed = 42 } = p;
    if (!Number.isInteger(n) || n < 4 || n > 1000000 || n%2 ||
        !Number.isInteger(seed) || !Number.isInteger(bins) || bins < 1 || bins > 4096) {
      throw new RangeError('Ugyldig antall baner, startverdi eller antall intervaller.');
    }
    const dir = p.type === 'put' ? -1 : 1;
    const t = days/365, std = vol*Math.sqrt(t), drift = (r-q-0.5*vol*vol)*t;
    const center = S * Math.exp(drift), df = Math.exp(-r*t);
    const pairs = n/2, {z,sorted} = shocks(pairs, seed);
    function spotAt(rank) {
      return rank < pairs ? center / Math.exp(std*sorted[pairs-1-rank])
                          : center * Math.exp(std*sorted[rank-pairs]);
    }
    function quantile(f) {
      const rank = f*(n-1), i = Math.floor(rank), a = spotAt(i);
      return a + (spotAt(i+1)-a)*(rank-i);
    }
    const percentiles = {
      p01: quantile(0.01), p05: quantile(0.05), p25: quantile(0.25),
      p50: quantile(0.50), p75: quantile(0.75), p95: quantile(0.95), p99: quantile(0.99)
    };
    let min = histMin ?? spotAt(0), max = histMax ?? spotAt(n-1);
    if (max === min && histMin == null && histMax == null) {
      min = center * 0.95;
      max = center * 1.05 || 1;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
      throw new RangeError('Ugyldig akse for fordelingen.');
    }
    const dx = logBins ? Math.log(max/min)/bins : (max-min)/bins;
    const boundary = i => logBins ? min*Math.exp(i*dx) : min+i*dx;
    const logOrigin = logBins ? Math.log(center/min) : 0;
    const counts = new Uint32Array(bins), inMoney = new Uint32Array(bins);
    const curve = [], steps = Math.min(160, Math.floor(pairs/2));
    let next = Math.ceil(pairs/steps);
    let price = 0, m2 = 0, hits = 0, paidPairs = 0;
    for (let i=0; i<pairs; ++i) {
      const shock = Math.exp(std*z[i]);
      const a = center*shock, b = center/shock;
      const ia = Math.max(0, Math.min(bins-1, Math.floor((logBins ? logOrigin+std*z[i] : a-min)/dx)));
      const ib = Math.max(0, Math.min(bins-1, Math.floor((logBins ? logOrigin-std*z[i] : b-min)/dx)));
      ++counts[ia]; ++counts[ib];
      const x = dir*(a-K), y = dir*(b-K);
      if (x > 0) { ++hits; ++inMoney[ia]; }
      if (y > 0) { ++hits; ++inMoney[ib]; }
      // An antithetic pair is ONE independent observation for uncertainty.
      // Welford's update avoids cancellation for nearly deterministic values.
      const value = 0.5*df*(Math.max(0,x) + Math.max(0,y));
      if (value > 0) ++paidPairs;
      const m = i+1, diff = value - price;
      price += diff/m;
      m2 += diff*(value-price);
      if (m === next) {
        const se = Math.sqrt(Math.max(0,m2) / (m*(m-1)));
        const lo = Math.max(0, price-1.96*se), hi = price+1.96*se;
        // Flag sparse or very concentrated payoffs. This is a heuristic,
        // not an assertion of exact confidence-interval coverage.
        const reliable = !std || !S || (paidPairs >= 30 && price >= Math.sqrt(30)*se);
        curve.push({n:2*m, price, se, lo, hi, reliable});
        next = Math.ceil((curve.length+1)*pairs/steps);
      }
    }
    const hist = Array.from(counts, (count,i) => ({
      x0: boundary(i), x1: i === bins-1 ? max : boundary(i+1),
      count, itmCount: inMoney[i]
    }));
    return {
      ...curve[curve.length-1], itm: hits/n, bs: analytic, curve, hist, logBins, percentiles,
      paths: bridges(S, drift, std, z, seed)
    };
  }
  globalThis.Quant = Object.freeze({simulate, bs, pdf, cdf});
}());
