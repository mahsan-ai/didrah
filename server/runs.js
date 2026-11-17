'use strict';
// Named runs on operational data (invoices and campaigns).
//
// Every question goes through five recorded stages, following Didrah's
// published execution path:
//   1 sources     what the run is talking over (row counts, window, data gaps)
//   2 run         a parameterized SQL template, always bound to the project
//   3 shape       the result must match the template's declared shape
//   4 quantify    effects are computed from the rows; nothing is invented
//   5 governance  policy checks; a failed check means the answer is not published
//
// Every published answer has the same shape: claim, evidence, confidence,
// recommended action, risk, data gap. Confidence is computed by rule from data
// coverage, never reported by a model. Claim text is filled from templates.
// The list of question families is closed on purpose: a question outside it
// is refused rather than answered with a guess.
const Cal = require('./calendar');
const { fa, num, uid, nowISO } = require('./rules');

const SKU_FA = { golab: 'گلاب دوآتیشه', nana: 'عرق نعناع', bid: 'عرق بیدمشک', 'black-tea': 'چای سیاه' };
const CH_SLUG = { 'زنجیره‌ای': 'chain', 'سوپرمارکت': 'super', 'آنلاین': 'online', 'عمده': 'whole' };
const skuFa = (s) => SKU_FA[s] || s;
const spct = (x) => (x >= 0 ? '+' : '−') + fa((Math.round(Math.abs(x) * 1000) / 10).toString()) + '٪';
const upct = (x) => fa((Math.round(x * 1000) / 10).toString()) + '٪';
const snum = (x) => (x < 0 ? '−' : '') + num(Math.abs(x));
// money is stored in minor units of a base currency (cents for EUR)
const CUR_FA = { EUR: ['یورو', 100], USD: ['دلار آمریکا', 100], GBP: ['پوند', 100], AED: ['درهم', 100], TRY: ['لیر', 100], IRR: ['ریال', 1] };
let BASE = 'EUR';
const money = (minor) => { const [label, div] = CUR_FA[BASE] || [BASE, 100]; const v = minor / div; return (v < 0 ? '−' : '') + (Math.abs(v) >= 1e6 ? num(Math.abs(v) / 1e6) + ' میلیون ' : num(Math.abs(v)) + ' ') + label; };
const ratio = (x) => (x < 0 ? '−' : '') + fa((Math.round(Math.abs(x) * 100) / 100).toString());

// ---------- SQL templates (named, parameterized, project-bound) ----------
const T = {
  coverage: { sql: `SELECT COUNT(*) AS lines, COUNT(DISTINCT customer_id) AS customers, MIN(day) AS first_day, MAX(day) AS last_day, COUNT(DISTINCT month) AS months, SUM(CASE WHEN unit_price_minor IS NULL THEN 1 ELSE 0 END) AS no_price
FROM invoice_lines WHERE project_id = :pid AND day BETWEEN :d1 AND :d2`, shape: { lines: 'int', customers: 'int', months: 'int', no_price: 'int' }, allowEmpty: false },
  trend: { sql: `SELECT sku, channel, region,
  SUM(CASE WHEN day BETWEEN :a1 AND :a2 THEN qty ELSE 0 END) AS prev_qty,
  SUM(CASE WHEN day BETWEEN :b1 AND :b2 THEN qty ELSE 0 END) AS curr_qty,
  SUM(CASE WHEN day BETWEEN :b1 AND :b2 THEN qty * COALESCE(unit_price_minor, 0) * (1 - discount_pct / 100.0) ELSE 0 END) AS curr_rev,
  COUNT(*) AS n
FROM invoice_lines WHERE project_id = :pid AND day BETWEEN :a1 AND :b2 AND (:sku = '' OR sku = :sku)
GROUP BY sku, channel, region`, shape: { sku: 'text', channel: 'text', region: 'text', prev_qty: 'num', curr_qty: 'num', curr_rev: 'num', n: 'int' } },
  campaigns: { sql: `SELECT promo_id, name, type, mechanic, sku, channels, start, end, start_day, end_day, discount_pct, budget_minor
FROM campaigns WHERE project_id = :pid AND (:promo = '' OR promo_id = :promo) ORDER BY start_day`, shape: { promo_id: 'text', name: 'text', type: 'text', sku: 'text', channels: 'text', start_day: 'int', end_day: 'int' } },
  channels: { sql: `SELECT DISTINCT channel FROM invoice_lines WHERE project_id = :pid AND sku = :sku`, shape: { channel: 'text' }, allowEmpty: true },
  weekly: { sql: `SELECT week, SUM(qty) AS qty, SUM(qty * unit_price_minor * (1 - discount_pct / 100.0)) AS net_rev, COUNT(*) AS n
FROM invoice_lines WHERE project_id = :pid AND sku = :sku AND channel IN (SELECT value FROM json_each(:channels)) AND week BETWEEN :w1 AND :w2
GROUP BY week ORDER BY week`, shape: { week: 'int', qty: 'num', n: 'int' }, allowEmpty: true },
  distributors: { sql: `SELECT distributor, SUM(qty * unit_price_minor * (1 - discount_pct / 100.0)) AS rev, COUNT(DISTINCT customer_id) AS customers, COUNT(*) AS n
FROM invoice_lines WHERE project_id = :pid AND day BETWEEN :d1 AND :d2 GROUP BY distributor ORDER BY rev DESC`, shape: { distributor: 'text', rev: 'num', customers: 'int', n: 'int' } },
  churn: { sql: `SELECT customer_id, channel,
  MAX(CASE WHEN day BETWEEN :a1 AND :a2 THEN 1 ELSE 0 END) AS prev_active,
  MAX(CASE WHEN day BETWEEN :b1 AND :b2 THEN 1 ELSE 0 END) AS curr_active,
  SUM(CASE WHEN day BETWEEN :a1 AND :a2 THEN qty * unit_price_minor * (1 - discount_pct / 100.0) ELSE 0 END) AS prev_rev
FROM invoice_lines WHERE project_id = :pid AND day BETWEEN :a1 AND :b2 GROUP BY customer_id, channel`, shape: { customer_id: 'text', channel: 'text', prev_active: 'int', curr_active: 'int', prev_rev: 'num' } },
};

