'use strict';
// Customer pulse: perceptual evidence for positioning options.
// 1. instrument(): a short concept test built from the options (each option's
//    positioning statement rated on four scales) plus one agreement item per
//    open hypothesis, a screening question on where the person buys, and an
//    interview guide for the same questions in conversation.
// 2. analyze(): deterministic read of the answers. Means with 95 % intervals,
//    top-two-box shares, paired differences between options (a lead counts
//    only when its interval excludes zero), hypotheses supported / not
//    supported / inconclusive, straight-liners removed, small samples labelled
//    exploratory, and cuts by purchase channel.
// No model is involved in either step; the model may only phrase hypothesis
// items for respondents (stored with the case), and those items are shown for
// human review before the survey goes out.

const { parseCsv } = require('./ingest');
const { tq } = require('./experiments');

const DIMS = [
  { key: 'appeal', label: 'جذابیت', item: 'این توصیف را دوست دارم' },
  { key: 'believe', label: 'باورپذیری', item: 'این ادعا را باور می‌کنم' },
  { key: 'unique', label: 'تمایز', item: 'با برندهای دیگری که می‌شناسم فرق دارد' },
  { key: 'intent', label: 'قصد خرید', item: 'اگر این را در قفسه ببینم، احتمالاً می‌خرم' },
];
const SCALE = '۱ = کاملاً مخالفم … ۵ = کاملاً موافقم';
const MIN_N = 30, MIN_CUT = 15;

function instrument({ options, findings, channels, wording }) {
  const W = wording || {};
  const opts = options.map((o) => ({ id: o.id, title: o.title, statement: (o.out && o.out.pos) || o.rationale || o.title }));
  const hyps = findings.filter((f) => f.cat === 'hypothesis').map((f) => ({ finding: f.id, source: f.raw || f.text, item: (W[f.id] || '').trim() || `تا چه حد با این گزاره موافقید: «${(f.raw || f.text).replace(/\{m:[^}]+\}/g, '…')}»`, worded: !!W[f.id] }));
  const columns = ['respondent_id', 'channel', 'order', ...opts.flatMap((o) => DIMS.map((d) => `${o.id}_${d.key}`)), ...hyps.map((h) => `h_${h.finding}`), 'comment'];
  const guide = [
    'آخرین باری که این محصول را خریدید، از کجا خریدید و چرا همان را انتخاب کردید؟',
    'وقتی می‌خواهید مطمئن شوید محصولی طبیعی و خالص است، به چه چیزی نگاه می‌کنید؟',
    ...opts.map((o) => `این توصیف را بخوانید: «${o.statement}» — اولین چیزی که به ذهنتان می‌رسد چیست؟ چه چیزی را باور نمی‌کنید؟`),
    ...hyps.map((h) => `${h.item} — یک نمونه از تجربه خودتان بگویید.`),
    'اگر فقط یکی از این سه را روی بطری ببینید، کدام شما را به خرید نزدیک‌تر می‌کند؟ چرا؟',
  ];
  return {
    options: opts, dims: DIMS, scale: SCALE, hypotheses: hyps, channels, columns,
    template: columns.join(',') + '\n',
    rules: [
      'ترتیب نمایش گزینه‌ها برای هر پاسخ‌دهنده چرخشی است (ستون order، مثل o2|o3|o1)',
      `کمتر از ${MIN_N} پاسخ معتبر: نتیجه فقط اکتشافی است و مبنای تصمیم نمی‌شود`,
      'پاسخ‌دهنده‌ای که به همه پرسش‌ها یک عدد داده کنار گذاشته می‌شود',
      'برتری یک گزینه فقط وقتی اعلام می‌شود که بازه اطمینان اختلاف، صفر را در بر نگیرد',
    ],
    guide,
  };
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
function ci(a) { const m = mean(a), h = a.length > 1 ? tq(a.length - 1) * sd(a) / Math.sqrt(a.length) : NaN; return { n: a.length, mean: m, low: m - h, high: m + h }; }
function wilson(k, n) { if (!n) return { share: NaN, low: NaN, high: NaN }; const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return { share: p, low: c - h, high: c + h }; }

function read(text) {
  const rows = parseCsv(String(text).split(/\r?\n/).filter((l) => !l.startsWith('#')).join('\n'));
  if (rows.length < 2) return null;
  const H = rows[0].map((h) => h.trim());
  if (!H.includes('respondent_id')) return null;
  const opts = [...new Set(H.map((h) => (h.match(/^(o\d+)_(appeal|believe|unique|intent)$/) || [])[1]).filter(Boolean))];
  if (!opts.length) return null;
  return { headers: H, opts, hyps: H.filter((h) => /^h_/.test(h)).map((h) => h.slice(2)), rows: rows.slice(1).filter((r) => r.some((c) => String(c).trim())).map((r) => Object.fromEntries(H.map((h, i) => [h, (r[i] || '').trim()]))) };
}
const isResponses = (text) => !!read(text);

function analyze(text, titles = {}) {
  const t = read(text); if (!t) return null;
  const ratingCols = [...t.opts.flatMap((o) => DIMS.map((d) => `${o}_${d.key}`)), ...t.hyps.map((h) => 'h_' + h)].filter((c) => t.headers.includes(c));
  const val = (r, c) => { const v = Number(String(r[c]).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))); return Number.isInteger(v) && v >= 1 && v <= 5 ? v : null; };
  const excluded = { straight: 0, incomplete: 0 };
  const valid = t.rows.filter((r) => {
    const vs = ratingCols.map((c) => val(r, c)).filter((v) => v !== null);
    if (vs.length < ratingCols.length * 0.8) { excluded.incomplete++; return false; }
    if (vs.length >= 8 && vs.every((v) => v === vs[0])) { excluded.straight++; return false; }
    return true;
  });
  const n = valid.length;
  const col = (rows, c) => rows.map((r) => val(r, c)).filter((v) => v !== null);
  const options = t.opts.map((o) => ({ id: o, title: titles[o] || o, dims: Object.fromEntries(DIMS.map((d) => { const v = col(valid, `${o}_${d.key}`); return [d.key, { ...ci(v), top2: v.length ? v.filter((x) => x >= 4).length / v.length : NaN }]; })) }));
  // paired differences (every respondent rated every option)
  const compare = [];
  for (const dim of ['intent', 'believe']) for (let i = 0; i < t.opts.length; i++) for (let j = i + 1; j < t.opts.length; j++) {
    const a = t.opts[i], b = t.opts[j];
    const diffs = valid.map((r) => [val(r, `${a}_${dim}`), val(r, `${b}_${dim}`)]).filter(([x, y]) => x !== null && y !== null).map(([x, y]) => x - y);
    const c = ci(diffs); compare.push({ dim, a, b, ...c, verdict: c.low > 0 ? a : c.high < 0 ? b : null });
  }
  const leadOn = (dim) => { const best = options.slice().sort((x, y) => y.dims[dim].mean - x.dims[dim].mean)[0]; if (!best) return null; const beats = compare.filter((c) => c.dim === dim && (c.a === best.id || c.b === best.id)); return beats.length && beats.every((c) => c.verdict === best.id) ? best.id : null; };
  const hypotheses = t.hyps.map((h) => { const v = col(valid, 'h_' + h); const w = wilson(v.filter((x) => x >= 4).length, v.length); return { finding: h, n: v.length, mean: mean(v), agree: w.share, low: w.low, high: w.high, verdict: v.length < MIN_N ? 'exploratory' : w.low > 0.5 ? 'supported' : w.high < 0.5 ? 'not_supported' : 'inconclusive' }; });
  const channels = t.headers.includes('channel') ? [...new Set(valid.map((r) => r.channel).filter(Boolean))].sort().map((ch) => { const rs = valid.filter((r) => r.channel === ch); return { channel: ch, n: rs.length, shown: rs.length >= MIN_CUT, intent: Object.fromEntries(t.opts.map((o) => [o, rs.length >= MIN_CUT ? mean(col(rs, `${o}_intent`)) : null])) }; }) : [];
  // order effect check: intent for an option when shown first vs later
  const order = t.headers.includes('order') ? t.opts.map((o) => { const first = valid.filter((r) => (r.order || '').split(/[|؛;]/)[0] === o); const rest = valid.filter((r) => r.order && (r.order || '').split(/[|؛;]/)[0] !== o); return { id: o, first: first.length, firstIntent: mean(col(first, `${o}_intent`)), restIntent: mean(col(rest, `${o}_intent`)) }; }) : [];
  return { total: t.rows.length, n, excluded, exploratory: n < MIN_N, options, compare, lead: { intent: leadOn('intent'), believe: leadOn('believe') }, hypotheses, channels, order, minN: MIN_N, minCut: MIN_CUT };
}

