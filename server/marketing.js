'use strict';
// Marketing spend: ad platform exports, offline spend, the budget plan, and the
// money claims made in documents. No platform is assumed; column roles come
// from header words (Amount spent, Cost, Spend, Impressions, Clicks, Results,
// Conversions, Purchases, Conversion value, …) and the currency from the header
// ("Amount spent (EUR)") or a currency column ("Currency code").
//
// Rules:
//   - conversions and conversion value are what the platform reports: shown as
//     the platform's claim, never as sales. A platform counts a buyer who saw an
//     ad, whether or not the ad changed anything;
//   - the only measure of what spend added is a comparison: a completed
//     hold-back test (ads paused in matched regions), read by experiments.js;
//   - spend in different currencies is never summed;
//   - a forecast in a document ("this campaign will lift sales 40 %") is a claim
//     without a calculation, and is labelled so.

const FA_DIG = (s) => String(s).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
const fa = (x) => String(x).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const num = (n) => fa(Math.round(n).toLocaleString('en-US')).replace(/,/g, '٬');
const dec = (n, d = 2) => fa((Math.round(n * 10 ** d) / 10 ** d).toFixed(d));
const pc = (x, d = 0) => fa((Math.round(x * 100 * 10 ** d) / 10 ** d).toString()) + '٪';
const sg = (x) => (x >= 0 ? '+' : '−') + fa(Math.abs(Math.round(x * 1000) / 10).toString()) + '٪';
const parseCsv = (t) => require('./ingest').parseCsv(t);
const moneyUnit = (h) => require('./panel').moneyUnit(h);
const CODES = { EUR: ['یورو', 'EUR'], USD: ['دلار', 'USD'], GBP: ['پوند', 'GBP'], IRR: ['ریال', 'IRR'], IRT: ['تومان', 'IRR'], TRY: ['لیر', 'TRY'], AED: ['درهم', 'AED'] };

const ROLES = [
  ['date', /^(day|date|reporting[ _]?starts|week|month|تاریخ|روز)$/i],
  ['campaign', /^(campaign([ _]?name)?|کمپین|نام کمپین)$/i],
  ['channel', /^(platform|channel|network|media|کانال|رسانه|پلتفرم)$/i],
  ['region', /^(region|city|location|geo|dma|منطقه|شهر)$/i],
  ['spend', /^(amount[ _]?spent|spend|cost|هزینه|مبلغ هزینه)/i],
  ['currency', /^(currency([ _]?code)?|واحد پول)$/i],
  ['impressions', /^(impressions?|نمایش)$/i],
  ['clicks', /^(link[ _]?clicks?|clicks?|کلیک)$/i],
  ['results', /^(results?|conversions?|purchases?|leads?|نتیجه|تبدیل|خرید)$/i],
  ['value', /(conv(ersion)?\.?[ _]?value|purchase[ _]?(conversion[ _]?)?value|revenue|ارزش تبدیل)/i],
  ['planned', /^(planned|plan|budget|بودجه|برنامه)/i],
];
const isNum = (v) => v !== '' && v !== undefined && Number.isFinite(Number(FA_DIG(v).replace(/,/g, '')));
const toNum = (v) => (isNum(v) ? Number(FA_DIG(v).replace(/,/g, '')) : null);
function dayOf(v) {
  const s = FA_DIG(String(v || '')).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?/);
  if (m) { const y = +m[1]; if (y < 1700) { const p = require('./calendar').parse(`${m[1]}/${m[2]}/${m[3] || 1}`); return p ? p.day : null; } return Date.UTC(y, m[2] - 1, +(m[3] || 1)) / 864e5; }
  m = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/); if (m) return Date.UTC(+m[3], +m[1] - 1, +m[2]) / 864e5;
  return null;
}
const iso = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
const monthOf = (d) => iso(d).slice(0, 7);
function guessChannel(name, H) {
  const n = (String(name) + ' ' + H.join(' ')).toLowerCase();
  return /meta|facebook|instagram|amount spent/.test(n) ? 'Meta' : /google|conv\. value|currency code/.test(n) ? 'Google Ads' : /tiktok/.test(n) ? 'TikTok' : /linkedin/.test(n) ? 'LinkedIn' : 'نامشخص';
}