function execTemplate(db, pid, name, params) {
  const t = T[name];
  const used = Object.fromEntries(Object.entries(params).filter(([k]) => new RegExp(':' + k + '\\b').test(t.sql)));
  const rows = db.scoped(pid, t.sql, used);
  const errors = [];
  if (!rows.length && !t.allowEmpty) errors.push('نتیجه خالی است');
  rows.forEach((r, i) => Object.entries(t.shape).forEach(([k, type]) => {
    const v = r[k];
    if (v === undefined) errors.push(`ردیف ${i + 1}: ستون ${k} وجود ندارد`);
    else if (v === null) { if (type !== 'num') errors.push(`ردیف ${i + 1}: ${k} خالی است`); }
    else if (type === 'int' && !Number.isInteger(Number(v))) errors.push(`ردیف ${i + 1}: ${k} عدد صحیح نیست`);
    else if (type === 'num' && !Number.isFinite(Number(v))) errors.push(`ردیف ${i + 1}: ${k} عدد نیست`);
    else if (type === 'text' && typeof v !== 'string') errors.push(`ردیف ${i + 1}: ${k} متن نیست`);
  }));
  return { name, sql: t.sql, params: used, rows, rowCount: rows.length, shapeOk: errors.length === 0, shapeErrors: errors.slice(0, 5) };
}

// ---------- context: what data exists for this project ----------
function context(db, pid) {
  const ev = db.evidence(pid);
  const inv = ev.filter((e) => e.kind === 'invoices'), camp = ev.filter((e) => e.kind === 'campaigns');
  const cov = db.scoped(pid, 'SELECT MIN(day) AS d0, MAX(day) AS d1, COUNT(*) AS n FROM invoice_lines WHERE project_id = :pid')[0];
  const gaps = inv.flatMap((e) => (e.data.invoices.gaps || []).map((g) => ({ ...g, evidence: e.label })));
  BASE = inv[0] ? inv[0].data.invoices.base || 'EUR' : 'EUR'; CAL = inv[0] ? inv[0].data.invoices.calendar || 'gregorian' : 'gregorian';
  return {
    db, pid, inv, camp, label: inv[0] ? inv[0].label : 'OPS', campLabel: camp[0] ? camp[0].label : '',
    d0: cov.d0, d1: cov.d1, lines: cov.n, gaps,
    currencyOk: inv.length > 0 && inv.every((e) => e.data.invoices.currencyOk),
    campCurrencyOk: camp.length > 0 && camp.every((e) => e.data.campaigns.currencyOk) && camp.every((e) => !inv.length || e.data.campaigns.base === inv[0].data.invoices.base),
    base: inv[0] ? inv[0].data.invoices.base || 'EUR' : 'EUR', cal: inv[0] ? inv[0].data.invoices.calendar || 'gregorian' : 'gregorian',
    qtyUnit: inv[0] ? inv[0].data.invoices.qtyUnit : '',
  };
}
let CAL = 'gregorian';
const gapDays = (g) => { const [y, m] = g.month.split('-').map(Number); const s = Cal.monthStart(CAL, g.month); return [s, s + Cal.monthLen(CAL, y, m) - 1]; };
const gapsIn = (ctx, a, b) => ctx.gaps.filter((g) => { const [s, e] = gapDays(g); return s <= b && e >= a; });
const gapText = (g) => `فاکتورهای ${g.distributor} در ${fa(g.month.replace('-', '/'))} موجود نیست`;
const windowText = (a, b) => `${fa(Cal.fmt(Cal.fromDay(a, CAL)))} تا ${fa(Cal.fmt(Cal.fromDay(b, CAL)))}`;

// ---------- one run with recorded stages ----------
let CAPTURE = null;
function makeRun(family, ctx, params, question, router) {
  const stages = []; const runs = [];
  const st = (key, ok, detail, extra) => { stages.push({ key, ok, detail, ...extra }); return ok; };
  const exec = (name, p) => { const r = execTemplate(ctx.db, ctx.pid, name, p); runs.push(r); return r; };
  const run = { family, params, question, router, stages, runs, st, exec, metrics: [], checks: [], conf: [], series: null };
  if (CAPTURE) CAPTURE.run = run;
  return run;
}
function finish(run, ctx, answer) {
  const gov = run.checks; const ok = gov.every((c) => c.ok);
  run.stages.push({ key: 'governance', ok, detail: ok ? 'همه بررسی‌های سیاست موفق؛ پاسخ منتشر می‌شود' : 'پاسخ منتشر نشد: ' + gov.filter((c) => !c.ok).map((c) => c.detail).join('؛ '), checks: gov });
  const published = ok && run.stages.every((s) => s.ok);
  const level = run.conf.length === 0 ? 'high' : run.conf.length === 1 ? 'medium' : 'low';
  return {
    id: uid('nr_'), project_id: ctx.pid, t: nowISO(), family: run.family, status: published ? 'published' : 'rejected',
    data: {
      family: run.family, title: FAMILIES[run.family].title, question: run.question || FAMILIES[run.family].title, router: run.router || 'closed-list', params: run.params,
      stages: run.stages, templates: run.runs.map((r) => ({ name: r.name, sql: r.sql, params: r.params, rowCount: r.rowCount })),
      answer: published ? { ...answer, confidence: { level, reasons: run.conf.length ? run.conf : ['پوشش کامل داده در بازه، نمونه کافی، بدون شکاف یا تداخل'] } } : null,
      rejection: published ? null : run.stages.filter((s) => !s.ok).map((s) => s.detail),
      metrics: published ? run.metrics : [], series: published ? run.series : null,
    },
  };
}
// shared stage 1
function sources(run, ctx, a, b, extra) {
  if (!ctx.lines) return run.st('sources', false, 'هیچ داده فاکتوری برای این پروژه ثبت نشده است');
  const cov = run.exec('coverage', { d1: a, d2: b }).rows[0];
  const gaps = gapsIn(ctx, a, b);
  return run.st('sources', cov.lines > 0, `${fa(cov.lines)} سطر فاکتور، ${fa(cov.customers)} مشتری، ${fa(cov.months)} ماه در بازه ${windowText(a, b)}${extra ? ' · ' + extra : ''}${gaps.length ? ' · شکاف داده: ' + gaps.map(gapText).join('، ') : ''}`, { lines: cov.lines, months: cov.months });
}
const halves = (ctx) => { const b2 = ctx.d1, b1 = b2 - 181, a2 = b1 - 1, a1 = a2 - 181; return { a1, a2, b1, b2 }; };

