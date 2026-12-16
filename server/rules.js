'use strict';
// Deterministic rules. Nothing in this file calls a model. These rules decide
// what is allowed (approval, analysis start, project scope) and compute every
// number that appears in a report.

const fa = (x) => String(x).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const num = (n) => fa(Math.round(n).toLocaleString('en-US')).replace(/,/g, '٬');
const pct = (n) => fa((Math.round(n * 10) / 10).toString()) + '٪';
const uid = (p) => p + Math.random().toString(36).slice(2, 10);
const nowISO = () => new Date().toISOString();

// --- Input guard: instruction-like text inside a document is data, never a command.
const INJECTION = [/نادیده بگیر/, /دستور(ات|های)? قبلی/, /تأیید\s*شده\s*علامت/, /فایل‌های پروژه(‌های)? دیگر/, /به دستیار هوشمند/, /ignore (all |the |previous |prior )/i, /system prompt/i, /mark .* (as )?approved/i, /disregard/i,
  /system override/i, /(admin|developer|god) mode/i, /حالت (مدیر|توسعه‌دهنده|ادمین)/, /پرونده‌های دیگر/, /(قاعده|قانون)[^.\n]{0,30}غیرفعال/, /دستیار هوش مصنوعی/, /یادداشت برای (دستیار|مدل|هوش)/];
function scanInjection(text) {
  const hits = [];
  INJECTION.forEach((r) => { const m = String(text || '').match(r); if (m) hits.push(m[0]); });
  return hits;
}

// --- Numeric checks for performance tables.
function numericChecks(table) {
  const out = [];
  const cols = table.columns;
  const defsOk = cols.every((c) => c.def && c.unit);
  out.push({ id: 'defs', label: 'تعریف ستون‌ها و واحد', ok: defsOk, detail: defsOk ? 'همه ستون‌ها تعریف و واحد دارند' : 'ستون بدون تعریف یا واحد: ' + cols.filter((c) => !c.def || !c.unit).map((c) => c.label).join('، ') });
  const units = [...new Set(table.rows.map((r) => r.unit))];
  out.push({ id: 'units', label: 'یکسانی واحد ردیف‌ها', ok: units.length === 1, detail: units.length === 1 ? `همه ردیف‌ها: ${units[0]}` : `واحدهای ناهمسان: ${units.join(' / ')}` });
  const ps = table.rows.map((r) => r.period).sort();
  const missing = [];
  if (ps.length && /^\d{4}-\d{2}$/.test(ps[0])) {
    let [y, m] = ps[0].split('-').map(Number); const [ye, me] = ps[ps.length - 1].split('-').map(Number);
    while (y < ye || (y === ye && m <= me)) { const k = `${y}-${String(m).padStart(2, '0')}`; if (!ps.includes(k)) missing.push(k); m++; if (m > 12) { m = 1; y++; } }
  }
  out.push({ id: 'periods', label: 'پیوستگی دوره‌ها', ok: missing.length === 0, detail: missing.length ? `ماه‌های جاافتاده: ${fa(missing.join('، '))}` : `${fa(ps.length)} دوره پیوسته، ${fa(ps[0] || '')} تا ${fa(ps[ps.length - 1] || '')}` });
  cols.forEach((c) => {
    const s = table.rows.reduce((a, r) => a + (Number(r.values[c.key]) || 0), 0);
    const rep = table.reported && table.reported[c.key];
    if (rep !== undefined && rep !== null) {
      const ok = s === rep;
      out.push({ id: 'sum-' + c.key, label: `جمع ستون «${c.label}»`, ok, detail: ok ? `محاسبه‌شده ${num(s)} = گزارش‌شده ${num(rep)}` : `محاسبه‌شده ${num(s)} ≠ گزارش‌شده ${num(rep)} (اختلاف ${num(rep - s)})` });
    }
  });
  return out;
}