function read(text, name = '') {
  const rows = parseCsv(String(text).replace(/^﻿/, '')).filter((r) => r.some((c) => String(c).trim()));
  if (rows.length < 2) return null;
  const H = rows[0].map((h) => String(h).trim());
  const role = {}; H.forEach((h) => { const r = ROLES.find(([, re]) => re.test(h)); if (r && !role[r[0]]) role[r[0]] = h; });
  const body = rows.slice(1).map((r) => Object.fromEntries(H.map((h, i) => [h, String(r[i] ?? '').trim()])));
  const unitOf = (col, r) => { const u = moneyUnit(col); if (u) return u; if (role.currency && r) { const c = CODES[String(r[role.currency]).toUpperCase()]; if (c) return { currency: c[1], scale: 1, label: c[0] }; } return null; };
  // budget plan: a planned amount per channel (optionally per month), no spend
  if (role.planned && role.channel && !role.spend) {
    const unit = unitOf(role.planned, body[0]);
    return { kind: 'budget', unit, columns: role, rows: body.map((r) => ({ channel: r[role.channel], month: role.date && dayOf(r[role.date]) !== null ? monthOf(dayOf(r[role.date])) : '', planned: toNum(r[role.planned]) })).filter((r) => r.planned !== null) };
  }
  if (!role.spend || !role.date || !(role.impressions || role.clicks || role.results)) return null;
  if (!body.every((r) => dayOf(r[role.date]) !== null)) return null;
  const units = [...new Set(body.map((r) => JSON.stringify(unitOf(role.spend, r))))].map((x) => JSON.parse(x));
  const channel = guessChannel(name, H);
  return { kind: 'ads', unit: units.length === 1 ? units[0] : null, mixedCurrency: units.length > 1, columns: role,
    rows: body.map((r) => ({ day: dayOf(r[role.date]), channel: role.channel ? r[role.channel] : channel, campaign: role.campaign ? r[role.campaign] : '—', region: role.region ? r[role.region] : '',
      spend: toNum(r[role.spend]) || 0, impressions: toNum(r[role.impressions]), clicks: toNum(r[role.clicks]), results: toNum(r[role.results]), value: toNum(r[role.value]) })) };
}
const isMarketing = (text, name) => !!read(text, name);
function summary(r) {
  if (r.kind === 'budget') return { kind: 'budget', rows: r.rows.length, channels: [...new Set(r.rows.map((x) => x.channel))], unit: r.unit ? r.unit.label : null, total: r.rows.reduce((a, x) => a + x.planned, 0) };
  const days = r.rows.map((x) => x.day);
  return { kind: 'ads', rows: r.rows.length, channels: [...new Set(r.rows.map((x) => x.channel))], campaigns: [...new Set(r.rows.map((x) => x.campaign))].length, from: iso(Math.min(...days)), to: iso(Math.max(...days)), unit: r.unit ? r.unit.label : null, mixedCurrency: r.mixedCurrency, spend: r.rows.reduce((a, x) => a + x.spend, 0), hasRegion: r.rows.some((x) => x.region) };
}

// ---- document money claims: budget, proposal cost, budget shares, forecasts
const CLAIM = { budget: /budget(?!_share)|بودجه کل/i, proposal: /proposal_cost|proposal/i, share: /budget_share|share_/i, forecast: /uplift|forecast/i };
function budgetCheck(claims) {
  const by = (re) => claims.filter((c) => re.test(c.key));
  const budget = by(CLAIM.budget)[0], proposals = by(CLAIM.proposal), shares = by(CLAIM.share), forecasts = by(CLAIM.forecast);
  if (!budget && !proposals.length && !forecasts.length) return null;
  const sameUnit = (a, b) => a && b && String(a.unit).trim() === String(b.unit).trim();
  return { budget, proposals: proposals.map((p) => ({ ...p, share: sameUnit(p, budget) && budget.value ? p.value / budget.value : null, unitMismatch: !!budget && !sameUnit(p, budget) })), shares, forecasts };
}

