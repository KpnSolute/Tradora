const TFSEC = {
  "1Min": 60,
  "5Min": 300,
  "15Min": 900,
  "30Min": 1800,
  "1Hour": 3600,
  "1Day": 86400,
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const NA = (n) => new Array(n).fill(NaN);

/* ---------- indicators (all causal: value at i uses data ≤ i only) ---------- */
function sma(a, p) {
  const o = NA(a.length);
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    s += a[i];
    if (i >= p) s -= a[i - p];
    if (i >= p - 1) o[i] = s / p;
  }
  return o;
}
function ema(a, p) {
  const o = NA(a.length),
    k = 2 / (p + 1);
  let e = 0,
    s = 0;
  for (let i = 0; i < a.length; i++) {
    if (i < p - 1) {
      s += a[i];
      continue;
    }
    if (i === p - 1) {
      s += a[i];
      e = s / p;
      o[i] = e;
      continue;
    }
    e = a[i] * k + e * (1 - k);
    o[i] = e;
  }
  return o;
}
function rsi(c, p) {
  const o = NA(c.length);
  if (c.length <= p) return o;
  let g = 0,
    l = 0;
  for (let i = 1; i <= p; i++) {
    const d = c[i] - c[i - 1];
    if (d >= 0) g += d;
    else l -= d;
  }
  g /= p;
  l /= p;
  o[p] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = p + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (p - 1) + (d > 0 ? d : 0)) / p;
    l = (l * (p - 1) + (d < 0 ? -d : 0)) / p;
    o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return o;
}
function trueRange(h, l, c) {
  const t = NA(h.length);
  t[0] = h[0] - l[0];
  for (let i = 1; i < h.length; i++)
    t[i] = Math.max(
      h[i] - l[i],
      Math.abs(h[i] - c[i - 1]),
      Math.abs(l[i] - c[i - 1]),
    );
  return t;
}
function atrW(tr, p) {
  const o = NA(tr.length);
  if (tr.length <= p) return o;
  let s = 0;
  for (let i = 1; i <= p; i++) s += tr[i];
  o[p] = s / p;
  for (let i = p + 1; i < tr.length; i++)
    o[i] = (o[i - 1] * (p - 1) + tr[i]) / p;
  return o;
}
function adxCalc(h, l, c, p) {
  const n = h.length,
    pdi = NA(n),
    mdi = NA(n),
    ad = NA(n);
  if (n < 2 * p + 2) return { adx: ad, pdi, mdi };
  const tr = trueRange(h, l, c);
  let sT = 0,
    sP = 0,
    sM = 0;
  const dx = NA(n);
  const dm = (i) => {
    const up = h[i] - h[i - 1],
      dn = l[i - 1] - l[i];
    return [up > dn && up > 0 ? up : 0, dn > up && dn > 0 ? dn : 0];
  };
  for (let i = 1; i <= p; i++) {
    const [a, b] = dm(i);
    sT += tr[i];
    sP += a;
    sM += b;
  }
  const calc = (i) => {
    pdi[i] = sT ? (100 * sP) / sT : 0;
    mdi[i] = sT ? (100 * sM) / sT : 0;
    const d = pdi[i] + mdi[i];
    dx[i] = d === 0 ? 0 : (100 * Math.abs(pdi[i] - mdi[i])) / d;
  };
  calc(p);
  for (let i = p + 1; i < n; i++) {
    const [a, b] = dm(i);
    sT = sT - sT / p + tr[i];
    sP = sP - sP / p + a;
    sM = sM - sM / p + b;
    calc(i);
  }
  let s = 0;
  for (let i = p; i < 2 * p; i++) s += dx[i];
  ad[2 * p - 1] = s / p;
  for (let i = 2 * p; i < n; i++) ad[i] = (ad[i - 1] * (p - 1) + dx[i]) / p;
  return { adx: ad, pdi, mdi };
}
function effRatio(c, p) {
  const o = NA(c.length);
  let den = 0;
  for (let i = 1; i < c.length; i++) {
    den += Math.abs(c[i] - c[i - 1]);
    if (i > p) den -= Math.abs(c[i - p] - c[i - p - 1]);
    if (i >= p) o[i] = den === 0 ? 0 : Math.abs(c[i] - c[i - p]) / den;
  }
  return o;
}
function boll(c, p) {
  const m = sma(c, p),
    sd = NA(c.length),
    z = NA(c.length),
    bw = NA(c.length);
  for (let i = p - 1; i < c.length; i++) {
    let s = 0;
    for (let k = i - p + 1; k <= i; k++) {
      const d = c[k] - m[i];
      s += d * d;
    }
    sd[i] = Math.sqrt(s / p);
    z[i] = sd[i] > 0 ? (c[i] - m[i]) / sd[i] : 0;
    bw[i] = m[i] ? (4 * sd[i]) / m[i] : NaN;
  }
  return { mid: m, sd, z, bw };
}
function donch(h, l, p) {
  const hi = NA(h.length),
    lo = NA(h.length);
  for (let i = p; i < h.length; i++) {
    let a = -Infinity,
      b = Infinity;
    for (let k = i - p; k < i; k++) {
      if (h[k] > a) a = h[k];
      if (l[k] < b) b = l[k];
    }
    hi[i] = a;
    lo[i] = b;
  }
  return { hi, lo };
}
const etFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour12: false,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
function etParts(ms) {
  const p = {};
  for (const x of etFmt.formatToParts(new Date(ms))) p[x.type] = x.value;
  return {
    day: p.year + p.month + p.day,
    mod: (+p.hour % 24) * 60 + +p.minute,
  };
}