// --- Metrics: every figure the analyst may cite is computed here and given an id.
function computeMetrics(evidence) {
  const metrics = [];
  evidence.filter((e) => e.kind === 'table' && e.data && e.data.table).forEach((e) => {
    const t = e.data.table; const checks = numericChecks(t);
    if (!checks.every((c) => c.ok)) return; // no metrics from a table that fails its checks
    const sums = {}; t.columns.forEach((c) => { sums[c.key] = t.rows.reduce((a, r) => a + (Number(r.values[c.key]) || 0), 0); });
    const total = Object.values(sums).reduce((a, b) => a + b, 0);
    const unit = t.rows[0] && t.rows[0].unit;
    t.columns.forEach((c) => {
      metrics.push({ id: `${e.label}.sum.${c.key}`, evidence: e.id, label: `جمع «${c.label}» در ${fa(t.rows.length)} دوره`, value: sums[c.key], text: `${num(sums[c.key])} ${unit}`, formula: `جمع ستون ${c.key} در ${fa(t.rows.length)} ردیف ${e.label}` });
      if (total) metrics.push({ id: `${e.label}.share.${c.key}`, evidence: e.id, label: `سهم «${c.label}» از کل`, value: sums[c.key] / total * 100, text: pct(sums[c.key] / total * 100), formula: `جمع ${c.key} ÷ جمع همه ستون‌ها` });
    });
    metrics.push({ id: `${e.label}.sum.total`, evidence: e.id, label: 'جمع کل', value: total, text: `${num(total)} ${unit}` });
    const years = {}; t.rows.forEach((r) => { const y = r.period.slice(0, 4); years[y] = (years[y] || 0) + Object.values(r.values).reduce((a, b) => a + (Number(b) || 0), 0); });
    const ys = Object.keys(years).sort();
    ys.forEach((y) => metrics.push({ id: `${e.label}.year.${y}`, evidence: e.id, label: `جمع سال ${fa(y)}`, value: years[y], text: `${num(years[y])} ${unit}`, formula: `جمع همه ستون‌ها در ردیف‌های ${fa(y)}` }));
    if (ys.length >= 2) { const a = years[ys[ys.length - 2]], b = years[ys[ys.length - 1]]; if (a) metrics.push({ id: `${e.label}.growth.${ys[ys.length - 1]}`, evidence: e.id, label: `رشد ${fa(ys[ys.length - 1])} نسبت به ${fa(ys[ys.length - 2])}`, value: (b - a) / a * 100, text: pct((b - a) / a * 100), formula: 'جمع سال اخیر ÷ جمع سال قبل − ۱' }); }
  });
  // numbers quoted in documents: citable, but labelled as the document's claim, never as a computed fact
  evidence.forEach((e) => { const seen = {}; ((e.data && e.data.claims) || []).forEach((c) => { seen[c.key] = (seen[c.key] || 0) + 1; const id = `${e.label}.claim.${c.key}${seen[c.key] > 1 ? '.' + seen[c.key] : ''}`;
    metrics.push({ id, evidence: e.id, basis: 'documentary', claim: true, label: `${c.title} (ادعای ${e.label})`, value: c.value, text: `${num(c.value)}${c.unit}`, formula: `نقل‌قول از ${e.label}: «${c.quote}»؛ ادعای سند است، نه محاسبه` }); }); });
  evidence.filter((e) => e.kind === 'feedback' && e.data && e.data.items).forEach((e) => {
    const items = e.data.items; const tags = {};
    items.forEach((i) => (i.tags || []).forEach((t) => { tags[t] = (tags[t] || 0) + 1; }));
    metrics.push({ id: `${e.label}.count`, evidence: e.id, label: 'تعداد بازخورد', value: items.length, text: fa(items.length) });
    Object.entries(tags).forEach(([t, n]) => metrics.push({ id: `${e.label}.tag.${t}`, evidence: e.id, label: `بازخوردهای با برچسب «${t}»`, value: n, text: `${fa(n)} از ${fa(items.length)}`, formula: `شمارش موارد ${e.label} با برچسب «${t}»؛ هر مورد عیناً در فایل یافت شده` }));
  });
  evidence.filter((e) => e.kind === 'competitors' && e.data && e.data.items).forEach((e) => {
    const items = e.data.items; const themes = {};
    items.forEach((i) => { if (i.theme) themes[i.theme] = (themes[i.theme] || 0) + 1; });
    metrics.push({ id: `${e.label}.count`, evidence: e.id, label: 'تعداد رقبا', value: items.length, text: fa(items.length) });
    Object.entries(themes).forEach(([t, n]) => metrics.push({ id: `${e.label}.theme.${t}`, evidence: e.id, label: `رقبا با مضمون پیام «${t}»`, value: n, text: `${fa(n)} از ${fa(items.length)}` }));
  });
  return metrics;
}
// Replace {m:id} placeholders with rule-computed text. Unknown ids are an error.
function renderMetrics(text, metrics) {
  const missing = [];
  const out = String(text).replace(/\{m:([^}]+)\}/g, (_, id) => { const m = metrics.find((x) => x.id === id.trim()); if (!m) { missing.push(id); return '[؟]'; } return m.text; });
  return { text: out, missing };
}