// ---- analysis
function analyze(items, claims = [], experiments = []) {
  const ads = items.filter((i) => i.kind === 'ads'), plans = items.filter((i) => i.kind === 'budget');
  const units = [...new Set([...ads, ...plans].map((i) => i.unit && i.unit.currency).filter(Boolean))];
  const currencyOk = units.length <= 1 && !ads.some((i) => i.mixedCurrency || !i.unit);
  const rows = ads.flatMap((i) => i.rows);
  const unitLabel = (ads[0] && ads[0].unit && ads[0].unit.label) || (plans[0] && plans[0].unit && plans[0].unit.label) || '';
  const sum = (rs, k) => rs.reduce((a, r) => a + (r[k] || 0), 0);
  const has = (rs, k) => rs.some((r) => r[k] !== null && r[k] !== undefined);
  const group = (key) => [...new Set(rows.map((r) => r[key]))].map((v) => { const g = rows.filter((r) => r[key] === v); const s = sum(g, 'spend');
    return { value: v, channel: g[0].channel, spend: s, impressions: has(g, 'impressions') ? sum(g, 'impressions') : null, clicks: has(g, 'clicks') ? sum(g, 'clicks') : null, results: has(g, 'results') ? sum(g, 'results') : null, claimedValue: has(g, 'value') ? sum(g, 'value') : null,
      cpm: has(g, 'impressions') && sum(g, 'impressions') ? s / sum(g, 'impressions') * 1000 : null, cpc: has(g, 'clicks') && sum(g, 'clicks') ? s / sum(g, 'clicks') : null, cpr: has(g, 'results') && sum(g, 'results') ? s / sum(g, 'results') : null, roas: has(g, 'value') && s ? sum(g, 'value') / s : null }; }).sort((a, b) => b.spend - a.spend);
  const channels = rows.length ? group('channel') : [], campaigns = rows.length ? group('campaign') : [];
  const total = sum(rows, 'spend');
  // plan vs actual, over the months both cover
  let plan = null;
  if (plans.length && currencyOk) {
    const P = plans.flatMap((i) => i.rows); const months = [...new Set(P.map((r) => r.month).filter(Boolean))];
    const inMonths = (r) => !months.length || months.includes(monthOf(r.day));
    const chs = [...new Set([...P.map((r) => r.channel), ...channels.map((c) => c.value)])];
    plan = { months, lines: chs.map((ch) => { const planned = P.filter((r) => r.channel === ch).reduce((a, r) => a + r.planned, 0); const actual = rows.filter((r) => r.channel === ch && inMonths(r)).reduce((a, r) => a + r.spend, 0); const hasData = rows.some((r) => r.channel === ch);
      return { channel: ch, planned, actual: hasData ? actual : null, diff: hasData && planned ? actual / planned - 1 : null }; }) };
    // totals only over channels that have spend data; a planned line with no data is reported, not counted as zero
    const known = plan.lines.filter((l) => l.actual !== null); plan.planned = known.reduce((a, l) => a + l.planned, 0); plan.actual = known.reduce((a, l) => a + l.actual, 0);
  }
  // completed hold-back tests: what pausing a channel did, next to what the channel claimed
  const holdbacks = experiments.filter((x) => x.holdback && x.readout && x.readout.status === 'complete').map((x) => {
    const d = x.design; const inTest = (r) => d.test.includes(r.region) && r.day >= d.startDay - d.preWeeks * 7 && r.day < d.startDay && r.channel === x.holdback;
    const claimedPre = sum(rows.filter(inTest), 'results'); return { id: x.id, name: x.name, channel: x.holdback, lift: x.readout.primary.lift, low: x.readout.primary.low, high: x.readout.primary.high, verdict: x.readout.verdict, claimedPre, start: x.start, end: x.end };
  });
  return { currencyOk, currencies: units, unit: unitLabel, total, from: rows.length ? iso(Math.min(...rows.map((r) => r.day))) : null, to: rows.length ? iso(Math.max(...rows.map((r) => r.day))) : null,
    channels, campaigns, plan, budget: budgetCheck(claims), holdbacks, hasRegion: rows.some((r) => r.region) };
}