function buildIndicators(bars, tf, opt) {
  opt = opt || {};
  const n = bars.length;
  const o = bars.map((b) => b.o),
    h = bars.map((b) => b.h),
    l = bars.map((b) => b.l),
    c = bars.map((b) => b.c),
    v = bars.map((b) => b.v),
    t = bars.map((b) => b.t);
  const I = { n, o, h, l, c, v, t, tfMin: TFSEC[tf] / 60 };
  I.ema20 = ema(c, 20);
  I.ema50 = ema(c, 50);
  I.ema200 = ema(c, 200);
  I.sma20 = sma(c, 20);
  I.sma200 = sma(c, 200);
  I.rsi14 = rsi(c, 14);
  I.rsi2 = rsi(c, 2);
  I.tr = trueRange(h, l, c);
  I.atr = atrW(I.tr, 14);
  const a = adxCalc(h, l, c, 14);
  I.adx = a.adx;
  I.pdi = a.pdi;
  I.mdi = a.mdi;
  I.er = effRatio(c, 20);
  const b = boll(c, 20);
  I.z = b.z;
  I.bbw = b.bw;
  I.bbMid = b.mid;
  const d20 = donch(h, l, 20),
    d10 = donch(h, l, 10);
  I.dHi20 = d20.hi;
  I.dLo20 = d20.lo;
  I.dHi10 = d10.hi;
  I.dLo10 = d10.lo;
  I.volSma = sma(v, 20);
  // session data (US equities session in New York time): VWAP + opening range
  const orMin = opt.orMin || 30;
  I.vwap = NA(n);
  I.orHi = NA(n);
  I.orLo = NA(n);
  I.mod = new Array(n);
  I.day = new Array(n);
  let day = "",
    pv = 0,
    vv = 0,
    oh = -Infinity,
    ol = Infinity;
  for (let i = 0; i < n; i++) {
    const e = etParts(t[i]);
    I.mod[i] = e.mod;
    I.day[i] = e.day;
    if (e.day !== day) {
      day = e.day;
      pv = 0;
      vv = 0;
      oh = -Infinity;
      ol = Infinity;
    }
    pv += ((h[i] + l[i] + c[i]) / 3) * v[i];
    vv += v[i];
    I.vwap[i] = vv > 0 ? pv / vv : c[i];
    if (e.mod >= 570 && e.mod < 570 + orMin) {
      if (h[i] > oh) oh = h[i];
      if (l[i] < ol) ol = l[i];
    } else if (e.mod >= 570 + orMin && oh > -Infinity) {
      I.orHi[i] = oh;
      I.orLo[i] = ol;
    }
  }
  return I;
}