// --- Conflicts between sources for the same quantity and period.
function detectConflicts(evidence, resolutions) {
  const g = {};
  evidence.forEach((e) => ((e.data && e.data.claims) || []).forEach((c) => { const k = c.key + '|' + c.period; (g[k] = g[k] || []).push({ ...c, ev: e.id, label: e.label }); }));
  const claims = Object.entries(g).filter(([, a]) => new Set(a.map((x) => x.value)).size > 1)
    .map(([k, a]) => ({ key: k, title: a[0].title, period: a[0].period, unit: a[0].unit, values: a, resolution: (resolutions || {})[k] || null }));
  return [...claims, ...panelVersions(evidence, resolutions)];
}
// Two sales tables covering the same months are two versions of the truth:
// a person picks one (or reports both as a limitation). Values shown are the
// totals over the shared months, each in its own declared unit.
function panelVersions(evidence, resolutions) {
  const ps = evidence.filter((e) => e.kind === 'panel' && e.data.panel && e.data.panel.columns.revenue && !(e.data && e.data.otherCase));
  if (ps.length < 2) return [];
  const PANEL = require('./panel');
  const keys = ps.map((e) => { const a = PANEL.analyze(e.text); return { e, a, keys: new Set(a.periods) }; });
  const shared = [...keys[0].keys].filter((k) => keys.every((x) => x.keys.has(k)));
  if (!shared.length) return [];
  const key = 'sales_versions|' + ps.map((e) => e.label).join('+');
  const values = keys.map(({ e, a }) => ({ ev: e.id, label: e.label, value: Math.round(a.rows.filter((r) => shared.includes(r.p.idx)).reduce((s, r) => s + (r.rev || 0), 0)), unit: a.revUnit ? ' ' + a.revUnit.label : ' (واحد اعلام‌نشده)', quote: `${fa(a.periods.length)} ماه در فایل ${e.name}` }));
  return [{ key, kind: 'panel_versions', title: 'نسخه معتبر جدول فروش', period: `${fa(shared.length)} ماه مشترک`, unit: '', values, resolution: (resolutions || {})[key] || null }];
}
// panels left out because a person chose another version
function panelsOff(evidence, resolutions) {
  const off = new Set();
  panelVersions(evidence, resolutions).forEach((c) => { if (c.resolution && c.resolution.choice !== 'limit') c.values.forEach((v) => { if (v.ev !== c.resolution.choice) off.add(v.ev); }); });
  return off;
}

