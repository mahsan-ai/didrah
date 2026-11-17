'use strict';
// Experiment designer and read-out. Pure functions: no database, no model.
//
// Design: units (stores or regions) that sell the product in the chosen
// channels are ranked by pre-period volume and paired with their nearest
// neighbour; within each pair a seeded coin flip picks test and control. The
// seed is part of the design, so the same inputs always give the same
// assignment.
// Periods: sales are summed in two-week periods counted from the start day.
// Many shops order every other week, so weekly totals swing with the ordering
// rhythm rather than with demand; two-week periods remove that swing.
// Left out of the baseline: periods overlapping a promotion on the same
// product (plus the four weeks after it), and periods in which a unit's
// distributor sent no invoices at all (a data gap, not zero sales).
// Estimate: one number per pair (how much more the test unit changed than its
// control, in logs), averaged over pairs, with the spread between pairs as the
// error. Shocks to single stores (one stops buying, a local decline) widen the
// interval instead of posing as an effect.
// Power: placebo read-outs inside the pre-period give the detectable effect
// (two-sided 5 % test, 80 % power).

const Z = 1.96, POWER_Z = 0.84, PERIOD = 14;
function rng(seedText) {
  let h = 2166136261; for (const ch of String(seedText)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  let s = h >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const channelList = (c) => (Array.isArray(c) ? c : String(c || '').split(/[؛;,]/)).map((x) => x.trim()).filter(Boolean);
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const variance = (a) => { if (a.length < 2) return 0; const m = mean(a); return a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1); };
function corr(a, b) { const ma = mean(a), mb = mean(b); let n = 0, da = 0, db = 0; a.forEach((x, i) => { n += (x - ma) * (b[i] - mb); da += (x - ma) ** 2; db += (b[i] - mb) ** 2; }); return da && db ? n / Math.sqrt(da * db) : 0; }
// Student t quantile (two-sided 95 %), Cornish-Fisher approximation
function tq(df) { const z = Z; if (df >= 200) return z; return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df); }
const range = (a, b, skip) => { const out = []; for (let x = a; x <= b; x++) if (!skip || !skip.has(x)) out.push(x); return out; };