/* ---------- bots ---------- */
const BOTS = {};
BOTS.trend = {
  id: "trend",
  name: "TREND RIDER",
  tag: "Trend · pullback continuation",
  markets: ["stock", "crypto"],
  minBars: 230,
  intraday: false,
  desc: "Trades only when EMA20>EMA50>EMA200 stack is sloping, ADX≥20 and rising, and the Kaufman Efficiency Ratio shows directional (not choppy) price. Enters when price dips to the EMA20 and then closes back through the prior bar's high with RSI in a healthy zone. Exits on EMA20/50 trend break.",
  params: { adxMin: 20, erMin: 0.3, rsiLo: 48, rsiHi: 74, lookPull: 5 },
  suggest: { mode: "atr", sl: 1.8, tp: 4 },
  entry(i, I, p) {
    const c = I.c[i],
      e20 = I.ema20[i],
      e50 = I.ema50[i],
      e200 = I.ema200[i];
    if (!(e200 > 0) || i < 10) return null;
    const adx = I.adx[i],
      er = I.er[i];
    if (!(adx >= p.adxMin && adx >= I.adx[i - 2] && er >= p.erMin)) return null;
    let side = null;
    if (
      e20 > e50 &&
      e50 > e200 &&
      I.ema50[i] > I.ema50[i - 5] &&
      I.pdi[i] > I.mdi[i]
    )
      side = "long";
    else if (
      e20 < e50 &&
      e50 < e200 &&
      I.ema50[i] < I.ema50[i - 5] &&
      I.pdi[i] < I.mdi[i]
    )
      side = "short";
    if (!side) return null;
    let touched = false;
    for (let k = i - p.lookPull + 1; k <= i; k++) {
      if (side === "long" ? I.l[k] <= I.ema20[k] : I.h[k] >= I.ema20[k]) {
        touched = true;
        break;
      }
    }
    if (!touched) return null;
    const r = I.rsi14[i];
    if (side === "long") {
      if (!(
        c > e20 &&
        c > I.o[i] &&
        c > I.h[i - 1] &&
        r >= p.rsiLo &&
        r <= p.rsiHi
      ))
        return null;
    } else {
      if (!(
        c < e20 &&
        c < I.o[i] &&
        c < I.l[i - 1] &&
        r <= 100 - p.rsiLo &&
        r >= 100 - p.rsiHi
      ))
        return null;
    }
    return {
      side,
      score: clamp(50 + (adx - p.adxMin) * 1.2 + (er - p.erMin) * 60, 0, 99),
      reason: `${side} trend: EMA stack, ADX ${adx.toFixed(0)}, ER ${er.toFixed(2)}, pullback resumed`,
    };
  },
  exit(i, I, side, held) {
    return side === "long"
      ? I.ema20[i] < I.ema50[i]
        ? "TREND_BREAK"
        : null
      : I.ema20[i] > I.ema50[i]
        ? "TREND_BREAK"
        : null;
  },
};

BOTS.revert = {
  id: "revert",
  name: "REVERSION ENGINE",
  tag: "Mean reversion · oversold bounce",
  markets: ["stock", "crypto"],
  minBars: 230,
  intraday: false,
  desc: "Buys statistically stretched dips inside an uptrend (price above SMA200): Bollinger z-score ≤ −2 and RSI(2) ≤ 10, skipped when the Efficiency Ratio says the market is in a one-way slide. Exits at the 20-bar mean, on an RSI(2) snap-back, or after a time stop. Short side mirrors it below SMA200.",
  params: { z: 2, rsi2: 10, erMax: 0.5, maxBars: 12 },
  suggest: { mode: "atr", sl: 2, tp: 2 },
  entry(i, I, p) {
    const c = I.c[i],
      z = I.z[i],
      r2 = I.rsi2[i],
      er = I.er[i];
    if (!(I.sma200[i] > 0) || er > p.erMax) return null;
    if (c > I.sma200[i] && z <= -p.z && r2 <= p.rsi2)
      return {
        side: "long",
        score: clamp(55 + (-z - p.z) * 25 + (p.rsi2 - r2) * 1.2, 0, 99),
        reason: `long bounce: z ${z.toFixed(2)}, RSI2 ${r2.toFixed(0)}, ER ${er.toFixed(2)}`,
      };
    if (c < I.sma200[i] && z >= p.z && r2 >= 100 - p.rsi2)
      return {
        side: "short",
        score: clamp(55 + (z - p.z) * 25 + (r2 - (100 - p.rsi2)) * 1.2, 0, 99),
        reason: `short fade: z ${z.toFixed(2)}, RSI2 ${r2.toFixed(0)}, ER ${er.toFixed(2)}`,
      };
    return null;
  },
  exit(i, I, side, held, p) {
    if (held >= p.maxBars) return "TIME_STOP";
    if (side === "long")
      return I.c[i] >= I.sma20[i] || I.rsi2[i] >= 70 ? "MEAN_REACHED" : null;
    return I.c[i] <= I.sma20[i] || I.rsi2[i] <= 30 ? "MEAN_REACHED" : null;
  },
};

