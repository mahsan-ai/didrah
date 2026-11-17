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
    const t = parseTable(text);
    if (t) { data.table = t; note = `جدول عملکرد: ${t.rows.length} ردیف، ${t.columns.length} ستون`; }
    else { data.records = parseRecords(text); note = `${data.records.length} رکورد`; }
  }
  const flags = scanInjection(text);
  if (flags.length) { data.flags = flags; status = status === 'processed' ? 'flagged' : status; }
  return { text, type: ext, data, status, note };
}

module.exports = { ingest, parseCsv, parseTable, parseRecords };