// windows in periods relative to the start day: pre = [-P, -1], test = [0, Q-1]
function windows(d) { return { P: Math.floor(d.preWeeks * 7 / PERIOD), Q: Math.ceil(d.weeks * 7 / PERIOD) }; }
const bucket = (day, start) => Math.floor((day - start) / PERIOD);
function scope(rows, spec) { const chs = channelList(spec.channel); return rows.filter((r) => r.sku === spec.sku && (!chs.length || chs.includes(r.channel))); }
// per unit, per period: { unit: { period: sum } }
function sums(rows, unitKey, units, start, b1, b2, field = 'qty') {
  const s = {}; units.forEach((u) => { s[u] = {}; });
  rows.forEach((r) => { const u = r[unitKey]; if (!s[u]) return; const b = bucket(r.day, start); if (b < b1 || b > b2) return; s[u][b] = (s[u][b] || 0) + (Number(r[field]) || 0); });
  return s;
}
function blackout(spec) {
  const out = new Set();
  (spec.blackout || []).forEach(([a, b]) => { for (let x = bucket(a, spec.startDay); x <= bucket(b, spec.startDay); x++) if (x < 0) out.add(x); });
  return out;
}
// promotions on the same product in an overlapping channel, plus four weeks after
function promoWindows(campaigns, spec) {
  const chs = channelList(spec.channel);
  return campaigns.filter((c) => c.sku === spec.sku && (!chs.length || !channelList(c.channels).length || channelList(c.channels).some((x) => chs.includes(x))))
    .map((c) => [c.start_day, c.end_day + 28, c.promo_id]);
}
// a distributor with no lines at all in a period in which it normally reports
function gaps(rows, units, unitKey, start, b1, b2) {
  const seen = {}, distOf = {}, set = new Set(units);
  rows.forEach((r) => {
    if (!r.distributor) return;
    if (set.has(r[unitKey])) distOf[r[unitKey]] = r.distributor;
    const b = bucket(r.day, start); if (b < b1 || b > b2) return;
    (seen[r.distributor] = seen[r.distributor] || new Set()).add(b);
  });
  const n = b2 - b1 + 1, holes = {};
  Object.entries(seen).forEach(([dist, s]) => { if (s.size >= n / 2) { const h = range(b1, b2).filter((b) => !s.has(b)); if (h.length) holes[dist] = h; } });
  const miss = {}; units.forEach((u) => { if (holes[distOf[u]]) miss[u] = new Set(holes[distOf[u]]); });
  return { miss, holes: Object.entries(holes).map(([distributor, h]) => ({ distributor, periods: h.length })) };
}
const pairsOf = (units) => { const p = {}; units.forEach((u) => { (p[u.pair] = p[u.pair] || {})[u.group] = u.id; }); return Object.values(p).filter((x) => x.test && x.control); };
const avg = (s, u, list) => list.reduce((a, b) => a + (s[u][b] || 0), 0) / (list.length || 1);
function pairDiffs(s, pairs, before, after, miss = {}) {
  return pairs.map((p) => {
    const gone = (b) => (miss[p.test] && miss[p.test].has(b)) || (miss[p.control] && miss[p.control].has(b));
    const bf = before.filter((b) => !gone(b)), af = after.filter((b) => !gone(b));
    const L = (u) => Math.log((avg(s, u, af) + 1) / (avg(s, u, bf) + 1));
    return { test: p.test, control: p.control, d: L(p.test) - L(p.control) };
  });
}
function summarise(ds) {
  const v = ds.map((x) => x.d); const m = mean(v), se = Math.sqrt(variance(v) / v.length), t = tq(v.length - 1);
  return { lift: Math.exp(m) - 1, low: Math.exp(m - t * se) - 1, high: Math.exp(m + t * se) - 1, pairs: v.length, sdPair: Math.sqrt(variance(v)) };
}