BOTS.breakout = {
  id: "breakout",
  name: "BREAKOUT HUNTER",
  tag: "Volatility squeeze → expansion",
  markets: ["stock", "crypto"],
  minBars: 120,
  intraday: false,
  desc: "Waits for a Bollinger-bandwidth squeeze near its 60-bar low, then enters when price closes beyond the prior 20-bar Donchian channel on ≥1.5× average volume, an expanding true range, a strong close in the bar's range, and the EMA50 on its side. Exits on the 10-bar Donchian opposite side (turtle exit).",
  params: {
    volMult: 1.5,
    trExp: 1.2,
    closePos: 0.7,
    squeeze: 1.3,
    maxBars: 40,
  },
  suggest: { mode: "atr", sl: 2, tp: 5 },
  entry(i, I, p) {
    if (i < 70 || !(I.dHi20[i] > 0)) return null;
    let mn = Infinity;
    for (let k = i - 60; k < i; k++) if (I.bbw[k] < mn) mn = I.bbw[k];
    if (!(I.bbw[i - 1] <= p.squeeze * mn)) return null;
    if (!(I.v[i] >= p.volMult * I.volSma[i])) return null;
    if (!(I.tr[i] >= p.trExp * I.atr[i - 1])) return null;
    const rng = I.h[i] - I.l[i];
    if (!(rng > 0)) return null;
    const pos = (I.c[i] - I.l[i]) / rng;
    if (I.c[i] > I.dHi20[i] && pos >= p.closePos && I.c[i] > I.ema50[i])
      return {
        side: "long",
        score: clamp(
          60 +
            (I.v[i] / I.volSma[i] - p.volMult) * 15 +
            (pos - p.closePos) * 40,
          0,
          99,
        ),
        reason: `long breakout: >20-bar high, vol ${(I.v[i] / I.volSma[i]).toFixed(1)}×, after squeeze`,
      };
    if (I.c[i] < I.dLo20[i] && pos <= 1 - p.closePos && I.c[i] < I.ema50[i])
      return {
        side: "short",
        score: clamp(
          60 +
            (I.v[i] / I.volSma[i] - p.volMult) * 15 +
            (1 - pos - p.closePos) * 40,
          0,
          99,
        ),
        reason: `short breakdown: <20-bar low, vol ${(I.v[i] / I.volSma[i]).toFixed(1)}×, after squeeze`,
      };
    return null;
  },
  exit(i, I, side, held, p) {
    if (held >= p.maxBars) return "TIME_STOP";
    if (side === "long") return I.c[i] < I.dLo10[i] ? "CHANNEL_EXIT" : null;
    return I.c[i] > I.dHi10[i] ? "CHANNEL_EXIT" : null;
  },
};