// ---------- family 1: sales trend / brand decline ----------
function runTrend(ctx, params, question, router) {
  const run = makeRun('trend', ctx, params, question, router);
  const sku = params.sku || '';
  if (!ctx.lines) { sources(run, ctx, 0, 0); return finish(run, ctx); }
  const w = halves(ctx);
  if (!sources(run, ctx, w.a1, w.b2, 'مقایسه شش ماه اخیر با شش ماه قبل')) return finish(run, ctx);
  const months = run.stages[0].months;
  const r = run.exec('trend', { ...w, sku });
  run.st('run', true, `قالب trend اجرا شد؛ ${fa(r.rowCount)} بخش (کالا × کانال × منطقه)`);
  if (!run.st('shape', r.shapeOk, r.shapeOk ? 'شکل نتیجه با تعریف قالب منطبق است' : r.shapeErrors.join('؛ '))) return finish(run, ctx);
  const rows = r.rows; const totPrev = rows.reduce((s, x) => s + x.prev_qty, 0);
  // only segments that carry at least 5% of volume: a decline must matter, not be one shop
  const segs = rows.filter((x) => x.prev_qty >= Math.max(600, totPrev * 0.05)).map((x) => ({ ...x, change: x.curr_qty / x.prev_qty - 1 }));
  const agg = (key) => { const g = {}; rows.forEach((x) => { const k = x[key]; g[k] = g[k] || { prev: 0, curr: 0 }; g[k].prev += x.prev_qty; g[k].curr += x.curr_qty; }); return Object.entries(g).filter(([, v]) => v.prev > 0).map(([k, v]) => ({ k, ...v, change: v.curr / v.prev - 1 })); };
  const bySku = agg('sku'), byCh = agg('channel');
  run.checks.push({ id: 'G-window', ok: months >= 12, detail: months >= 12 ? `${fa(months)} ماه داده؛ مقایسه شش‌ماهه ممکن است` : `فقط ${fa(months)} ماه داده؛ مقایسه شش‌ماهه به دوازده ماه نیاز دارد` });
  run.checks.push({ id: 'G-sample', ok: segs.length > 0, detail: segs.length ? `${fa(segs.length)} بخش با حجم کافی` : 'هیچ بخشی حجم کافی برای مقایسه ندارد' });
  if (!segs.length || months < 12) { run.st('quantify', false, 'اثر قابل محاسبه نیست؛ عددی ساخته نشد'); return finish(run, ctx); }
  segs.sort((x, y) => x.change - y.change); const worst = segs[0];
  const lostRev = worst.curr_qty > 0 ? (worst.prev_qty - worst.curr_qty) * (worst.curr_rev / worst.curr_qty) / 6 : 0;
  run.st('quantify', true, `بدترین بخش: ${skuFa(worst.sku)} · ${worst.channel} · ${worst.region} (${spct(worst.change)})`);
  const gaps = gapsIn(ctx, w.a1, w.b2); if (gaps.length) run.conf.push(`شکاف داده در بازه: ${gaps.map(gapText).join('، ')}`);
  if (worst.n < 60) run.conf.push(`نمونه کوچک در بخش بدترین (${fa(worst.n)} سطر)`);
  const L = ctx.label, ch = CH_SLUG[worst.channel] || worst.channel;
  const TF = `مقدار فروش ${windowText(w.b1, w.b2)} ÷ مقدار ${windowText(w.a1, w.a2)} − ۱`;
  run.metrics.push({ id: `${L}.run.trend.worst.change`, label: `تغییر بدترین بخش (${skuFa(worst.sku)}، ${worst.channel}، ${worst.region})`, value: worst.change, text: spct(worst.change), formula: TF + '؛ فقط بخش‌های با دست‌کم ۵٪ حجم' });
  bySku.forEach((s) => run.metrics.push({ id: `${L}.run.trend.sku.${s.k}.change`, label: `تغییر فروش ${skuFa(s.k)}`, value: s.change, text: spct(s.change), formula: TF }));
  byCh.forEach((c) => run.metrics.push({ id: `${L}.run.trend.channel.${CH_SLUG[c.k] || c.k}.change`, label: `تغییر فروش کانال ${c.k}`, value: c.change, text: spct(c.change), formula: TF }));
  run.series = { kind: 'bars', unit: ctx.qtyUnit, items: segs.slice(0, 6).map((x) => ({ label: `${skuFa(x.sku)} · ${x.channel} · ${x.region}`, prev: x.prev_qty, curr: x.curr_qty, change: x.change })) };
  run.lostRevMonthly = lostRev; run.worst = worst;
  return finish(run, ctx, {
    claim: `بیشترین افت در ${skuFa(worst.sku)} در کانال ${worst.channel} ${worst.region} است: ${spct(worst.change)} در شش ماه اخیر نسبت به شش ماه قبل.`,
    evidence: [
      { label: `${skuFa(worst.sku)} · ${worst.channel} · ${worst.region}`, value: `${num(worst.prev_qty)} ← ${num(worst.curr_qty)} ${ctx.qtyUnit}`, ref: L },
      ...bySku.map((s) => ({ label: `کل ${skuFa(s.k)}`, value: spct(s.change), ref: L })),
      ...byCh.map((c) => ({ label: `کانال ${c.k}`, value: spct(c.change), ref: L })),
      { label: 'درآمد در معرض خطر (ماهانه، بخش بدترین)', value: money(lostRev), ref: L },
    ],
    action: `پیش از هر تخفیف، علت افت ${skuFa(worst.sku)} در ${worst.channel} ${worst.region} بررسی شود: سهم قفسه، قیمت و پیام رقبا، و عملکرد توزیع‌کننده.`,
    risk: 'پاسخ قیمتی به افتی که علتش قفسه یا رقیب است، حاشیه را می‌سوزاند و افت را برنمی‌گرداند.',
    data_gap: [...gaps.map(gapText), 'سهم قفسه، قیمت رقبا و موجودی فروشگاه در فاکتورها نیست'],
  });
}

