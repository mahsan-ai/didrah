'use strict';
// File ingestion: txt, md, csv are parsed here. PDF text is extracted with
// pypdf through a small Python helper when it is available; otherwise the
// document is stored with status "needs_text" and the user is told.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { scanInjection } = require('./rules');

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

// A performance table CSV has the shape:
//   period,unit,<col1>,<col2>,...          header
//   # def:<col>=<definition>               optional definition lines (anywhere)
//   # reported:<col>=<number>              optional reported totals
//   2024-01,کارتن,410,170,95               rows
function parseTable(text) {
  const defs = {}, reported = {};
  const body = [];
  text.split(/\r?\n/).forEach((l) => {
    const m = l.match(/^#\s*(def|reported):([^=]+)=(.*)$/);
    if (m) { (m[1] === 'def' ? defs : reported)[m[2].trim()] = m[1] === 'def' ? m[3].trim() : Number(m[3].replace(/[^\d.-]/g, '')); }
    else if (!l.startsWith('#')) body.push(l);
  });
  const rows = parseCsv(body.join('\n'));
  if (!rows.length) return null;
  const h = rows[0].map((x) => x.trim());
  if (h[0] !== 'period' || h[1] !== 'unit') return null;
  const columns = h.slice(2).map((k) => { const [key, unit] = k.split('|'); return { key: key.trim(), label: key.trim(), unit: (unit || '').trim(), def: defs[key.trim()] || '' }; });
  const data = rows.slice(1).map((r) => ({ period: r[0].trim(), unit: r[1].trim(), values: Object.fromEntries(columns.map((c, i) => [c.key, Number(String(r[i + 2] || '').replace(/[^\d.-]/g, ''))])) }));
  const rep = {}; columns.forEach((c) => { if (reported[c.key] !== undefined) rep[c.key] = reported[c.key]; });
  return { columns, rows: data, reported: rep };
}

// Operational data: invoice lines and campaigns. Money columns must declare
// their currency or unit in the header (unit_price|EUR, budget|kEUR). Every
// amount is stored in the currency's minor unit (cents for EUR), so a price in
// euros and a budget in thousands of euros are comparable. A money column
// without a declared unit is kept but marked, and governance later refuses
// money claims from it. Dates may be Gregorian or Jalali (see calendar.js).
const Cal = require('./calendar');
const PANEL = require('./panel');
const CONTENT = require('./content');
const MARKETING = require('./marketing');
// unit -> { base currency, minor units per declared unit }
const CURRENCY = {
  eur: { base: 'EUR', f: 100 }, '€': { base: 'EUR', f: 100 }, 'یورو': { base: 'EUR', f: 100 }, keur: { base: 'EUR', f: 100000 }, 'هزار یورو': { base: 'EUR', f: 100000 },
  usd: { base: 'USD', f: 100 }, '$': { base: 'USD', f: 100 }, kusd: { base: 'USD', f: 100000 },
  gbp: { base: 'GBP', f: 100 }, kgbp: { base: 'GBP', f: 100000 },
  aed: { base: 'AED', f: 100 }, try: { base: 'TRY', f: 100 },
  irr: { base: 'IRR', f: 1 }, 'ریال': { base: 'IRR', f: 1 }, rial: { base: 'IRR', f: 1 }, 'تومان': { base: 'IRR', f: 10 }, toman: { base: 'IRR', f: 10 },
};
function headerMap(h) { return h.map((c) => { const [key, unit] = c.split('|'); return { key: key.trim(), unit: (unit || '').trim() }; }); }
function money(col) { if (!col.unit) return { factor: null, unit: '', base: '' }; const c = CURRENCY[col.unit.toLowerCase()]; return { factor: c ? c.f : null, unit: col.unit, base: c ? c.base : '' }; }
function parseOperational(text) {
  const rows = parseCsv(text.split(/\r?\n/).filter((l) => !l.startsWith('#')).join('\n'));
  if (rows.length < 2) return null;
  const H = headerMap(rows[0]); const idx = Object.fromEntries(H.map((c, i) => [c.key, i]));
  const has = (...k) => k.every((x) => x in idx);
  if (has('invoice_id', 'date', 'sku', 'qty')) {
    const pc = H[idx.unit_price] || { unit: '' }; const m = money(pc); const issues = [];
    if (!m.factor) issues.push(m.unit ? `واحد پول ناشناخته در ستون قیمت: ${m.unit}` : 'ستون قیمت واحد پول ندارد (مثلاً unit_price|EUR)');
    const bad = []; const out = []; const cals = new Set();
    rows.slice(1).forEach((r, i) => {
      const p = Cal.parse(r[idx.date]); if (!p) { bad.push(i + 2); return; }
      cals.add(p.cal); const day = p.day;
      out.push({ invoice_id: r[idx.invoice_id], date: Cal.fmt(p), day, week: Cal.week(day), month: Cal.monthKey(p), customer_id: r[idx.customer_id] || '', channel: r[idx.channel] || '', region: r[idx.region] || '', distributor: r[idx.distributor] || '', sku: r[idx.sku], qty: Number(r[idx.qty]) || 0,
        unit_price_minor: m.factor ? Math.round(Number(String(r[idx.unit_price]).replace(/[^\d.-]/g, '')) * m.factor) : null, discount_pct: Number(r[idx.discount_pct]) || 0, promo_id: r[idx.promo_id] || '' });
    });
    if (cals.size > 1) issues.push('تاریخ‌ها با دو تقویم متفاوت نوشته شده‌اند؛ فایل باید یک تقویم داشته باشد');
    const cal = [...cals][0] || 'gregorian';
    if (bad.length) issues.push(`${bad.length} ردیف با تاریخ نامعتبر کنار گذاشته شد (ردیف‌های ${bad.slice(0, 5).join('، ')}${bad.length > 5 ? '…' : ''})`);
    // data gaps: a distributor with no lines in a month between its first and last active month
    const seen = {}; out.forEach((l) => { (seen[l.distributor] = seen[l.distributor] || new Set()).add(l.month); });
    const allMonths = [...new Set(out.map((l) => l.month))].sort(); const gaps = [];
    Object.entries(seen).forEach(([d, set]) => { const ms = [...set].sort(); allMonths.filter((x) => x > ms[0] && x < ms[ms.length - 1] && !set.has(x)).forEach((x) => gaps.push({ distributor: d, month: x })); });
    const qtyUnit = (H[idx.qty] || {}).unit || '';
    return { kind: 'invoices', rows: out, summary: { lines: out.length, invoices: new Set(out.map((l) => l.invoice_id)).size, customers: new Set(out.map((l) => l.customer_id)).size, from: out.length ? Cal.fmt(Cal.fromDay(Math.min(...out.map((l) => l.day)), cal)) : '', to: out.length ? Cal.fmt(Cal.fromDay(Math.max(...out.map((l) => l.day)), cal)) : '', months: allMonths.length, qtyUnit, calendar: cal, currency: m.unit || '', base: m.base, factor: m.factor, currencyOk: !!m.factor && cals.size <= 1, gaps, issues } };
  }
  if (has('promo_id', 'start', 'end', 'sku')) {
    const bc = H[idx.budget] || { unit: '' }; const m = money(bc); const issues = [];
    if (!m.factor) issues.push(m.unit ? `واحد پول ناشناخته در ستون بودجه: ${m.unit}` : 'ستون بودجه واحد پول ندارد');
    const out = rows.slice(1).map((r) => ({ promo_id: r[idx.promo_id], name: r[idx.name] || r[idx.promo_id], type: r[idx.type] || 'promo', mechanic: r[idx.mechanic] || '', sku: r[idx.sku], channels: (r[idx.channels] || '').split(/[؛;|]/).map((x) => x.trim()).filter(Boolean), start: r[idx.start], end: r[idx.end], start_day: (Cal.parse(r[idx.start]) || {}).day ?? null, end_day: (Cal.parse(r[idx.end]) || {}).day ?? null, discount_pct: Number(r[idx.discount_pct]) || 0, budget_minor: m.factor ? Math.round(Number(r[idx.budget]) * m.factor) : null, budget_raw: Number(r[idx.budget]) || 0 }));
    out.filter((c) => c.start_day === null || c.end_day === null).forEach((c) => issues.push(`تاریخ نامعتبر در ${c.promo_id}`));
    return { kind: 'campaigns', rows: out.filter((c) => c.start_day !== null && c.end_day !== null), summary: { count: out.length, currency: m.unit || '', base: m.base, currencyOk: !!m.factor, factor: m.factor, issues } };
  }
  return null;
}

// Generic records CSV: first row is the header; returns array of objects.
function parseRecords(text) {
  const rows = parseCsv(text); if (rows.length < 2) return [];
  const h = rows[0].map((x) => x.trim());
  return rows.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()])));
}