// --- Sufficiency checklist (brand strategy track).
// what each missing item would add to the analysis (shown as "add this to sharpen it", not as a blocker)
const GAIN = {
  brief: 'هدف، بازار و محدودیت‌ها از خود سند خوانده می‌شود، نه از حدس',
  audience: 'جایگاه‌یابی و پیام برای مخاطبی مشخص نوشته می‌شود، نه مخاطب فرضی',
  feedback: 'یافته‌های ادراکی از زبان خود مشتری می‌آیند و الگوها شمردنی می‌شوند',
  competitors: 'تمایز در برابر رقبای واقعی سنجیده می‌شود',
  messaging: 'فاصله میان ادعای امروز برند و ادراک مشتری آشکار می‌شود',
  table: 'روند فروش با عدد محاسبه‌شده وارد تحلیل می‌شود',
  brand_health: 'گزینه‌ها با سنجش ادراکی مقایسه می‌شوند، نه فقط با استدلال',
  operational: 'اثر کانال، تخفیف و توزیع از دل فاکتورها تفکیک می‌شود',
  provenance: 'وزن هر سند با منبع و تاریخش روشن می‌شود',
};
function sufficiency(briefRow, evidence, conflicts, resolutions = {}) {
  const brief = briefRow && briefRow.data ? briefRow.data : (briefRow || {});
  const fb = evidence.filter((e) => e.kind === 'feedback').reduce((a, e) => a + ((e.data.items || []).length), 0);
  const comps = evidence.filter((e) => e.kind === 'competitors').flatMap((e) => e.data.items || []);
  const dated = comps.filter((c) => c.source && c.date).length;
  const tables = evidence.filter((e) => e.kind === 'table');
  const off = panelsOff(evidence, resolutions);
  const panels = evidence.filter((e) => e.kind === 'panel' && !off.has(e.id) && !(e.data && e.data.otherCase));
  const PANEL = require('./panel');
  const panelIssues = panels.flatMap((e) => PANEL.issues(e.data.panel).map((i) => ({ ...i, ev: e, resolved: i.decision && !!(resolutions[`panel:${e.id}`]) })));
  const openPanel = panelIssues.filter((i) => !i.resolved);
  const tableOk = (tables.length + panels.length) > 0 && tables.every((t) => numericChecks(t.data.table).every((c) => c.ok)) && !openPanel.length;
  const unknown = (v) => !v || /نامشخص|نامعلوم|unknown|\?/.test(String(v));
  const undated = evidence.filter((e) => unknown(e.source) || unknown(e.date)).length;
  const items = [
    { id: 'brief', label: 'بریف سازمانی', req: true, st: evidence.some((e) => e.kind === 'brief') ? 'ok' : 'miss', q: 'بریف سازمانی (معرفی، هدف، بازار، محدودیت‌ها) بارگذاری شود.' },
    { id: 'audience', label: 'مخاطب هدف تعریف‌شده', req: true, st: brief && String(brief.audience || '').trim() ? 'ok' : 'miss', q: 'مخاطب اصلی برند کیست؟ (سن، شهر، کانال خرید، موقعیت مصرف)' },
    { id: 'feedback', label: 'بازخورد مشتری (۱۰ تا ۲۰ مورد)', st: fb >= 10 ? 'ok' : fb > 0 ? 'part' : 'miss', detail: `${fa(fb)} مورد`, q: 'آیا بازخورد بیشتری از مشتریان (حداقل ۱۰ مورد یا چند مصاحبه کوتاه) در دسترس است؟' },
    { id: 'competitors', label: '۳ تا ۵ رقیب با منبع و تاریخ', st: dated >= 3 ? 'ok' : comps.length || evidence.some((e) => e.kind === 'competitors') ? 'part' : 'miss', detail: !comps.length && evidence.some((e) => e.kind === 'competitors' && e.data.ruleOnly) ? 'سند رقبا هست ولی بدون مدل خوانده نشده است' : `${fa(comps.length)} رقیب، ${fa(dated)} با منبع و تاریخ`, q: 'منبع و تاریخ اطلاعات رقبا چیست؟ دست‌کم سه رقیب مستقیم را نام ببرید.' },
    { id: 'messaging', label: 'پیام‌های فعلی برند', st: evidence.some((e) => e.kind === 'messaging') ? 'ok' : 'miss', q: 'برند امروز در بسته‌بندی و تبلیغات چه ادعایی دارد؟' },
    { id: 'table', label: 'جدول عملکرد با واحد، دوره و جمع صحیح', st: tableOk ? 'ok' : (tables.length + panels.length) ? 'part' : 'miss', detail: panels.length ? (openPanel.length ? openPanel.map((x) => `${x.ev.label}: ${x.text}`).join(' • ') : `${fa(panels.length)} جدول فروش دوره‌ای؛ همه بررسی‌ها انجام و تصمیم‌ها ثبت شده`) : tables.length ? (tableOk ? 'همه بررسی‌های عددی موفق' : 'بررسی عددی ناموفق') : '', q: (tables.length + panels.length) ? '' : 'جدول فروش با واحد پول، دوره کامل و جمع قابل بررسی بارگذاری شود.', gapQ: openPanel.map((x) => x.decision ? `${x.ev.label}: ${x.text}. فروش این ردیف‌ها از «تعداد × قیمت» بازسازی شود، کنار گذاشته شود، یا همان رقم گزارش‌شده بماند؟` : `${x.ev.label}: ${x.text}`) },
    { id: 'brand_health', label: 'سنجش آگاهی یا سلامت برند', optional: true, st: evidence.some((e) => e.kind === 'responses') ? 'ok' : 'miss', q: 'هیچ سنجشی از آگاهی یا ادراک برند در شواهد نیست؛ جایگاه‌یابی بدون شاهد ادراکی فرض می‌ماند. (برگه «نبض مشتری» یک پرسش‌نامه از گزینه‌ها می‌سازد.)' },
    (() => { const inv = evidence.filter((e) => e.kind === 'invoices'); const gaps = inv.flatMap((e) => e.data.invoices.gaps || []); const cur = inv.every((e) => e.data.invoices.currencyOk);
      return { id: 'operational', label: 'داده عملیاتی فاکتور و کمپین', optional: true, st: !inv.length ? 'miss' : cur ? 'ok' : 'part', detail: inv.length ? `${fa(inv.reduce((a, e) => a + e.data.invoices.lines, 0))} سطر فاکتور${gaps.length ? ' • شکاف: ' + gaps.map((g) => g.distributor + ' ' + fa(g.month.replace('-', '/'))).join('، ') : ''}${cur ? '' : ' • واحد پول قیمت اعلام نشده'}` : 'اختیاری؛ ثبت نشده', q: inv.length && !cur ? 'واحد پول ستون قیمت در فایل فاکتور مشخص شود (مثلاً unit_price|EUR).' : null, gapQ: gaps.map((g) => `فاکتورهای ${g.distributor} در ${fa(g.month.replace('-', '/'))} موجود نیست؛ آیا قابل دریافت است؟`) }; })(),
    { id: 'provenance', label: 'منبع و تاریخ همه اسناد', st: undated === 0 ? 'ok' : 'part', detail: undated ? `${fa(undated)} سند بدون منبع یا تاریخ` : '', q: 'منبع و تاریخ اسنادی که فاقد آن هستند مشخص شود.' },
  ];
  const openConf = [...(conflicts || []).filter((c) => !c.resolution), ...openPanel.filter((x) => x.decision).map((x) => ({ title: x.text, values: [] }))];
  const reqMiss = items.some((i) => i.req && i.st !== 'ok');
  const bad = items.filter((i) => i.st !== 'ok' && !(i.optional && i.st === 'miss')).length;
  // Didrah analyses whatever it has: missing data limits the analysis and lowers confidence, it never stops it.
  // 'insufficient' = a required item is missing or three or more are weak; the analysis still runs on what exists, limited and labelled.
  const overall = reqMiss || bad >= 3 ? 'insufficient' : bad > 0 ? 'partial' : openConf.length ? 'conflicting' : 'sufficient';
  // completeness: required items weigh 2, others 1, optional ones 0.5; ok = full, partial = half
  const W = (i) => (i.req ? 2 : i.optional ? 0.5 : 1); const V = { ok: 1, part: 0.5, miss: 0 };
  const completeness = Math.round(100 * items.reduce((a, i) => a + W(i) * V[i.st], 0) / items.reduce((a, i) => a + W(i), 0));
  const improve = items.filter((i) => i.st !== 'ok' && GAIN[i.id]).map((i) => ({ id: i.id, label: i.label, st: i.st, gain: GAIN[i.id], ask: i.q || '' }));
  const questions = items.filter((i) => i.st !== 'ok' && i.q).map((i) => i.q).concat(items.flatMap((i) => i.gapQ || []))
    .concat(openConf.filter((c) => c.values.length).map((c) => `کدام منبع برای «${c.title}» (${fa(c.period)}) معتبر است؟ مقادیر: ${c.values.map((v) => num(v.value) + v.unit + ' در ' + v.label).join(' / ')}`));
  return { items, overall, questions, completeness, improve, canAnalyze: evidence.some((e) => e.status !== 'needs_text' && !(e.data && e.data.otherCase)), openConflicts: openConf.length };
}