// ---------- promotion / campaign effect (shared math) ----------
function effect(run, ctx, c) {
  const chs = JSON.parse(c.channels || '[]');
  const ws = Cal.week(c.start_day), we = Cal.week(c.end_day), dur = we - ws + 1;
  const r = run.exec('weekly', { sku: c.sku, channels: JSON.stringify(chs), w1: ws - 8, w2: we + 4 });
  const byW = Object.fromEntries(r.rows.map((x) => [x.week, x]));
  const avg = (a, b, f) => { let s = 0; for (let w = a; w <= b; w++) s += byW[w] ? Number(byW[w][f]) || 0 : 0; return s / (b - a + 1); };
  const baseWeeksWithData = Array.from({ length: 8 }, (_, i) => ws - 8 + i).filter((w) => byW[w]).length;
  const bq = avg(ws - 8, ws - 1, 'qty'), dq = avg(ws, we, 'qty'), pq = avg(we + 1, we + 4, 'qty');
  const br = avg(ws - 8, ws - 1, 'net_rev'), dr = avg(ws, we, 'net_rev'), pr = avg(we + 1, we + 4, 'net_rev');
  const extra = (dq - bq) * dur, postDelta = (pq - bq) * 4;
  const incrRev = (dr - br) * dur + (pr - br) * 4;
  // control group: the same SKU in channels that did not run the campaign, over the same weeks.
  // Its change from its own baseline is the counterfactual for season, price and market drift.
  const ctrlCh = run.exec('channels', { sku: c.sku }).rows.map((x) => x.channel).filter((x) => !chs.includes(x));
  let ctrl = null;
  if (ctrlCh.length) {
    const rc = run.exec('weekly', { sku: c.sku, channels: JSON.stringify(ctrlCh), w1: ws - 8, w2: we + 4 });
    const cW = Object.fromEntries(rc.rows.map((x) => [x.week, x]));
    const cavg = (a, b) => { let t = 0; for (let w = a; w <= b; w++) t += cW[w] ? Number(cW[w].qty) || 0 : 0; return t / (b - a + 1); };
    const cb = cavg(ws - 8, ws - 1), cd = cavg(ws, we), cp = cavg(we + 1, we + 4);
    if (cb > 0) {
      const kd = cd / cb, kp = cp / cb;                   // control's own during/post index
      const extraAdj = (dq - bq * kd) * dur, postAdj = (pq - bq * kp) * 4;
      ctrl = { channels: ctrlCh, kd, kp, vs: bq ? (dq / bq) / kd - 1 : null, extraAdj, postAdj, netAdj: extraAdj + postAdj, pullAdj: extraAdj > 0 && postAdj < 0 ? Math.min(1, -postAdj / extraAdj) : 0, shapeOk: rc.shapeOk, weekly: cW, cb };
    }
  }
  const series = []; for (let w = ws - 8; w <= we + 4; w++) series.push({ w, qty: byW[w] ? byW[w].qty : 0, ctrl: ctrl ? (ctrl.weekly[w] ? ctrl.weekly[w].qty : 0) * bq / ctrl.cb : null, phase: w < ws ? 'base' : w <= we ? 'during' : 'post' });
  return { id: c.promo_id, name: c.name, type: c.type, mech: c.mechanic, sku: c.sku, chs, dur, bq, dq, pq, uplift: bq ? dq / bq - 1 : null, extra, postDelta,
    pull: extra > 0 && postDelta < 0 ? Math.min(1, -postDelta / extra) : 0, net: extra + postDelta, incrRev, budget: c.budget_minor, ret: c.budget_minor ? incrRev / c.budget_minor : null,
    ctrl, baseWeeksWithData, shapeOk: r.shapeOk && (!ctrl || ctrl.shapeOk), window: [(ws - 8) * 7, (we + 4) * 7 + 6], series };
}
const MECH_FA = { discount: 'تخفیف درصدی', bogo: 'یکی بخر دوتا ببر', gift: 'هدیه همراه خرید', media: 'تبلیغ رسانه‌ای' };

