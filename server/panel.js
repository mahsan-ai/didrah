'use strict';
// Periodic sales tables in "long" form: one row per period × product × channel
// (or any other text dimensions), with numeric measures. This is the shape most
// finance exports have, and the shape of the official course data.
//
// Nothing here is specific to one company. Column roles come from header words
// (units / revenue / price / period, in English or Persian), money units from
// header tokens (million, thousand, toman, rial, EUR, …). Then rules:
//   - a revenue column without a money unit cannot support money claims;
//   - revenue is checked against units × realized price, row by row; rows that
//     disagree are listed with the factor they are off by, never repaired
//     silently; a person chooses: recompute from units × price, exclude, or
//     keep as reported. Until then, revenue metrics are withheld;
//   - missing periods inside the range are reported as gaps.
// Metrics are named so findings can cite them: {m:E-13.units.h1.1405}.

const parseCsv = (t) => require('./ingest').parseCsv(t); // lazy: ingest requires this module

const FA_DIG = (s) => String(s).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const fa = (x) => String(x).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const num = (n) => fa(Math.round(n).toLocaleString('en-US')).replace(/,/g, '٬');
const num1 = (n) => { const d = Math.abs(n) < 10 ? 2 : 1; return fa((Math.round(n * 10 ** d) / 10 ** d).toLocaleString('en-US', { maximumFractionDigits: d })).replace(/,/g, '٬'); };
const pct = (x) => (x >= 0 ? '+' : '−') + fa(Math.abs(Math.round(x * 1000) / 10).toString()) + '٪';
const TOL = 0.01; // revenue may differ from units × price by rounding; 1 % is far above the rounding seen in practice

// ---- money units from header text
// tokens are matched between non-letters, so snake_case headers work (net_sales_thousand_eur)
const T = (w) => new RegExp(`(?<![a-z])(?:${w})(?![a-z])`, 'i');
const CODE = (w) => new RegExp(`(?<![a-z])(?:${w})\\s*\\)?$`, 'i'); // a currency code ends the header: price_eur, sales (USD)
const SCALE = [[/billion|میلیارد/i, 1e9, 'میلیارد'], [/million|میلیون/i, 1e6, 'میلیون'], [/thousand|هزار/i, 1e3, 'هزار'], [T('bn'), 1e9, 'میلیارد'], [T('mn|m'), 1e6, 'میلیون'], [T('k'), 1e3, 'هزار']];
const CUR = [[/toman|تومان/i, 'IRT', 'تومان', 10], [/rial|ریال|irr/i, 'IRR', 'ریال', 1], [/euro|یورو|€/i, 'EUR', 'یورو', 1], [CODE('eur'), 'EUR', 'یورو', 1], [/dollar|دلار|\$/i, 'USD', 'دلار', 1], [CODE('usd'), 'USD', 'دلار', 1], [/pound|پوند|£/i, 'GBP', 'پوند', 1], [CODE('gbp'), 'GBP', 'پوند', 1], [CODE('aed'), 'AED', 'درهم', 1], [/درهم/, 'AED', 'درهم', 1], [CODE('try'), 'TRY', 'لیر', 1], [/لیر/, 'TRY', 'لیر', 1]];
function moneyUnit(header) {
  const h = String(header);
  const c = CUR.find(([r]) => r.test(h)); if (!c) return null;
  const s = SCALE.find(([r]) => r.test(h));
  // base: the smallest unit of the currency family (rial for toman, so the two compare)
  return { currency: c[1] === 'IRT' ? 'IRR' : c[1], scale: (s ? s[1] : 1) * c[3], label: `${s ? s[2] + ' ' : ''}${c[2]}` };
}