function design(rows, spec) {
  const unitKey = spec.unit === 'region' ? 'region' : 'customer_id';
  const d0 = { preWeeks: Number(spec.preWeeks) || 26, weeks: Number(spec.weeks) || 8 };
  const { P, Q } = windows(d0);
  const scoped = scope(rows, spec);
  const all = [...new Set(scoped.map((r) => r[unitKey]).filter(Boolean))].sort();
  const skip = blackout(spec), preList = range(-P, -1, skip);
  const pre = sums(scoped, unitKey, all, spec.startDay, -P, -1);
  const gp = gaps(rows, all, unitKey, spec.startDay, -P, -1);
  const known = (u) => preList.filter((b) => !(gp.miss[u] && gp.miss[u].has(b)));
  const regular = (u) => known(u).filter((b) => pre[u][b] > 0).length >= Math.ceil(known(u).length * 0.75);
  const current = (u) => known(u).slice(-2).every((b) => pre[u][b] > 0);
  const active = all.filter((u) => known(u).length && regular(u) && current(u));
  const vol = Object.fromEntries(active.map((u) => [u, avg(pre, u, known(u)) / (PERIOD / 7)])); // per week
  const ranked = active.slice().sort((a, b) => vol[b] - vol[a] || String(a).localeCompare(String(b)));
  const R = rng(spec.seed);
  const units = [], test = [], control = [];
  const excluded = all.filter((u) => !active.includes(u)).map((u) => ({ id: u, reason: !known(u).length || !regular(u) ? 'فروش منظم در دوره پیش از آزمون ندارد' : 'در یک ماه آخر پیش از آزمون خرید نداشته است' }));
  for (let i = 0; i + 1 < ranked.length; i += 2) {
    const a = ranked[i], b = ranked[i + 1];
    const [t, c] = R() < 0.5 ? [a, b] : [b, a];
    test.push(t); control.push(c);
    units.push({ id: t, group: 'test', pair: i / 2 + 1, volume: vol[t] }, { id: c, group: 'control', pair: i / 2 + 1, volume: vol[c] });
  }
  if (ranked.length % 2) excluded.push({ id: ranked[ranked.length - 1], reason: 'بدون جفت هم‌اندازه' });
  const tot = (members) => preList.map((b) => members.reduce((a, u) => a + (pre[u][b] || 0), 0));
  // placebo read-outs: every split of the pre-period into an earlier and a later part
  const splits = [];
  if (test.length >= 2) for (let k = 2; k <= preList.length - 2; k++) splits.push(variance(pairDiffs(pre, pairsOf(units), preList.slice(0, k), preList.slice(k), gp.miss).map((x) => x.d)));
  const sd = Math.sqrt(mean(splits));
  const mdeLog = (tq(Math.max(1, test.length - 1)) + POWER_Z) * sd / Math.sqrt(Math.max(1, test.length));
  const issues = [];
  if (test.length < 4) issues.push('کمتر از چهار جفت واحد؛ برآورد خطا قابل اتکا نیست');
  if (preList.length < 4) issues.push('دوره پیش از آزمون، پس از کنار گذاشتن دوره‌های پروموشن، کمتر از چهار دوره دارد');
  return {
    unit: spec.unit === 'region' ? 'region' : 'store', unitKey, sku: spec.sku, channel: channelList(spec.channel).join('؛'),
    startDay: spec.startDay, endDay: spec.startDay + d0.weeks * 7 - 1, weeks: d0.weeks, preWeeks: d0.preWeeks, periodDays: PERIOD,
    seed: String(spec.seed), blackout: (spec.blackout || []).map((x) => x.slice()), skippedPeriods: P - preList.length, dataGaps: gp.holes,
    units, test, control, excluded,
    balance: { testVolume: mean(test.map((u) => vol[u])), controlVolume: mean(control.map((u) => vol[u])), corr: corr(tot(test), tot(control)), sdPair: sd, prePeriods: preList.length, testPeriods: Q },
    mde: Math.exp(mdeLog) - 1, issues, ok: issues.length === 0,
  };
}

function readout(rows, d) {
  const { P, Q } = windows(d);
  const scoped = scope(rows, d);
  const last = scoped.reduce((m, r) => Math.max(m, r.day), -Infinity);
  const observedDays = Math.max(0, Math.min(d.endDay, last) - d.startDay + 1);
  const res = { observedWeeks: Math.floor(observedDays / 7), weeks: d.weeks };
  if (last < d.endDay) return { ...res, status: observedDays > 0 ? 'running' : 'waiting' };
  const members = [...d.test, ...d.control];
  const gp = gaps(rows, members, d.unitKey, d.startDay, -P, Q - 1);
  const before = range(-P, -1, blackout(d)), after = range(0, Q - 1);
  const calc = (field) => {
    const s = sums(scoped, d.unitKey, members, d.startDay, -P, Q - 1, field);
    const per = (b) => ({ period: b, t: d.test.reduce((a, u) => a + (s[u][b] || 0), 0), c: d.control.reduce((a, u) => a + (s[u][b] || 0), 0) });
    return { ...summarise(pairDiffs(s, pairsOf(d.units), before, after, gp.miss)), prePeriods: before.length, testPeriods: after.length, series: { pre: before.map(per), post: after.map(per) } };
  };
  const primary = calc('qty');
  const guardrail = scoped.some((r) => r.net !== undefined && r.net !== null) ? calc('net') : null;
  const verdict = primary.low > 0 ? 'positive' : primary.high < 0 ? 'negative' : 'inconclusive';
  return { ...res, status: 'complete', primary, guardrail, verdict, dataGaps: gp.holes };
}

module.exports = { promoWindows, design, readout, rng, channelList, tq, PERIOD };