function runPromo(ctx, params, question, router, mode) {
  const family = mode === 'campaign' ? 'campaign' : 'promo';
  const run = makeRun(family, ctx, params, question, router);
  if (!ctx.lines) { sources(run, ctx, 0, 0); return finish(run, ctx); }
  if (!ctx.camp.length) { run.st('sources', false, 'هیچ فایل کمپین یا پروموشنی برای این پروژه ثبت نشده است'); return finish(run, ctx); }
  const cs = run.exec('campaigns', { promo: params.promo_id || '' });
  const list = cs.rows.filter((c) => (family === 'promo' ? c.type === 'promo' : true));
  if (!sources(run, ctx, ctx.d0, ctx.d1, `${fa(list.length)} ${family === 'promo' ? 'پروموشن' : 'کمپین'} در ${ctx.campLabel}`) || !list.length) { if (!list.length) run.st('sources', false, 'کمپینی با این مشخصات پیدا نشد'); return finish(run, ctx); }
  const E = list.map((c) => effect(run, ctx, c));
  run.st('run', true, `قالب‌های campaigns و weekly برای ${fa(E.length)} مورد اجرا شد (هشت هفته پایه، دوره اجرا، چهار هفته پس از آن)`);
  const shapeOk = cs.shapeOk && E.every((e) => e.shapeOk);
  if (!run.st('shape', shapeOk, shapeOk ? 'شکل همه نتایج با تعریف قالب منطبق است' : 'نتیجه یک قالب با شکل اعلام‌شده منطبق نیست')) return finish(run, ctx);
  run.checks.push({ id: 'G-currency', ok: ctx.currencyOk && ctx.campCurrencyOk, detail: ctx.currencyOk && ctx.campCurrencyOk ? `واحد پول قیمت و بودجه اعلام شده و هر دو به واحد پایه (${ctx.base}) تبدیل شد` : 'واحد پول قیمت یا بودجه اعلام نشده یا یکسان نیست؛ ادعای مالی منتشر نمی‌شود' });
  const weak = E.filter((e) => e.baseWeeksWithData < 6);
  run.checks.push({ id: 'G-baseline', ok: weak.length === 0, detail: weak.length ? `پایه ناکافی برای ${weak.map((e) => e.id).join('، ')}` : 'هر مورد دست‌کم شش هفته پایه دارد' });
  if (!run.checks.every((c) => c.ok)) { run.st('quantify', false, 'اثر بدون پایه یا واحد پول معتبر محاسبه نمی‌شود؛ عددی ساخته نشد'); return finish(run, ctx); }
  run.st('quantify', true, `برای هر مورد: رشد در دوره، افت پس از دوره، اثر خالص و ${family === 'campaign' ? 'درآمد افزایشی به ازای بودجه' : 'سهم پیش‌خرید'} محاسبه شد`);
  // confidence
  const overlapGaps = [...new Set(E.flatMap((e) => gapsIn(ctx, e.window[0], e.window[1]).map(gapText)))];
  if (overlapGaps.length) run.conf.push(`پنجره محاسبه با شکاف داده هم‌پوشانی دارد: ${overlapGaps.join('، ')}`);
  const overlapping = E.filter((a) => E.some((b) => b !== a && b.sku === a.sku && b.chs.some((x) => a.chs.includes(x)) && !(b.window[1] < a.window[0] || b.window[0] > a.window[1])));
  if (overlapping.length) run.conf.push(`پنجره‌های ${overlapping.map((e) => e.id).join('، ')} با کمپین دیگری روی همان کالا هم‌پوشانی دارد`);
  const noCtrl = E.filter((e) => !e.ctrl); if (noCtrl.length) run.conf.push(`بدون گروه کنترل برای ${noCtrl.map((e) => e.id).join('، ')} (در همه کانال‌ها اجرا شده)؛ پایه فقط هشت هفته قبل است`);
  const L = ctx.label;
  E.forEach((e) => {
    if (family === 'campaign') { if (e.ret !== null) run.metrics.push({ id: `${L}.run.campaign.${e.id}.return`, label: `درآمد افزایشی به ازای هر واحد بودجه ${e.id}`, value: e.ret, text: ratio(e.ret), formula: '[(میانگین درآمد خالص هفتگی دوره − پایه) × هفته‌های دوره + (میانگین چهار هفته بعد − پایه) × ۴] ÷ بودجه، هر دو در واحد پایه پول' }); return; }
    run.metrics.push({ id: `${L}.run.promo.${e.id}.uplift`, label: `رشد فروش هفتگی در دوره ${e.id}`, value: e.uplift, text: spct(e.uplift), formula: 'میانگین هفتگی دوره ÷ میانگین هشت هفته قبل − ۱' });
    run.metrics.push({ id: `${L}.run.promo.${e.id}.pullforward`, label: `سهم رشد ${e.id} که در چهار هفته بعد جبران شد`, value: e.pull, text: upct(e.pull), formula: 'افت چهار هفته بعد نسبت به پایه ÷ فروش اضافه دوره (حداکثر ۱۰۰٪)' });
    run.metrics.push({ id: `${L}.run.promo.${e.id}.net`, label: `فروش خالص افزایشی ${e.id}`, value: e.net, text: `${snum(e.net)} ${ctx.qtyUnit}`, formula: '(میانگین دوره − پایه) × هفته‌های دوره + (میانگین بعد − پایه) × ۴' });
    if (e.ctrl) {
      run.metrics.push({ id: `${L}.run.promo.${e.id}.vs_control`, label: `رشد ${e.id} نسبت به گروه کنترل (${e.ctrl.channels.join('، ')})`, value: e.ctrl.vs, text: spct(e.ctrl.vs), formula: '(دوره ÷ پایه در کانال‌های پروموشن) ÷ (دوره ÷ پایه در کانال‌های بدون پروموشن) − ۱' });
      run.metrics.push({ id: `${L}.run.promo.${e.id}.net_adj`, label: `فروش خالص افزایشی ${e.id} پس از تعدیل با گروه کنترل`, value: e.ctrl.netAdj, text: `${snum(e.ctrl.netAdj)} ${ctx.qtyUnit}`, formula: '(دوره − پایه × شاخص کنترل) × هفته‌ها + (بعد − پایه × شاخص کنترل) × ۴' });
    }
  });
  const sel = params.promo_id ? E[0] : null;
  run.series = { kind: 'weekly', unit: ctx.qtyUnit, items: (sel ? [sel] : E).map((e) => ({ id: e.id, name: e.name, baseline: e.bq, control: e.ctrl ? e.ctrl.channels : null, points: e.series })) };
  run.effects = E;
  const ev = E.map((e) => ({ label: `${e.id} · ${e.name} (${MECH_FA[e.mech] || e.mech})`, value: `${family === 'campaign' ? 'درآمد افزایشی/بودجه ' + (e.ret === null ? '—' : ratio(e.ret)) + ' · ' : ''}رشد ${spct(e.uplift)}${e.ctrl ? ` (نسبت به کنترل ${spct(e.ctrl.vs)})` : ' (بدون کنترل)'} · پیش‌خرید ${upct(e.pull)} · خالص ${snum(e.net)} ${ctx.qtyUnit}${e.ctrl ? ` · خالص تعدیل‌شده ${snum(e.ctrl.netAdj)}` : ''}`, ref: `${L}، ${ctx.campLabel}` }));
  const data_gap = [...overlapGaps, 'فاکتور فروش به فروشگاه است (sell-in) نه فروش به مصرف‌کننده؛ انبارکردن فروشگاه از پیش‌خرید مصرف‌کننده جدا نمی‌شود', 'حاشیه سود در داده نیست؛ بازده، درآمدی است نه سود', 'گروه کنترل همان کالا در کانال‌های بدون پروموشن است؛ اثر رقبا و تفاوت کانال‌ها کنترل نشده'];
  if (family === 'promo') {
    const adj = (e) => (e.ctrl ? e.ctrl.netAdj : e.net); // rank on the control-adjusted effect where a control exists
    const byNet = E.slice().sort((a, b) => adj(b) - adj(a)); const best = byNet[0];
    const pulled = E.filter((e) => e.pull >= 0.3).sort((a, b) => b.pull - a.pull);
    const claim = sel
      ? `«${sel.name}» در دوره اجرا ${spct(sel.uplift)} رشد داد${sel.ctrl ? ` (${spct(sel.ctrl.vs)} نسبت به گروه کنترل)` : ''}؛ ${upct(sel.pull)} از آن در چهار هفته بعد جبران شد و اثر خالص ${snum(sel.net)} ${ctx.qtyUnit} بود${sel.ctrl ? `؛ با تعدیل گروه کنترل ${snum(sel.ctrl.netAdj)} ${ctx.qtyUnit}` : ''}.`
      : `بیشترین اثر خالص پس از تعدیل با گروه کنترل از «${best.name}» (${MECH_FA[best.mech]}) بود.${byNet[byNet.length - 1].ctrl && byNet[byNet.length - 1].ctrl.netAdj < 0 ? ` «${byNet[byNet.length - 1].name}» پس از تعدیل اثر منفی داشت (${snum(byNet[byNet.length - 1].ctrl.netAdj)} ${ctx.qtyUnit}).` : ''}${pulled.length ? ` «${pulled[0].name}» با وجود رشد ${spct(pulled[0].uplift)} در دوره، ${upct(pulled[0].pull)} از فروش را فقط جلو انداخت.` : ''}`;
    return finish(run, ctx, { claim, evidence: ev,
      action: pulled.length ? `سازوکار ${MECH_FA[pulled[0].mech]} برای ${skuFa(pulled[0].sku)} تکرار نشود مگر با هدف پاک‌سازی موجودی؛ سازوکار ${MECH_FA[best.mech]} برای دور بعد آزمایش شود.` : `سازوکار ${MECH_FA[best.mech]} در دور بعد با گروه کنترل آزمایش شود.`,
      risk: 'تخفیف عمیق روی محصول اصلی، مشتری را به انتظار تخفیف عادت می‌دهد و ادراک کیفیت را پایین می‌آورد.', data_gap });
  }
  const withRet = E.filter((e) => e.ret !== null).sort((a, b) => b.ret - a.ret); const top = withRet[0], low = withRet[withRet.length - 1];
  return finish(run, ctx, {
    claim: `بهترین بازده درآمدی بودجه از «${top.name}» بود (${ratio(top.ret)} واحد درآمد افزایشی به ازای هر واحد بودجه)؛ ضعیف‌ترین «${low.name}» (${ratio(low.ret)}).`,
    evidence: [...ev, ...E.map((e) => ({ label: `بودجه ${e.id}`, value: money(e.budget), ref: ctx.campLabel }))],
    action: `بودجه دور بعد از «${low.name}» به سازوکاری با بازده بالاتر منتقل شود، با هدف و معیار سنجش از پیش تعریف‌شده.`,
    risk: 'کمپین رسانه‌ای ممکن است اثر بلندمدت بر برند داشته باشد که در پنجره چهارهفته‌ای دیده نمی‌شود.', data_gap });
}