// ---- column roles
const ROLE = {
  period: /^(month|period|date|ماه|دوره|تاریخ)/i,
  units: /^(units?|qty|quantity|volume|تعداد|مقدار)/i,
  revenue: /(revenue|sales|net_?sales|turnover|فروش|مبلغ|درآمد)/i,
  realized: /(realized|realised|avg|average|net).*price|قیمت.*(پس از|واقعی|میانگین)|میانگین.*قیمت/i,
  list: /(list|catalog|gross).*price|قیمت.*فهرست/i,
};
function parsePeriod(v) {
  const m = FA_DIG(String(v).trim()).match(/^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/);
  if (!m) return null; const y = +m[1], mo = +m[2]; if (mo < 1 || mo > 12) return null;
  return { y, m: mo, key: `${y}-${String(mo).padStart(2, '0')}`, idx: y * 12 + (mo - 1), cal: y < 1700 ? 'jalali' : 'gregorian' };
}
const isNum = (v) => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(FA_DIG(v).replace(/,/g, '')));
const toNum = (v) => Number(FA_DIG(v).replace(/,/g, ''));

function read(text) {
  const rows = parseCsv(String(text).replace(/^﻿/, '').split(/\r?\n/).filter((l) => !l.startsWith('#')).join('\n')).filter((r) => r.some((c) => String(c).trim()));
  if (rows.length < 3) return null;
  const H = rows[0].map((h) => String(h).replace(/^﻿/, '').trim());
  const body = rows.slice(1).map((r) => Object.fromEntries(H.map((h, i) => [h, String(r[i] ?? '').trim()])));
  const pcol = H.find((h) => ROLE.period.test(h) && body.every((r) => parsePeriod(r[h]))) || H.find((h) => body.every((r) => parsePeriod(r[h])));
  if (!pcol) return null;
  const numeric = H.filter((h) => h !== pcol && body.filter((r) => r[h] !== '').every((r) => isNum(r[h])) && body.some((r) => r[h] !== ''));
  const units = numeric.find((h) => ROLE.units.test(h));
  const price = numeric.filter((h) => /price|قیمت/i.test(h) && moneyUnit(h)); // a price index has no currency: it is an indicator
  const revenue = numeric.find((h) => ROLE.revenue.test(h) && !price.includes(h) && h !== units);
  if (!units && !revenue) return null; // not a sales table (e.g. ratings by date)
  const dims = H.filter((h) => h !== pcol && !numeric.includes(h));
  // daily dates are not periods of a sales table
  if (body.some((r) => (FA_DIG(r[pcol]).match(/\d+/g) || []).length > 2)) return null;
  return { H, body, pcol, units, revenue, realized: price.find((h) => ROLE.realized.test(h)) || null, list: price.find((h) => ROLE.list.test(h)) || null,
    dims, indicators: numeric.filter((h) => ![units, revenue, ...price].includes(h)) };
}
const isPanel = (text) => !!read(text);