BOTS.orb = {
  id: "orb",
  name: "OPENING RANGE PRO",
  tag: "US stocks · intraday only",
  markets: ["stock"],
  minBars: 60,
  intraday: true,
  maxTf: 15,
  desc: "Marks the first 30 minutes' high/low (9:30–10:00 ET). After 10:00 it buys a close above the range only when price is above session VWAP, volume is above average and the range is a sane size versus ATR; shorts the mirror. One trade per symbol per day, no new entries after 15:00 ET, flat before the close. Use 5Min or 15Min.",
  params: { orMin: 30, volMult: 1.1, minRangeAtr: 0.6, maxRangeAtr: 4 },
  suggest: { mode: "atr", sl: 1.5, tp: 3 },
  entry(i, I, p, st) {
    if (!(I.orHi[i] > 0)) return null;
    const m = I.mod[i];
    if (m < 570 + p.orMin || m > 900) return null;
    if (st && st.orbDay === I.day[i]) return null;
    const rg = I.orHi[i] - I.orLo[i],
      a = I.atr[i];
    if (!(a > 0) || rg < p.minRangeAtr * a || rg > p.maxRangeAtr * a)
      return null;
    if (!(I.v[i] >= p.volMult * I.volSma[i])) return null;
    const c = I.c[i];
    if (c > I.orHi[i] && c > I.vwap[i])
      return {
        side: "long",
        score: clamp(
          60 +
            ((c - I.orHi[i]) / a) * 25 +
            (I.v[i] / I.volSma[i] - p.volMult) * 10,
          0,
          99,
        ),
        reason: `long ORB: closed above ${I.orHi[i].toFixed(2)} and VWAP`,
        markDay: I.day[i],
      };
    if (c < I.orLo[i] && c < I.vwap[i])
      return {
        side: "short",
        score: clamp(
          60 +
            ((I.orLo[i] - c) / a) * 25 +
            (I.v[i] / I.volSma[i] - p.volMult) * 10,
          0,
          99,
        ),
        reason: `short ORB: closed below ${I.orLo[i].toFixed(2)} and VWAP`,
        markDay: I.day[i],
      };
    return null;
  },
  onEntry(st, sig) {
    if (st && sig.markDay) st.orbDay = sig.markDay;
  },
  exit(i, I, side) {
    if (I.mod[i] + I.tfMin >= 955) return "EOD_FLAT";
    const mid = (I.orHi[i] + I.orLo[i]) / 2;
    if (side === "long" && I.c[i] < mid) return "BACK_IN_RANGE";
    if (side === "short" && I.c[i] > mid) return "BACK_IN_RANGE";
    return null;
  },
};

BOTS.confluence = {
  id: "confluence",
  name: "CONFLUENCE AI",
  tag: "Regime-adaptive ensemble",
  markets: ["stock", "crypto"],
  minBars: 230,
  intraday: false,
  desc: "Classifies each market as trending, ranging or mixed (ADX + Efficiency Ratio), then lets Trend, Breakout and Reversion sub-engines vote with regime-dependent weights. Trades only when weighted confidence beats the opposing side by a margin and at least two engines agree (or one very strong engine in its home regime). Fewer, higher-quality trades.",
  params: {
    minConf: 70,
    margin: 0.35,
    trendAdx: 22,
    trendEr: 0.35,
    rangeEr: 0.25,
    rangeAdx: 18,
    maxBars: 30,
  },
  suggest: { mode: "atr", sl: 2, tp: 4 },
  regime(i, I, p) {
    const adx = I.adx[i],
      er = I.er[i];
    if (er >= p.trendEr && adx >= p.trendAdx) return "trend";
    if (er < p.rangeEr || adx < p.rangeAdx) return "range";
    return "mixed";
  },
  entry(i, I, p, st, x) {
    const rg = BOTS.confluence.regime(i, I, p);
    const W = {
      trend: { trend: 1, breakout: 0.9, revert: 0.3 },
      range: { trend: 0.2, breakout: 0.4, revert: 1 },
      mixed: { trend: 0.6, breakout: 0.6, revert: 0.6 },
    }[rg];
    const tot = { long: 0, short: 0 },
      cnt = { long: 0, short: 0 };
    let best = { long: 0, short: 0 };
    for (const k of ["trend", "breakout", "revert"]) {
      const b = BOTS[k];
      const s = b.entry(i, I, b.params, st, x);
      if (!s) continue;
      const w = (W[k] * s.score) / 100;
      tot[s.side] += w;
      cnt[s.side]++;
      best[s.side] = Math.max(best[s.side], W[k] >= 0.9 ? s.score : 0);
    }
    const side =
      tot.long > tot.short ? "long" : tot.short > tot.long ? "short" : null;
    if (!side) return null;
    const opp = side === "long" ? "short" : "long";
    const net = tot[side] - tot[opp];
    if (net < p.margin) return null;
    const conf = clamp(100 * Math.min(1, tot[side]), 0, 99);
    if (conf < p.minConf) return null;
    if (!(cnt[side] >= 2 || best[side] >= 85)) return null;
    return {
      side,
      score: conf,
      reason: `${side} ensemble [${rg}]: ${cnt[side]} engine(s), conf ${conf.toFixed(0)}, net ${net.toFixed(2)}`,
    };
  },
  exit(i, I, side, held, p) {
    if (held >= p.maxBars) return "TIME_STOP";
    const rg = BOTS.confluence.regime(i, I, p);
    if (
      side === "long" &&
      I.c[i] < I.ema20[i] &&
      rg === "trend" &&
      I.ema20[i] < I.ema50[i]
    )
      return "REGIME_BREAK";
    if (
      side === "short" &&
      I.c[i] > I.ema20[i] &&
      rg === "trend" &&
      I.ema20[i] > I.ema50[i]
    )
      return "REGIME_BREAK";
    const opp =
      BOTS.trend.entry(i, I, BOTS.trend.params) ||
      BOTS.revert.entry(i, I, BOTS.revert.params);
    if (opp && opp.side !== side && opp.score >= 70) return "OPPOSING_SIGNAL";
    return null;
  },
};