// ---- answer cards
function card(title, claim, evidence, level, reasons, action, risk, gap) { return { title, answer: { claim, evidence, confidence: { level, reasons }, action, risk, data_gap: gap } }; }
function answers(a, ctx = {}) {
  if (!a) return [];
  const out = []; const U = a.unit ? ' ' + a.unit : '';
  const B = a.budget;
  if (B) {
    const ev = []; if (B.budget) ev.push({ label: `بودجه (${B.budget.label})`, value: `${num(B.budget.value)}${B.budget.unit}`, ref: B.budget.label });
    B.proposals.forEach((p) => ev.push({ label: `پیشنهاد (${p.label})`, value: `${num(p.value)}${p.unit}${p.share !== null ? ` • ${pc(p.share)} بودجه` : p.unitMismatch ? ' • واحد با بودجه یکی نیست' : ''}`, ref: p.label }));
    B.shares.forEach((s) => ev.push({ label: `${s.title} (${s.label})`, value: `${num(s.value)}${s.unit}`, ref: s.label }));
    B.forecasts.forEach((f) => ev.push({ label: `پیش‌بینی (${f.label})`, value: `${num(f.value)}${f.unit} • بدون مبنای محاسبه`, ref: f.label }));
    const big = B.proposals.find((p) => p.share !== null && p.share > 0.5);
    out.push(card('بودجه و پیشنهادها در برابر بریف',
      `${B.budget ? `بودجه اعلام‌شده ${num(B.budget.value)}${B.budget.unit} است. ` : 'بودجه کلی در اسناد نیامده است. '}${B.proposals.map((p) => p.share !== null ? `پیشنهاد ${p.label} به‌تنهایی ${pc(p.share)} آن را می‌گیرد.` : `هزینه پیشنهاد ${p.label} با بودجه هم‌واحد نیست و مقایسه نمی‌شود.`).join(' ')} ${B.forecasts.length ? `پیش‌بینی ${B.forecasts.map((f) => `«${num(f.value)}${f.unit}» در ${f.label}`).join('، ')} هیچ محاسبه یا گروه مقایسه‌ای ندارد.` : ''}`,
      ev, 'high', ['همه اعداد نقل‌قول عینی از اسناد است، نه محاسبه این سیستم', 'نسبت پیشنهاد به بودجه فقط وقتی حساب می‌شود که واحد هر دو یکی باشد'],
      big ? `پیش از تعهد، از ${big.label} بخواهید مبنای پیش‌بینی را بدهد، و هر کمپین بزرگ را با یک آزمون نگه‌داشتن (توقف در نیمی از مناطق هم‌اندازه) شروع کنید.` : 'هر تعهد مالی را با یک معیار از پیش ثبت‌شده و تاریخ بازبینی همراه کنید.',
      'تصمیم بودجه انسانی است؛ این کارت فقط ادعاهای اسناد را کنار هم می‌گذارد.', ['هزینه واقعی سال گذشته به تفکیک کانال', 'نتیجه کمپین‌های قبلی با گروه مقایسه']));
  }
  if (a.channels.length) {
    if (!a.currencyOk) out.push(card('هزینه تبلیغات', 'خروجی‌های تبلیغات واحد پول یکسان یا اعلام‌شده ندارند؛ هیچ جمع یا مقایسه پولی ساخته نشد.', [{ label: 'واحدهای پول', value: a.currencies.join('، ') || 'اعلام نشده', ref: '' }], 'low', ['هزینه با دو واحد پول جمع نمی‌شود'], 'واحد پول هر فایل را در سرستون یا ستون Currency مشخص کنید.', '—', ['واحد پول']));
    else {
      const P = a.plan;
      out.push(card('پول کجا رفت؟',
        `از ${fa(a.from)} تا ${fa(a.to)}، ${num(a.total)}${U} هزینه تبلیغات ثبت شده؛ ${a.channels.map((c) => `${c.value} ${pc(c.spend / a.total)}`).join('، ')}.${P ? ` در کانال‌هایی که داده دارند، ${num(P.actual)}${U} در برابر ${num(P.planned)}${U} برنامه خرج شده (${sg(P.actual / P.planned - 1)})${P.lines.filter((l) => l.diff !== null && Math.abs(l.diff) > 0.15).length ? `؛ ${P.lines.filter((l) => l.diff !== null && Math.abs(l.diff) > 0.15).map((l) => `${l.channel} ${sg(l.diff)}`).join('، ')} نسبت به برنامه خودش` : ''}.${P.lines.filter((l) => l.actual === null).length ? ` برای ${P.lines.filter((l) => l.actual === null).map((l) => '«' + l.channel + '»').join('، ')} برنامه هست ولی داده هزینه نیست.` : ''}` : ''}`,
        [...a.channels.map((c) => ({ label: c.value, value: `${num(c.spend)}${U}`, ref: '' })), ...(P ? P.lines.map((l) => ({ label: `برنامه «${l.channel}»`, value: `${num(l.planned)}${U}${l.actual === null ? ' • بدون داده هزینه' : ` • واقعی ${num(l.actual)}${U} (${sg(l.diff)})`}`, ref: '' })) : [])],
        'high', ['جمع مستقیم ستون هزینه خروجی‌ها؛ همه با یک واحد پول', ...(P ? ['مقایسه با برنامه فقط در ماه‌هایی که برنامه دارد'] : ['برنامه بودجه بارگذاری نشده'])],
        P && P.lines.some((l) => l.diff !== null && Math.abs(l.diff) > 0.15) ? 'کانال‌هایی که بیش از پانزده درصد با برنامه فاصله دارند را در جلسه بودجه بعدی بررسی کنید.' : 'برنامه بودجه ماه بعد را با همین تفکیک ثبت کنید تا مقایسه ممکن شود.',
        'هزینه ثبت‌شده در پلتفرم ممکن است با صورت‌حساب نهایی کمی فرق کند.', P ? P.lines.filter((l) => l.actual === null).map((l) => `هزینه واقعی «${l.channel}»`) : ['برنامه بودجه']));
      out.push(card('هر کانال به گزارش خودش چه آورده؟',
        `به گزارش خود پلتفرم‌ها: ${a.channels.filter((c) => c.cpr !== null).map((c) => `${c.value} هر نتیجه ${dec(c.cpr)}${U}${c.roas !== null ? `، ارزش ادعایی ${dec(c.roas)} برابر هزینه` : ''}`).join('؛ ')}. این اعداد را پلتفرم شمرده، نه فروش؛ پلتفرم خریداری را هم که بدون تبلیغ هم می‌خرید به حساب خودش می‌گذارد.`,
        a.campaigns.map((c) => ({ label: `${c.value} (${c.channel})`, value: `${num(c.spend)}${U}${c.cpc !== null ? ` • هر کلیک ${dec(c.cpc)}${U}` : ''}${c.cpr !== null ? ` • هر نتیجه ${dec(c.cpr)}${U}` : ''}${c.roas !== null ? ` • ارزش ادعایی ${dec(c.roas)}×` : ''}`, ref: '' })),
        'low', ['نتیجه و ارزش تبدیل، ادعای پلتفرم است: هر پلتفرم خریدی را که پس از دیدن یا کلیک تبلیغ رخ داده به خودش نسبت می‌دهد', 'جمع نتیجه‌های دو پلتفرم ممکن است یک خرید را دو بار بشمارد'],
        'برای فهمیدن سهم واقعی هر کانال، یک آزمون نگه‌داشتن طراحی کنید: توقف آن کانال در نیمی از مناطق هم‌اندازه، و مقایسه فروش واقعی.', 'تصمیم بودجه بر پایه این اعداد، به کانالی که خریداران آماده را می‌گیرد (مثل جست‌وجوی نام برند) پاداش بیش از اندازه می‌دهد.', ['فروش واقعی به تفکیک منطقه', 'آزمون نگه‌داشتن']));
      // incrementality
      const H = a.holdbacks[0];
      if (H) {
        const added = -H.lift;
        out.push(card(`${H.channel} واقعاً چقدر فروش اضافه کرد؟`,
          `در آزمون «${H.name}»، توقف ${H.channel} در مناطق آزمون فروش را نسبت به مناطق کنترل ${sg(H.lift)} تغییر داد (بازه ۹۵٪: ${sg(H.low)} تا ${sg(H.high)}). یعنی ${H.channel} حدود ${pc(Math.max(0, added), 1)} فروش این مناطق را اضافه می‌کرده است.${ctx.claimedShare ? ` خود ${H.channel} پیش از آزمون حدود ${pc(ctx.claimedShare, 0)} سفارش‌های همین مناطق را به خودش نسبت می‌داد.` : ''}`,
          [{ label: 'اثر توقف (آزمون تصادفی)', value: `${sg(H.lift)} (${sg(H.low)} تا ${sg(H.high)})`, ref: '' }, ...(ctx.claimedShare ? [{ label: `سهم ادعایی ${H.channel} پیش از آزمون`, value: pc(ctx.claimedShare, 0), ref: '' }] : [])],
          H.verdict === 'inconclusive' ? 'low' : 'medium', ['آزمون تصادفی با جفت‌های هم‌اندازه و طرح قفل‌شده پیش از داده', 'فقط درباره همین مناطق و همین دوره'],
          added > 0 && ctx.claimedShare && ctx.claimedShare > added * 2 ? `بودجه ${H.channel} را بر پایه سهم واقعی (نه سهم ادعایی) دوباره تنظیم کنید و همین آزمون را برای کانال بعدی تکرار کنید.` : 'نتیجه را مبنای بودجه دوره بعد کنید و آزمون را هر چند ماه یک بار تکرار کنید.',
          'اثر بلندمدت تبلیغات (آشنایی با برند) در شش هفته دیده نمی‌شود.', []));
      } else out.push(card('تبلیغات واقعاً چقدر فروش اضافه کرد؟', 'معلوم نیست. هیچ آزمون نگه‌داشتنی تمام نشده است، و عدد پلتفرم‌ها به‌جای آن قابل استفاده نیست.', [], 'low', ['بدون گروه مقایسه، فروش اضافه از تبلیغات قابل محاسبه نیست'], a.hasRegion ? 'در برگه «آزمون اقدام» یک آزمون نگه‌داشتن طراحی کنید: توقف یک کانال در نیمی از مناطق هم‌اندازه.' : 'خروجی تبلیغات را به تفکیک منطقه بگیرید تا آزمون نگه‌داشتن ممکن شود.', '—', ['آزمون نگه‌داشتن']));
    }
  }
  return out;
}