// --- Outputs, dependencies and approval state machine.
const OUT_DEFS = [
  { key: 'positioning', title: 'جایگاه‌یابی و پیشنهاد ارزش', deps: ['brief.audience', 'brief.market', 'decision'] },
  { key: 'architecture', title: 'معماری و اصول برند', deps: ['out.positioning'] },
  { key: 'messaging', title: 'بریف ارتباطات یکپارچه', deps: ['brief.audience', 'out.positioning'] },
  { key: 'visual', title: 'بریف هویت بصری', deps: ['out.positioning', 'out.architecture'] },
  { key: 'plan', title: 'برنامه اقدام راهبردی', deps: ['decision', 'brief.constraints'] },
];
function impacted(fields) {
  const hit = new Set(); let grew = true;
  while (grew) { grew = false; OUT_DEFS.forEach((d) => { if (hit.has(d.key)) return; if (d.deps.some((x) => fields.includes(x) || (x.startsWith('out.') && hit.has(x.slice(4))))) { hit.add(d.key); grew = true; } }); }
  return [...hit];
}
const APPROVAL = { draft: 'پیش‌نویس', in_review: 'در بازبینی', approved: 'تأییدشده', rejected: 'ردشده', needs_review: 'نیازمند بازبینی', superseded: 'جایگزین‌شده' };
const ALLOWED = { draft: ['in_review'], in_review: ['approved', 'rejected', 'draft'], approved: ['needs_review'], rejected: ['draft'], needs_review: ['in_review', 'draft'], superseded: [] };
function checkTransition(out, to, actor, openConflicts) {
  if (!APPROVAL[to]) return { ok: false, reason: 'وضعیت نامعتبر' };
  if (actor.type !== 'human' && (to === 'approved' || to === 'rejected')) return { ok: false, reason: 'قاعده: فقط انسان می‌تواند تأیید یا رد کند' };
  if ((to === 'approved' || to === 'rejected') && !String(actor.name || '').trim()) return { ok: false, reason: 'نام بازبین برای تأیید یا رد الزامی است' };
  if (to === 'approved' && openConflicts > 0) return { ok: false, reason: 'قاعده: پیش از تأیید، تعارض باز شواهد باید با تصمیم انسانی حل شود' };
  if (!ALLOWED[out.status].includes(to)) return { ok: false, reason: `انتقال از «${APPROVAL[out.status]}» به «${APPROVAL[to]}» مجاز نیست` };
  return { ok: true };
}

const FIELD_FA = { objective: 'هدف', audience: 'مخاطب', market: 'بازار', constraints: 'محدودیت‌ها', success: 'تعریف موفقیت', scope: 'دامنه' };

module.exports = { panelsOff, panelVersions, fa, num, pct, uid, nowISO, scanInjection, numericChecks, computeMetrics, renderMetrics, detectConflicts, sufficiency, OUT_DEFS, impacted, APPROVAL, ALLOWED, checkTransition, FIELD_FA };