/* ---------- risk helpers ---------- */
function calcLevels(side, price, atr, risk) {
  let sl, tp;
  if (risk.mode === "atr" && atr > 0) {
    sl = atr * risk.sl;
    tp = atr * risk.tp;
  } else {
    sl = (price * risk.sl) / 100;
    tp = (price * risk.tp) / 100;
  }
  const minD = price * 0.0015;
  sl = Math.max(sl, minD);
  if (tp > 0) tp = Math.max(tp, minD);
  const d = side === "long" ? 1 : -1;
  return {
    slDist: sl,
    tpDist: tp,
    sl: price - d * sl,
    tp: tp > 0 ? price + d * tp : null,
  };
}
function trailUpdate(pos, hi, lo, risk) {
  if (!risk.trail) return false;
  const long = pos.side === "long";
  let ch = false;
  if (long) {
    pos.best = Math.max(pos.best, hi);
    if (pos.best - pos.entry >= risk.trailStart * pos.slDist) {
      const ns = Math.max(pos.entry, pos.best - risk.trailMult * pos.slDist);
      if (ns > pos.sl + 1e-9) {
        pos.sl = ns;
        ch = true;
      }
    }
  } else {
    pos.best = Math.min(pos.best, lo);
    if (pos.entry - pos.best >= risk.trailStart * pos.slDist) {
      const ns = Math.min(pos.entry, pos.best + risk.trailMult * pos.slDist);
      if (ns < pos.sl - 1e-9) {
        pos.sl = ns;
        ch = true;
      }
    }
  }
  return ch;
}