// ---- analysis
function analyze(text) {
  const t = read(text); if (!t) return null;
  const revUnit = t.revenue ? moneyUnit(t.revenue) : null;
  const priceUnit = t.realized ? moneyUnit(t.realized) : null;
  const rows = t.body.map((r, i) => ({ line: i + 2, p: parsePeriod(r[t.pcol]), dims: Object.fromEntries(t.dims.map((d) => [d, r[d]])),
    units: t.units ? toNum(r[t.units]) : null, rev: t.revenue ? toNum(r[t.revenue]) : null, price: t.realized ? toNum(r[t.realized]) : null,
    ind: Object.fromEntries(t.indicators.map((k) => [k, r[k] === '' ? null : toNum(r[k])])) }));
  const periods = [...new Set(rows.map((r) => r.p.idx))].sort((a, b) => a - b);
  const keyOf = Object.fromEntries(rows.map((r) => [r.p.idx, r.p.key]));
  const span = []; for (let i = periods[0]; i <= periods[periods.length - 1]; i++) span.push(i);
  const missing = span.filter((i) => !periods.includes(i)).map((i) => `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
  // revenue vs units × realized price
  let check = null;
  if (t.units && t.revenue && t.realized && revUnit && priceUnit) {
    const k = priceUnit.scale / revUnit.scale;
    const bad = rows.map((r) => { const calc = r.units * r.price * k; return { r, calc, ratio: calc ? r.rev / calc : null }; })
      .filter((x) => x.ratio !== null && Math.abs(x.ratio - 1) > TOL);
    const near = (x, f) => Math.abs(x / f - 1) < 0.05;
    const factor = bad.length && [1000, 0.001, 10, 0.1, 100, 0.01].find((f) => bad.every((b) => near(b.ratio, f))) || null;
    check = { tolerance: TOL, rows: rows.length, bad: bad.map((b) => ({ line: b.r.line, period: b.r.p.key, dims: b.r.dims, reported: b.r.rev, computed: Math.round(b.calc * 10) / 10, ratio: Math.round(b.ratio * 1000) / 1000 })), factor,
      maxRounding: Math.max(0, ...rows.filter((r) => !bad.some((b) => b.r === r)).map((r) => Math.abs(r.rev / (r.units * r.price * k) - 1))),
      // every row as [computed, reported] for the scatter view; a bad row is marked 1
      points: rows.filter((r) => r.units * r.price * k > 0 && r.rev > 0).slice(0, 600).map((r) => { const c = r.units * r.price * k; return [Math.round(c * 10) / 10, r.rev, Math.abs(r.rev / c - 1) > TOL ? 1 : 0]; }) };
  }
  return { columns: { period: t.pcol, units: t.units, revenue: t.revenue, realized: t.realized, list: t.list, dims: t.dims, indicators: t.indicators },
    revUnit, priceUnit, rows, periods, keyOf, missing, check, calendar: rows[0].p.cal,
    dimValues: Object.fromEntries(t.dims.map((d) => [d, [...new Set(rows.map((r) => r.dims[d]))]])) };
}

// apply a person's choice for inconsistent rows: recompute | exclude | as_is
function revenueRows(a, choice) {
  if (!a.check || !a.check.bad.length) return a.rows.map((r) => ({ ...r, revUse: r.rev }));
  const badLines = new Set(a.check.bad.map((b) => b.line)); const k = a.priceUnit.scale / a.revUnit.scale;
  return a.rows.map((r) => !badLines.has(r.line) ? { ...r, revUse: r.rev } : choice === 'recompute' ? { ...r, revUse: r.units * r.price * k } : choice === 'exclude' ? { ...r, revUse: null } : choice === 'as_is' ? { ...r, revUse: r.rev } : { ...r, revUse: undefined });
}

const MONTHS_FA = { jalali: ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'], gregorian: ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'] };
const monthName = (idx, cal) => `${MONTHS_FA[cal][idx % 12]} ${fa(Math.floor(idx / 12))}`;

// metrics; `resolution` is the person's choice for inconsistent rows (or null)
function metrics(e, a, resolution) {
  if (!a) return [];
  const L = e.label, out = [], cal = a.calendar;
  const choice = a.check && a.check.bad.length ? (resolution && resolution.choice) || null : 'none';
  const rr = revenueRows(a, choice);
  const revOk = !!a.revUnit && choice !== null && a.columns.revenue;
  const sum = (field, f) => rr.filter(f).reduce((s, r) => s + (field === 'rev' ? (r.revUse ?? 0) : r.units || 0), 0);
  const inP = (list) => (r) => list.includes(r.p.idx);
  const add = (id, label, value, text, formula, extra = {}) => out.push({ id: `${L}.${id}`, evidence: e.id, basis: 'behavioral', label, value, text, formula, ...extra });
  const unitTxt = (f) => f === 'rev' ? a.revUnit.label : 'عدد';
  const measures = [...(a.columns.units ? ['units'] : []), ...(revOk ? ['rev'] : [])];
  const MF = { units: 'تعداد فروش', rev: 'فروش خالص' };
  const last = a.periods[a.periods.length - 1], first = a.periods[0];
  const has = (list) => list.every((i) => a.periods.includes(i));
  const range = (x, y) => { const o = []; for (let i = x; i <= y; i++) o.push(i); return o; };
  add('periods', 'دوره‌های جدول', a.periods.length, `${fa(a.periods.length)} ماه، ${monthName(first, cal)} تا ${monthName(last, cal)}`, `ماه‌های متمایز ستون ${a.columns.period}`);
  // growth windows
  const windows = [];
  const lastYear = Math.floor(last / 12);
  for (let y = lastYear; y > lastYear - 3; y--) {
    const h1 = range(y * 12, y * 12 + 5), h1p = h1.map((i) => i - 12);
    if (has(h1) && has(h1p)) windows.push({ id: `h1.${y}`, now: h1, prev: h1p, label: `نیمه اول ${fa(y)} نسبت به نیمه اول ${fa(y - 1)}` });
    const yr = range(y * 12, y * 12 + 11), yrp = yr.map((i) => i - 12);
    if (has(yr) && has(yrp)) windows.push({ id: `year.${y}`, now: yr, prev: yrp, label: `سال ${fa(y)} نسبت به ${fa(y - 1)}` });
  }
  const l12 = range(last - 11, last), p12 = l12.map((i) => i - 12);
  if (has(l12) && has(p12)) windows.push({ id: 'l12', now: l12, prev: p12, label: `دوازده ماه اخیر نسبت به دوازده ماه قبل` });
  if (has([last, last - 12])) windows.push({ id: `yoy.${a.keyOf[last]}`, now: [last], prev: [last - 12], label: `${monthName(last, cal)} نسبت به ${monthName(last - 12, cal)}` });
  for (const w of windows) for (const f of measures) {
    const now = sum(f, inP(w.now)), prev = sum(f, inP(w.prev)); if (!prev) continue;
    add(`${f}.${w.id}`, `رشد ${MF[f]}، ${w.label}`, (now / prev - 1) * 100, pct(now / prev - 1), `جمع ${f === 'rev' ? a.columns.revenue : a.columns.units} در ${fa(w.now.length)} ماه ÷ همان ${fa(w.prev.length)} ماه سال قبل − ۱${f === 'rev' && choice !== 'none' ? ` • ردیف‌های ناسازگار: ${CHOICE_FA[choice]}` : ''}`);
    add(`${f}.${w.id}.now`, `${MF[f]} ${w.label.split(' نسبت')[0]}`, now, `${num(now)} ${unitTxt(f)}`, `جمع ${fa(w.now.length)} ماه`);
  }
  // by dimension (latest H1 window, else last 12)
  const main = windows.find((w) => w.id.startsWith('h1.')) || windows.find((w) => w.id === 'l12');
  for (const d of a.columns.dims) for (const v of a.dimValues[d]) {
    if (a.dimValues[d].length > 15) break;
    const fv = (r) => r.dims[d] === v;
    if (main) for (const f of measures) {
      const now = sum(f, (r) => fv(r) && main.now.includes(r.p.idx)), prev = sum(f, (r) => fv(r) && main.prev.includes(r.p.idx));
      if (prev) add(`${f}.${main.id}.${d}.${v}`, `رشد ${MF[f]} «${v}»، ${main.label}`, (now / prev - 1) * 100, pct(now / prev - 1), `فقط ردیف‌های ${d} = ${v}`);
    }
    if (revOk && has(l12)) { const s = sum('rev', (r) => fv(r) && l12.includes(r.p.idx)), all = sum('rev', (r) => l12.includes(r.p.idx)); if (all) add(`rev.share12.${d}.${v}`, `سهم «${v}» از فروش خالص دوازده ماه اخیر`, s / all * 100, fa(Math.round(s / all * 1000) / 10) + '٪', `جمع ${d} = ${v} ÷ جمع کل، ${fa(12)} ماه`); }
  }
  // indicators: weighted by units where it makes sense, first / twelve months ago / last; per value of the smallest dimension
  const small = a.columns.dims.slice().sort((x, y) => a.dimValues[x].length - a.dimValues[y].length)[0];
  for (const k of a.columns.indicators) {
    const at = (idx, f) => { const rs = a.rows.filter((r) => r.p.idx === idx && f(r) && r.ind[k] !== null); const w = rs.reduce((s, r) => s + (r.units || 1), 0); return rs.length ? rs.reduce((s, r) => s + r.ind[k] * (r.units || 1), 0) / w : null; };
    const groups = [['all', 'همه', () => true], ...(small ? a.dimValues[small].map((v) => [`${small}.${v}`, v, (r) => r.dims[small] === v]) : [])];
    for (const [gid, gl, f] of groups) {
      const pts = [['first', first], ['ago12', last - 12], ['last', last]].map(([n, i]) => [n, i, at(i, f)]).filter(([, , v]) => v !== null);
      if (pts.length < 2) continue;
      const u = /pct|percent|درصد/i.test(k) ? '٪' : '';
      pts.forEach(([n, i, v]) => add(`ind.${k}.${gid}.${n}`, `${indName(k)}${gid === 'all' ? '' : ' • ' + gl}، ${monthName(i, cal)}`, v, num1(v) + u, `میانگین ستون ${k} در ${monthName(i, cal)}${gid === 'all' ? '' : ' برای ' + gl}، وزن‌دهی با تعداد فروش`));
    }
  }
  if (a.check) add('check.bad', 'ردیف‌هایی که فروش با «تعداد × قیمت» نمی‌خواند', a.check.bad.length, `${fa(a.check.bad.length)} از ${fa(a.check.rows)} ردیف`, `|فروش گزارش‌شده ÷ (تعداد × قیمت پس از تخفیف) − ۱| > ${fa(TOL * 100)}٪`);
  return out;
}
// readable names for common indicator columns; anything else keeps its own name
const IND_FA = [[/repeat/i, 'نرخ خرید مجدد'], [/distribution/i, 'پوشش توزیع عددی'], [/discount|promo/i, 'میانگین درصد تخفیف'], [/price_?index/i, 'شاخص قیمت نسبت به دسته'], [/shelf_?share/i, 'سهم قفسه'], [/share/i, 'سهم'], [/rating|score/i, 'امتیاز']];
const indName = (k) => (IND_FA.find(([r]) => r.test(k)) || [null, k])[1];
const CHOICE_FA = { recompute: 'از تعداد × قیمت بازسازی شد', exclude: 'کنار گذاشته شد', as_is: 'همان رقم گزارش‌شده نگه داشته شد', none: '' };

// summary for the evidence card and the sufficiency checklist
function summary(a) {
  if (!a) return null;
  return { rows: a.rows.length, periods: a.periods.length, from: a.keyOf[a.periods[0]], to: a.keyOf[a.periods[a.periods.length - 1]], calendar: a.calendar,
    columns: a.columns, revenueUnit: a.revUnit ? a.revUnit.label : null, priceUnit: a.priceUnit ? a.priceUnit.label : null, missing: a.missing,
    check: a.check ? { rows: a.check.rows, bad: a.check.bad.length, factor: a.check.factor, sample: a.check.bad.slice(0, 20), maxRounding: a.check.maxRounding, points: a.check.points } : null,
    dims: Object.fromEntries(Object.entries(a.dimValues).map(([k, v]) => [k, v.length])) };
}
// issues a person must look at (shown in sufficiency)
function issues(s) {
  const out = [];
  if (!s) return out;
  if (s.columns.revenue && !s.revenueUnit) out.push({ id: 'unit', text: `ستون «${s.columns.revenue}» واحد پول ندارد؛ هیچ ادعای ریالی از آن ساخته نمی‌شود` });
  if (s.missing.length) out.push({ id: 'gap', text: `ماه‌های بدون داده در میان دوره: ${s.missing.map(fa).join('، ')}` });
  if (s.check && s.check.bad) out.push({ id: 'check', text: `${fa(s.check.bad)} ردیف با «تعداد × قیمت» نمی‌خواند${s.check.factor ? `؛ همه حدود ${fa(s.check.factor)} برابر` : ''}`, decision: true });
  return out;
}

module.exports = { read, isPanel, analyze, metrics, summary, issues, moneyUnit, parsePeriod, revenueRows, CHOICE_FA };