const f2 = (x) => (Math.round(x * 100) / 100).toString().replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const pc = (x) => Math.round(x * 100).toString().replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]) + '٪';
// metrics other parts of the desk can cite: {m:E-12.pulse.o1.intent}
function metrics(e, a) {
  if (!a || a.exploratory) return [];
  const out = [];
  a.options.forEach((o) => DIMS.forEach((d) => { const s = o.dims[d.key]; out.push({ id: `${e.label}.pulse.${o.id}.${d.key}`, evidence: e.id, basis: 'perceptual', label: `${d.label} «${o.title}» (میانگین ۱ تا ۵)`, value: s.mean, text: `${f2(s.mean)} از ۵`, formula: `میانگین ستون ${o.id}_${d.key} در ${f2(a.n)} پاسخ معتبر؛ بازه ۹۵٪: ${f2(s.low)} تا ${f2(s.high)}` }); }));
  a.options.forEach((o) => out.push({ id: `${e.label}.pulse.${o.id}.top2intent`, evidence: e.id, basis: 'perceptual', label: `سهم پاسخ ۴ یا ۵ در قصد خرید «${o.title}»`, value: o.dims.intent.top2 * 100, text: pc(o.dims.intent.top2), formula: `تعداد پاسخ ۴ و ۵ در ${o.id}_intent ÷ پاسخ‌های معتبر` }));
  a.hypotheses.forEach((h) => out.push({ id: `${e.label}.pulse.h.${h.finding}`, evidence: e.id, basis: 'perceptual', label: `موافقت با فرضیه ${h.finding}`, value: h.agree * 100, text: pc(h.agree), formula: `سهم پاسخ ۴ و ۵ در h_${h.finding}؛ بازه ویلسون ${pc(h.low)} تا ${pc(h.high)}` }));
  return out;
}

module.exports = { instrument, analyze, metrics, isResponses, read, DIMS, MIN_N };