/* ---------- backtester (same bot code as live) ---------- */
function backtest(bars, tf, bot, params, risk, opt) {
  opt = opt || {};
  const p = Object.assign({}, bot.params, params || {});
  const I = buildIndicators(bars, tf, { orMin: p.orMin });
  const n = I.n,
    cost = (opt.costBps || 0) / 1e4,
    stake = risk.stake || 100;
  const st = {},
    trades = [];
  let pos = null,
    pend = null,
    cd = 0;
  const start = Math.max(bot.minBars, 205, opt.firstSignalIndex ?? 0);
  const close = (i, px, why) => {
    const d = pos.side === "long" ? 1 : -1;
    const ret = (d * (px - pos.entry)) / pos.entry - 2 * cost;
    const pnl = stake * ret;
    trades.push({
      side: pos.side,
      entryT: I.t[pos.idx],
      exitT: I.t[i],
      entry: pos.entry,
      exit: px,
      pnl,
      r: pnl / ((stake * pos.slDist) / pos.entry),
      bars: i - pos.idx,
      why,
    });
    pos = null;
    if (pnl < 0) cd = opt.cooldown || 0;
  };
  for (let i = start; i < n; i++) {
    if (pend && !pos) {
      const d = pend.side === "long" ? 1 : -1;
      const ep = I.o[i] * (1 + d * cost * 0);
      const L = calcLevels(pend.side, ep, pend.atr, risk);
      pos = {
        side: pend.side,
        idx: i,
        entry: ep,
        sl: L.sl,
        tp: L.tp,
        slDist: L.slDist,
        best: ep,
      };
      if (bot.onEntry) bot.onEntry(st, pend.sig);
      pend = null;
    }
    if (pos) {
      let ex = null;
      const long = pos.side === "long";
      if (long) {
        if (I.o[i] <= pos.sl) ex = [I.o[i], "SL_GAP"];
        else if (I.l[i] <= pos.sl) ex = [pos.sl, "SL"];
        else if (pos.tp && I.o[i] >= pos.tp) ex = [I.o[i], "TP_GAP"];
        else if (pos.tp && I.h[i] >= pos.tp) ex = [pos.tp, "TP"];
      } else {
        if (I.o[i] >= pos.sl) ex = [I.o[i], "SL_GAP"];
        else if (I.h[i] >= pos.sl) ex = [pos.sl, "SL"];
        else if (pos.tp && I.o[i] <= pos.tp) ex = [I.o[i], "TP_GAP"];
        else if (pos.tp && I.l[i] <= pos.tp) ex = [pos.tp, "TP"];
      }
      if (ex) close(i, ex[0], ex[1]);
      else {
        const dd = pos.side === "long" ? 1 : -1;
        pos.pk = Math.max(
          pos.pk || 0,
          dd > 0 ? I.h[i] - pos.entry : pos.entry - I.l[i],
        );
        const cur = dd * (I.c[i] - pos.entry);
        let lock = false;
        if (
          risk.giveBack > 0 &&
          pos.pk >= (risk.giveBackStart || 1) * pos.slDist &&
          cur > 0 &&
          cur <= pos.pk * (1 - risk.giveBack / 100)
        )
          lock = true;
        if (lock) close(i, I.c[i], "PROFIT_LOCK");
        else {
          trailUpdate(pos, I.h[i], I.l[i], risk);
          const why = bot.exit(i, I, pos.side, i - pos.idx, p);
          if (why) close(i, I.c[i], why);
        }
      }
    }
    if (!pos && !pend && (opt.forward || i < n - 1)) {
      if (cd > 0) {
        cd--;
        continue;
      }
      const sig = bot.entry(i, I, p, st, { cls: opt.cls });
      if (
        sig &&
        sig.score >= (opt.minScore || 0) &&
        (sig.side === "long" || opt.allowShort) &&
        !(bot.id === "orb" && I.mod[i] > 900)
      )
        pend = { side: sig.side, atr: I.atr[i], sig };
    }
  }
  if (pos && !opt.forward) close(n - 1, I.c[n - 1], "END");
  return {
    trades,
    pending: pend?.sig ?? null,
    open: pos,
    stats: summarize(trades, stake),
    bars: n,
    from: I.t[start],
    to: I.t[n - 1],
  };
}
function summarize(tr, stake) {
  const n = tr.length;
  if (!n) return { n: 0 };
  const w = tr.filter((t) => t.pnl > 0),
    l = tr.filter((t) => t.pnl <= 0);
  const gp = w.reduce((a, t) => a + t.pnl, 0),
    gl = -l.reduce((a, t) => a + t.pnl, 0);
  let eq = 0,
    pk = 0,
    dd = 0;
  const curve = [0];
  for (const t of tr) {
    eq += t.pnl;
    curve.push(eq);
    if (eq > pk) pk = eq;
    if (pk - eq > dd) dd = pk - eq;
  }
  return {
    n,
    win: w.length / n,
    avgWin: w.length ? gp / w.length : 0,
    avgLoss: l.length ? -gl / l.length : 0,
    pf: gl > 0 ? gp / gl : gp > 0 ? Infinity : 0,
    exp: eq / n,
    expR: tr.reduce((a, t) => a + t.r, 0) / n,
    total: eq,
    maxDD: dd,
    avgBars: tr.reduce((a, t) => a + t.bars, 0) / n,
    curve,
  };
}

function barsFixture(days = 40) {
  let seed = 54113,
    prev = 100;
  const out = [],
    rand = () =>
      (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const first = Date.parse("2026-11-02T14:30Z");
  for (let d = 0; d < days; d++) {
    const t = first + d * 86400000;
    if ([0, 6].includes(new Date(t).getUTCDay())) continue;
    const dr = (rand() - 0.48) * 0.1;
    for (let j = 0; j < 78; j++) {
      const open = prev;
      const special = j === 6 || j === 17 || j === 39;
      const jitter = (rand() - 0.5) * (j < 6 ? 0.16 : 0.58);
      const jump = special ? (rand() - 0.46) * 2.8 : 0;
      const c = Math.max(10, open + dr + jitter + jump),
        h = Math.max(open, c) + 0.03 + rand() * 0.1,
        l = Math.min(open, c) - 0.03 - rand() * 0.1;
      out.push({
        t: t + j * 300000,
        o: open,
        h,
        l,
        c,
        v: Math.round(900 + rand() * 200 + (special ? 2300 : 0)),
      });
      prev = c;
    }
  }
  return out;
}
export { BOTS, backtest, barsFixture, buildIndicators };
