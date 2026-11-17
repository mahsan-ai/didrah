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
//   1402-01,کارتن,410,170,95               rows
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
// their currency in the header (unit_price|ریال, budget|تومان); Toman is
// converted to Rial (x10). A money column without a currency is kept but
// marked, and governance later refuses money claims from it.
const J = require('./jalali');
const CURRENCY = { 'ریال': 1, 'rial': 1, 'irr': 1, 'تومان': 10, 'toman': 10 };
function headerMap(h) { return h.map((c) => { const [key, unit] = c.split('|'); return { key: key.trim(), unit: (unit || '').trim() }; }); }
function money(col) { if (!col.unit) return { factor: null, unit: '' }; const f = CURRENCY[col.unit.toLowerCase()]; return { factor: f || null, unit: col.unit }; }
function parseOperational(text) {
  const rows = parseCsv(text.split(/\r?\n/).filter((l) => !l.startsWith('#')).join('\n'));
  if (rows.length < 2) return null;
  const H = headerMap(rows[0]); const idx = Object.fromEntries(H.map((c, i) => [c.key, i]));
  const has = (...k) => k.every((x) => x in idx);
  if (has('invoice_id', 'date', 'sku', 'qty')) {
    const pc = H[idx.unit_price] || { unit: '' }; const m = money(pc); const issues = [];
    if (!m.factor) issues.push(m.unit ? `واحد پول ناشناخته در ستون قیمت: ${m.unit}` : 'ستون قیمت واحد پول ندارد (ریال یا تومان)');
    const bad = []; const out = [];
    rows.slice(1).forEach((r, i) => {
      const day = J.toDay(r[idx.date]); if (day === null) { bad.push(i + 2); return; }
      const p = J.fromDay(day);
      out.push({ invoice_id: r[idx.invoice_id], date: J.fmt(p), day, week: J.week(day), month: J.monthKey(p), customer_id: r[idx.customer_id] || '', channel: r[idx.channel] || '', region: r[idx.region] || '', distributor: r[idx.distributor] || '', sku: r[idx.sku], qty: Number(r[idx.qty]) || 0,
        unit_price_rial: m.factor ? Math.round(Number(r[idx.unit_price]) * m.factor) : null, discount_pct: Number(r[idx.discount_pct]) || 0, promo_id: r[idx.promo_id] || '' });
    });
    if (bad.length) issues.push(`${bad.length} ردیف با تاریخ شمسی نامعتبر کنار گذاشته شد (ردیف‌های ${bad.slice(0, 5).join('، ')}${bad.length > 5 ? '…' : ''})`);
    // data gaps: a distributor with no lines in a month between its first and last active month
    const seen = {}; out.forEach((l) => { (seen[l.distributor] = seen[l.distributor] || new Set()).add(l.month); });
    const allMonths = [...new Set(out.map((l) => l.month))].sort(); const gaps = [];
    Object.entries(seen).forEach(([d, set]) => { const ms = [...set].sort(); allMonths.filter((x) => x > ms[0] && x < ms[ms.length - 1] && !set.has(x)).forEach((x) => gaps.push({ distributor: d, month: x })); });
    const qtyUnit = (H[idx.qty] || {}).unit || '';
    return { kind: 'invoices', rows: out, summary: { lines: out.length, invoices: new Set(out.map((l) => l.invoice_id)).size, customers: new Set(out.map((l) => l.customer_id)).size, from: out.length ? J.fmt(J.fromDay(Math.min(...out.map((l) => l.day)))) : '', to: out.length ? J.fmt(J.fromDay(Math.max(...out.map((l) => l.day)))) : '', months: allMonths.length, qtyUnit, currency: m.unit || '', currencyOk: !!m.factor, gaps, issues } };
  }
  if (has('promo_id', 'start', 'end', 'sku')) {
    const bc = H[idx.budget] || { unit: '' }; const m = money(bc); const issues = [];
    if (!m.factor) issues.push(m.unit ? `واحد پول ناشناخته در ستون بودجه: ${m.unit}` : 'ستون بودجه واحد پول ندارد');
    const out = rows.slice(1).map((r) => ({ promo_id: r[idx.promo_id], name: r[idx.name] || r[idx.promo_id], type: r[idx.type] || 'promo', mechanic: r[idx.mechanic] || '', sku: r[idx.sku], channels: (r[idx.channels] || '').split(/[؛;|]/).map((x) => x.trim()).filter(Boolean), start: r[idx.start], end: r[idx.end], start_day: J.toDay(r[idx.start]), end_day: J.toDay(r[idx.end]), discount_pct: Number(r[idx.discount_pct]) || 0, budget_rial: m.factor ? Math.round(Number(r[idx.budget]) * m.factor) : null, budget_raw: Number(r[idx.budget]) || 0 }));
    out.filter((c) => c.start_day === null || c.end_day === null).forEach((c) => issues.push(`تاریخ نامعتبر در ${c.promo_id}`));
    return { kind: 'campaigns', rows: out.filter((c) => c.start_day !== null && c.end_day !== null), summary: { count: out.length, currency: m.unit || '', currencyOk: !!m.factor, factor: m.factor, issues } };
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

// Returns {text, type, data, status, note}
function ingest(name, buffer) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  let text = '', status = 'processed', note = '', data = {};
  if (ext === 'pdf') { const r = pdfText(buffer); text = r.text; if (!r.ok || !text.trim()) { status = 'needs_text'; note = 'متن PDF استخراج نشد (' + (r.error || 'بدون متن') + '). متن سند را به‌صورت فایل متنی بارگذاری کنید.'; } else note = 'متن با pypdf استخراج شد'; }
  else text = buffer.toString('utf8');
  if (ext === 'csv') {
    const op = parseOperational(text);
    if (op) {
      const flags = scanInjection(text);
      const head = text.split(/\r?\n/).slice(0, 25).join('\n');
      const s = op.summary;
      const note = op.kind === 'invoices' ? `فاکتور: ${s.lines} سطر، ${s.customers} مشتری، ${s.from} تا ${s.to}` : `${s.count} کمپین/پروموشن`;
      return { text: head + (text.split(/\n/).length > 25 ? '\n…' : ''), type: ext, op, data: { [op.kind]: s, flags: flags.length ? flags : undefined }, status: flags.length ? 'flagged' : 'processed', note };
    }
    const t = parseTable(text);
    if (t) { data.table = t; note = `جدول عملکرد: ${t.rows.length} ردیف، ${t.columns.length} ستون`; }
    else { data.records = parseRecords(text); note = `${data.records.length} رکورد`; }
  }
  const flags = scanInjection(text);
  if (flags.length) { data.flags = flags; status = status === 'processed' ? 'flagged' : status; }
  return { text, type: ext, data, status, note };
}

module.exports = { ingest, parseCsv, parseTable, parseRecords, parseOperational };