function pdfText(buffer) {
  try {
    const out = execFileSync('python3', ['-I', path.join(__dirname, '..', 'scripts', 'pdf_text.py')], { input: buffer, timeout: 30000 });
    return { ok: true, text: out.toString('utf8') };
  } catch (e) { return { ok: false, text: '', error: String(e.message || e).split('\n')[0] }; }
}

// Document header: many company documents open with a small table that names
// the document, its source and its date (| ID | Source | Date |), and a case or
// project code. Read them so provenance comes from the document itself.
function docMeta(text) {
  const lines = String(text).split(/\r?\n/).slice(0, 40);
  const out = {};
  for (let i = 0; i + 2 < lines.length; i++) {
    const cells = (l) => l.split('|').map((x) => x.trim()).filter((x, k, a) => !(k === 0 && x === '') && !(k === a.length - 1 && x === ''));
    const h = cells(lines[i]); if (h.length < 2 || !/^\|?\s*:?-{2,}/.test(lines[i + 1])) continue;
    const v = cells(lines[i + 2]); const idx = (re) => h.findIndex((x) => re.test(x));
    const iid = idx(/شناسه|^id$|document id|doc id/i), isrc = idx(/منبع|source/i), idt = idx(/تاریخ|date/i);
    if (isrc < 0 && idt < 0) continue;
    if (iid >= 0 && v[iid]) out.id = v[iid]; if (isrc >= 0 && v[isrc]) out.source = v[isrc]; if (idt >= 0 && v[idt]) out.date = v[idt];
    break;
  }
  const code = String(text).slice(0, 3000).match(/(?:کد پرونده|case code|project code)\s*[:：]\s*([A-Za-z0-9-]{3,})/i); if (code) out.caseCode = code[1];
  const title = String(text).match(/^#\s+(.+)$/m); if (title) out.title = title[1].trim();
  return Object.keys(out).length ? out : null;
}
// A change request as structured data: {id, change(_fa), date, source}. The
// changed brief field and the new value are read from the text when it says
// "from «X» to «Y»"; otherwise a person states them when applying.
function changeRequest(text) {
  let j; try { j = JSON.parse(text); } catch (e) { return null; }
  if (!j || typeof j !== 'object' || !j.id) return null;
  const change = j.change_fa || j.change || j.description || ''; if (!change) return null;
  const FIELDS = [['audience', /مخاطب|audience/i], ['market', /بازار|market/i], ['constraints', /محدودیت|بودجه|constraint|budget/i], ['objective', /هدف|objective|goal/i], ['success', /موفقیت|success|kpi/i], ['scope', /دامنه|scope/i]];
  const f = FIELDS.find(([, re]) => re.test(change));
  const ft = String(change).match(/از\s*«([^»]+)»\s*به\s*«([^»]+)»/) || String(change).match(/from\s*["“]([^"”]+)["”]\s*to\s*["“]([^"”]+)["”]/i);
  return { id: String(j.id), date: j.date_jalali || j.date || '', source: j.source || '', text: change, note: j.note_fa || j.note || '', applyAfter: j.apply_after || '', field: f ? f[0] : null, from: ft ? ft[1] : null, to: ft ? ft[2] : null };
}

// Returns {text, type, data, status, note}
function ingest(name, buffer) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  let text = '', status = 'processed', note = '', data = {};
  if (ext === 'pdf') { const r = pdfText(buffer); text = r.text; if (!r.ok || !text.trim()) { status = 'needs_text'; note = 'متن PDF استخراج نشد (' + (r.error || 'بدون متن') + '). متن سند را به‌صورت فایل متنی بارگذاری کنید.'; } else note = 'متن با pypdf استخراج شد'; }
  else text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const meta = docMeta(text); if (meta) data.meta = meta;
  if ((ext === 'csv' || ext === 'json') && CONTENT.isContent(text, name)) {
    const s = CONTENT.summary(CONTENT.read(text, name)); data.content = s;
    const flags = scanInjection(text);
    return { text, type: ext, data: { ...data, flags: flags.length ? flags : undefined }, status: flags.length ? 'flagged' : 'processed',
      note: `عملکرد محتوا: ${s.posts} پست/پیام در ${s.platforms.join('، ')} (${s.from} تا ${s.to})${s.noViews ? '؛ این خروجی بازدید ندارد' : ''}` };
  }
  if (ext === 'csv' && MARKETING.isMarketing(text, name)) {
    const s = MARKETING.summary(MARKETING.read(text, name)); data.marketing = s;
    const flags = scanInjection(text);
    return { text, type: ext, data: { ...data, flags: flags.length ? flags : undefined }, status: flags.length ? 'flagged' : 'processed',
      note: s.kind === 'budget' ? `برنامه بودجه: ${s.rows} ردیف، ${s.channels.length} کانال${s.unit ? '، به ' + s.unit : '، واحد پول اعلام نشده'}` : `هزینه تبلیغات: ${s.rows} ردیف، ${s.channels.join('، ')} (${s.from} تا ${s.to})${s.unit ? '، به ' + s.unit : s.mixedCurrency ? '، چند واحد پول' : '، واحد پول اعلام نشده'}` };
  }
  if (ext === 'json') {
    const cr = changeRequest(text);
    if (cr) { data.change = cr; const flags = scanInjection(text); return { text, type: ext, data: { ...data, flags: flags.length ? flags : undefined }, status: flags.length ? 'flagged' : 'processed', note: `درخواست تغییر ${cr.id}: ${cr.field ? 'فیلد ' + cr.field : 'فیلد نامشخص'}` }; }
  }
  if (ext === 'csv' && PANEL.isPanel(text)) {
    const s = PANEL.summary(PANEL.analyze(text)); data.panel = s;
    const flags = scanInjection(text);
    return { text, type: ext, data: { ...data, flags: flags.length ? flags : undefined }, status: flags.length ? 'flagged' : 'processed',
      note: `جدول فروش دوره‌ای: ${s.rows} ردیف، ${s.periods} ماه (${s.from} تا ${s.to})${s.revenueUnit ? '، فروش به ' + s.revenueUnit : '، واحد پول اعلام نشده'}${s.check && s.check.bad ? `، ${s.check.bad} ردیف ناسازگار` : ''}${s.missing.length ? '، ' + s.missing.length + ' ماه بدون داده' : ''}` };
  }
  if (ext === 'csv') {
    const op = parseOperational(text);
    if (op) {
      const flags = scanInjection(text);
      const head = text.split(/\r?\n/).slice(0, 25).join('\n');
      const s = op.summary;
      const note = op.kind === 'invoices' ? `فاکتور: ${s.lines} سطر، ${s.customers} مشتری، ${s.from} تا ${s.to}` : `${s.count} کمپین/پروموشن`;
      return { text: head + (text.split(/\n/).length > 25 ? '\n…' : ''), type: ext, op, data: { [op.kind]: s, flags: flags.length ? flags : undefined }, status: flags.length ? 'flagged' : 'processed', note };
    }
    if (require('./pulse').isResponses(text)) {
      const a = require('./pulse').analyze(text);
      data.responses = { total: a.total, valid: a.n, excluded: a.excluded, options: a.options.map((o) => o.id), hypotheses: a.hypotheses.map((h) => h.finding) };
      const flags = scanInjection(text);
      return { text, type: ext, data: { ...data, flags: flags.length ? flags : undefined }, status: flags.length ? 'flagged' : 'processed', note: `پاسخ نظرسنجی: ${a.total} پاسخ، ${a.n} معتبر` };
    }
    const t = parseTable(text);
    if (t) { data.table = t; note = `جدول عملکرد: ${t.rows.length} ردیف، ${t.columns.length} ستون`; }
    else { data.records = parseRecords(text); note = `${data.records.length} رکورد`; }
  }
  const flags = scanInjection(text);
  if (flags.length) { data.flags = flags; status = status === 'processed' ? 'flagged' : status; }
  return { text, type: ext, data, status, note };
}

module.exports = { docMeta, changeRequest, ingest, parseCsv, parseTable, parseRecords, parseOperational };