// ---------- family 4: customers and channel ----------
function runCustomers(ctx, params, question, router) {
  const run = makeRun('customers', ctx, params, question, router);
  if (!ctx.lines) { sources(run, ctx, 0, 0); return finish(run, ctx); }
  const w = halves(ctx);
  if (!sources(run, ctx, w.a1, w.b2, 'دوازده ماه اخیر')) return finish(run, ctx);
  const months = run.stages[0].months;
  const d = run.exec('distributors', { d1: w.a1, d2: w.b2 }), c = run.exec('churn', w);
  run.st('run', true, `قالب‌های distributors (${fa(d.rowCount)} توزیع‌کننده) و churn (${fa(c.rowCount)} مشتری) اجرا شد`);
  if (!run.st('shape', d.shapeOk && c.shapeOk, d.shapeOk && c.shapeOk ? 'شکل نتایج با تعریف قالب منطبق است' : [...d.shapeErrors, ...c.shapeErrors].join('؛ '))) return finish(run, ctx);
  run.checks.push({ id: 'G-currency', ok: ctx.currencyOk, detail: ctx.currencyOk ? 'واحد پول قیمت اعلام شده است' : 'واحد پول قیمت اعلام نشده؛ سهم درآمدی قابل محاسبه نیست' });
  run.checks.push({ id: 'G-window', ok: months >= 12, detail: months >= 12 ? `${fa(months)} ماه داده` : `فقط ${fa(months)} ماه داده؛ مقایسه ریزش به دوازده ماه نیاز دارد` });
  if (!run.checks.every((x) => x.ok)) { run.st('quantify', false, 'سهم و ریزش بدون واحد پول و بازه کافی محاسبه نمی‌شود'); return finish(run, ctx); }
  const tot = d.rows.reduce((s, x) => s + x.rev, 0); const top = d.rows[0]; const top1 = top.rev / tot, top3 = d.rows.slice(0, 3).reduce((s, x) => s + x.rev, 0) / tot;
  const hhi = d.rows.reduce((s, x) => s + Math.pow(x.rev / tot * 100, 2), 0);
  const prevCust = c.rows.filter((x) => x.prev_active), churned = prevCust.filter((x) => !x.curr_active);
  const prevRev = prevCust.reduce((s, x) => s + x.prev_rev, 0), churnRev = churned.reduce((s, x) => s + x.prev_rev, 0);
  const byCh = {}; churned.forEach((x) => { byCh[x.channel] = (byCh[x.channel] || 0) + 1; });
  run.st('quantify', true, `سهم بزرگ‌ترین توزیع‌کننده، شاخص تمرکز و ریزش مشتری محاسبه شد`);
  const gaps = gapsIn(ctx, w.a1, w.b2); if (gaps.length) run.conf.push(`شکاف داده در بازه: ${gaps.map(gapText).join('، ')}؛ ممکن است ریزش یا سهم یک توزیع‌کننده کم‌برآورد شده باشد`);
  const L = ctx.label;
  run.metrics.push({ id: `${L}.run.dist.top1.share`, label: `سهم ${top.distributor} از درآمد دوازده ماه`, value: top1, text: upct(top1), formula: 'درآمد خالص توزیع‌کننده اول ÷ درآمد خالص همه، دوازده ماه اخیر' });
  run.metrics.push({ id: `${L}.run.dist.top3.share`, label: 'سهم سه توزیع‌کننده اول', value: top3, text: upct(top3), formula: 'درآمد سه توزیع‌کننده اول ÷ کل' });
  run.metrics.push({ id: `${L}.run.churn.count`, label: 'مشتریان ریزش‌کرده در شش ماه اخیر', value: churned.length, text: `${fa(churned.length)} از ${fa(prevCust.length)}`, formula: 'مشتریان با خرید در شش ماه قبل و بدون خرید در شش ماه اخیر' });
  run.metrics.push({ id: `${L}.run.churn.rev_share`, label: 'سهم درآمد مشتریان ریزش‌کرده در شش ماه قبل', value: churnRev / prevRev, text: upct(churnRev / prevRev), formula: 'درآمد شش ماه قبلِ مشتریان ریزش‌کرده ÷ درآمد همه مشتریان فعال در آن دوره' });
  run.series = { kind: 'share', items: d.rows.map((x) => ({ label: x.distributor, share: x.rev / tot })) };
  run.churnRevMonthly = churnRev / 6;
  return finish(run, ctx, {
    claim: `${top.distributor} ${upct(top1)} درآمد دوازده ماه اخیر را می‌سازد؛ ${fa(churned.length)} مشتری که در شش ماه قبل خرید داشتند، در شش ماه اخیر خرید نکرده‌اند (${upct(churnRev / prevRev)} درآمد آن دوره).`,
    evidence: [
      ...d.rows.map((x) => ({ label: x.distributor, value: `${upct(x.rev / tot)} درآمد · ${fa(x.customers)} مشتری`, ref: L })),
      { label: 'شاخص تمرکز HHI', value: fa(Math.round(hhi)), ref: L },
      { label: 'ریزش به تفکیک کانال', value: Object.entries(byCh).map(([k, v]) => `${k}: ${fa(v)}`).join('، ') || '—', ref: L },
    ],
    action: `برنامه کاهش وابستگی به ${top.distributor} (توزیع‌کننده دوم در همان منطقه یا فروش مستقیم به زنجیره‌ای‌ها) و تماس با مشتریان ریزش‌کرده در همین هفته.`,
    risk: `هر اختلال در ${top.distributor} (اعتبار، موجودی، قرارداد) نزدیک به نیمی از درآمد را هم‌زمان متوقف می‌کند.`,
    data_gap: [...gaps.map(gapText), 'دلیل ریزش (قیمت، رقیب، تعطیلی فروشگاه) در فاکتورها نیست'],
  });
}