function metrics(e, a) {
  if (!a) return [];
  const out = []; const add = (id, label, value, text, formula, basis = 'behavioral') => out.push({ id: `${e.label}.mkt.${id}`, evidence: e.id, basis, label, value, text, formula });
  const U = a.unit ? ' ' + a.unit : '';
  if (a.currencyOk && a.channels.length) {
    add('spend', 'هزینه کل تبلیغات', a.total, `${num(a.total)}${U}`, 'جمع ستون هزینه');
    a.channels.forEach((c) => { add(`spend.${c.value}`, `هزینه ${c.value}`, c.spend, `${num(c.spend)}${U}`, 'جمع ستون هزینه');
      if (c.cpr !== null) add(`cpr.${c.value}`, `هزینه هر نتیجه ${c.value} (به گزارش پلتفرم)`, c.cpr, `${dec(c.cpr)}${U}`, 'هزینه ÷ نتیجه‌هایی که پلتفرم گزارش کرده', 'documentary');
      if (c.roas !== null) add(`roas.${c.value}`, `ارزش ادعایی به هزینه ${c.value} (به گزارش پلتفرم)`, c.roas, `${dec(c.roas)}×`, 'ارزش تبدیل گزارش‌شده ÷ هزینه؛ ادعای پلتفرم', 'documentary'); });
    if (a.plan) add('vsplan', 'هزینه واقعی نسبت به برنامه', (a.plan.actual / a.plan.planned - 1) * 100, sg(a.plan.actual / a.plan.planned - 1), 'هزینه واقعی در ماه‌های برنامه ÷ برنامه − ۱');
  }
  a.holdbacks.forEach((h) => add(`incremental.${h.channel}`, `فروش اضافه از ${h.channel} (آزمون نگه‌داشتن)`, -h.lift * 100, pc(Math.max(0, -h.lift), 1), `منفیِ اثر توقف در آزمون «${h.name}»`));
  return out;
}

module.exports = { read, isMarketing, summary, analyze, answers, metrics, budgetCheck };