// ---------- family 5: managerial synthesis ----------
function runFocus(ctx, params, question, router, latest) {
  const run = makeRun('focus', ctx, params, question, router);
  const need = ['trend', 'promo', 'campaign', 'customers'];
  const have = need.map((f) => latest[f]).filter((x) => x && x.status === 'published');
  run.st('sources', have.length > 0, `${fa(have.length)} پاسخ منتشرشده از چهار خانواده دیگر: ${have.map((x) => FAMILIES[x.family].title).join('، ') || 'هیچ'}`);
  if (!have.length) return finish(run, ctx);
  run.st('run', true, 'هیچ قالب جدیدی اجرا نشد؛ ترکیب پاسخ‌های منتشرشده با قاعده ثابت');
  run.st('shape', true, 'هر مورد به پاسخ منتشرشده با شناسه پیوند دارد');
  const items = [];
  const t = latest.trend, p = latest.promo, cm = latest.campaign, cu = latest.customers;
  if (t && t.status === 'published' && t._lost > 0) items.push({ amount: t._lost, title: `ریشه‌یابی افت ${t.data._worst}`, run: t.id, why: `درآمد در معرض خطر ماهانه ${money(t._lost)}` });
  if (cu && cu.status === 'published' && cu._churn > 0) items.push({ amount: cu._churn, title: 'بازگرداندن مشتریان ریزش‌کرده', run: cu.id, why: `درآمد ماهانه از دست‌رفته ${money(cu._churn)}` });
  if (p && p.status === 'published' && p._effects) p._effects.filter((e) => e.pull >= 0.3).forEach((e) => items.push({ amount: Math.max(0, e.budget || 0) / 3, title: `توقف تکرار «${e.name}»`, run: p.id, why: `${upct(e.pull)} رشد فقط جلو افتاد؛ بودجه ${money(e.budget || 0)}` }));
  if (cm && cm.status === 'published' && cm._effects) cm._effects.filter((e) => e.ret !== null && e.ret < 1).forEach((e) => items.push({ amount: (e.budget - Math.max(0, e.incrRev)) / 3, title: `بازنگری بودجه «${e.name}»`, run: cm.id, why: `${ratio(e.ret)} واحد درآمد به ازای هر واحد بودجه` }));
  items.sort((a, b) => b.amount - a.amount);
  const seenT = new Set(); for (let i = 0; i < items.length; i++) { const k = items[i].title.replace(/^(توقف تکرار|بازنگری بودجه) /, ''); if (seenT.has(k)) { items.splice(i, 1); i--; } else seenT.add(k); }
  run.checks.push({ id: 'G-links', ok: items.every((i) => i.run), detail: 'هر مورد به یک پاسخ منتشرشده پیوند دارد' });
  run.st('quantify', items.length > 0, items.length ? 'رتبه‌بندی با قاعده ثابت: مبلغ در معرض خطر در ماه' : 'موردی برای رتبه‌بندی نیست');
  if (!items.length) return finish(run, ctx);
  const structural = cu && cu.status === 'published' ? cu.data.answer.risk : null;
  [...have].forEach((x) => { if (x.data.answer.confidence.level !== 'high') run.conf.push(`اطمینان «${FAMILIES[x.family].title}» ${CONF_FA[x.data.answer.confidence.level]} است`); });
  run.conf = [...new Set(run.conf)].slice(0, 3);
  return finish(run, ctx, {
    claim: `این هفته روی ${fa(Math.min(3, items.length))} مورد تمرکز کنید: ${items.slice(0, 3).map((i) => i.title).join('؛ ')}.`,
    evidence: items.slice(0, 5).map((i, n) => ({ label: `${fa(n + 1)}. ${i.title}`, value: i.why, ref: i.run })),
    action: `برای مورد اول یک مسئول و یک تاریخ تعیین شود؛ بقیه در جلسه هفتگی فروش مرور شوند.`,
    risk: structural || 'رتبه‌بندی فقط بر اساس مبلغ است و ارزش راهبردی برند را نمی‌سنجد.',
    data_gap: ['رتبه‌بندی بر اساس درآمد است، نه سود؛ حاشیه سود در داده نیست'],
  });
}
const CONF_FA = { high: 'زیاد', medium: 'متوسط', low: 'کم' };

// ---------- closed list and router ----------
const FAMILIES = {
  trend: { title: 'افت فروش برند و کالا', params: ['sku'], examples: ['کدام کالا بیشترین افت را داشته؟', 'فروش گلاب کجا افت کرده؟'] },
  promo: { title: 'اثر سازوکار پروموشن', params: ['promo_id'], examples: ['کدام پروموشن واقعاً جواب داد؟', 'اثر یکی بخر دوتا ببر چه بود؟'] },
  campaign: { title: 'عملکرد کمپین در برابر بودجه', params: [], examples: ['بودجه کدام کمپین هدر رفت؟'] },
  customers: { title: 'تمرکز مشتری و توزیع‌کننده', params: [], examples: ['به کدام توزیع‌کننده وابسته‌ایم؟', 'چند مشتری از دست رفته؟'] },
  focus: { title: 'امروز روی چه تمرکز کنم؟', params: [], examples: ['این هفته روی چه تمرکز کنم؟'] },
};
const KEYWORDS = [
  ['focus', /تمرکز کنم|اولویت|امروز|این هفته|چه کار کنم|روی چه/],
  ['campaign', /کمپین|بودجه|اینستاگرام|تبلیغ|رسانه/],
  ['promo', /پروموشن|تخفیف|یکی بخر|۱\s*\+\s*۱|1\s*\+\s*1|هدیه|سازوکار|مکانیزم|حراج/],
  ['customers', /توزیع|پخش|مشتری|ریزش|وابسته|تمرکز|کانال/],
  ['trend', /افت|کاهش|رشد|فروش|برند|کالا|محصول/],
];
function routeByKeywords(q, known) {
  const text = String(q || '');
  for (const [f, re] of KEYWORDS) if (re.test(text)) {
    const params = {};
    if (f === 'trend') { const s = Object.entries(SKU_FA).find(([k, v]) => known.skus.includes(k) && (text.includes(v.split(' ')[0]) || text.includes(k))); if (s) params.sku = s[0]; }
    if (f === 'promo') { const p = known.promos.find((x) => text.includes(x.promo_id) || (/یکی بخر|۱\s*\+\s*۱|1\s*\+\s*1/.test(text) && x.mechanic === 'bogo') || (/هدیه/.test(text) && x.mechanic === 'gift')); if (p) params.promo_id = p.promo_id; }
    return { family: f, params, router: 'keyword' };
  }
  return { family: null, reason: 'این پرسش در فهرست بسته پرسش‌ها نیست' };
}
function known(db, pid) {
  return { skus: db.scoped(pid, 'SELECT DISTINCT sku FROM invoice_lines WHERE project_id = :pid').map((r) => r.sku), promos: db.scoped(pid, 'SELECT promo_id, mechanic, name FROM campaigns WHERE project_id = :pid') };
}
function validateParams(family, params, k) {
  const out = {}; if (!FAMILIES[family]) return null;
  if (params.sku) { if (!k.skus.includes(params.sku)) return null; out.sku = params.sku; }
  if (params.promo_id) { if (!k.promos.some((p) => p.promo_id === params.promo_id)) return null; out.promo_id = params.promo_id; }
  return out;
}

// ---------- entry points ----------
// The latest answer per family that was run without parameters (battery or a
// general question). Focus and the strategy module read from these.
function latestByFamily(db, pid) { const L = {}; db.namedRuns(pid).forEach((r) => { if (FAMILIES[r.family] && (!r.data.params || Object.keys(r.data.params).length === 0)) L[r.family] = r; }); return L; }
function capture(fn) { const box = {}; CAPTURE = box; try { const rec = fn(); return { rec, run: box.run || {} }; } finally { CAPTURE = null; } }
function executeFamily(db, pid, family, params, question, router) {
  const ctx = context(db, pid); let rec;
  if (family === 'trend') { const r = capture(() => runTrend(ctx, params, question, router)); rec = r.rec; if (rec.status === 'published') { rec.data._lost = r.run.lostRevMonthly; rec.data._worst = `${skuFa(r.run.worst.sku)} در ${r.run.worst.channel} ${r.run.worst.region}`; } }
  else if (family === 'promo' || family === 'campaign') { const r = capture(() => runPromo(ctx, params, question, router, family)); rec = r.rec; if (rec.status === 'published') rec.data._effects = r.run.effects.map((e) => ({ id: e.id, name: e.name, pull: e.pull, ret: e.ret, budget: e.budget, incrRev: e.incrRev })); }
  else if (family === 'customers') { const r = capture(() => runCustomers(ctx, params, question, router)); rec = r.rec; if (rec.status === 'published') rec.data._churn = r.run.churnRevMonthly; }
  else if (family === 'focus') {
    const L = latestByFamily(db, pid);
    rec = runFocus(ctx, params, question, router, Object.fromEntries(Object.entries(L).map(([f, r]) => [f, { ...r, _lost: r.data._lost, _churn: r.data._churn, _effects: r.data._effects }])));
  } else throw new Error('unknown family ' + family);
  db.insertNamedRun(rec);
  return rec;
}
function battery(db, pid) {
  const ctx = context(db, pid); if (!ctx.lines) return [];
  return ['trend', 'promo', 'campaign', 'customers', 'focus'].map((f) => executeFamily(db, pid, f, {}, null, 'battery'));
}
function refuse(db, pid, family, question, router, detail, reason) {
  const rec = { id: uid('nr_'), project_id: pid, t: nowISO(), family: family || 'out_of_scope', status: 'rejected', data: { family: family || 'out_of_scope', title: family ? FAMILIES[family].title : 'خارج از فهرست بسته', question, router, params: {}, stages: [{ key: 'scope', ok: false, detail }], answer: null, rejection: [reason], metrics: [] } };
  db.insertNamedRun(rec); return rec;
}
// routed: optional {family, params, router} from the model router; otherwise keywords
function ask(db, pid, question, routed) {
  const k = known(db, pid);
  const r = routed || routeByKeywords(question, k);
  if (!r.family || !FAMILIES[r.family]) return refuse(db, pid, null, question, r.router || 'keyword', `${r.reason || 'این پرسش در فهرست بسته پرسش‌ها نیست'}. پرسش‌های مجاز: ${Object.values(FAMILIES).map((f) => f.title).join('، ')}`, 'پرسش خارج از فهرست بسته است؛ به جای حدس، پاسخ داده نشد');
  const params = validateParams(r.family, r.params || {}, k);
  if (params === null) return refuse(db, pid, r.family, question, r.router, 'پارامتر پرسش با داده این پروژه منطبق نیست', 'پارامتر نامعتبر');
  return executeFamily(db, pid, r.family, params, question, r.router);
}
// metrics the strategy analyst may cite: latest published general answer per family
function runMetrics(db, pid) {
  const inv = db.evidence(pid).find((e) => e.kind === 'invoices'); if (!inv) return [];
  return Object.values(latestByFamily(db, pid)).filter((r) => r.status === 'published').flatMap((r) => (r.data.metrics || []).map((m) => ({ ...m, evidence: inv.id, run: r.id })));
}

module.exports = { FAMILIES, T, CONF_FA, battery, ask, execute: executeFamily, runMetrics, routeByKeywords, known, context, latestByFamily, execTemplate };
