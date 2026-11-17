'use strict';
// Import and conversion of operational files from other systems.
//
// Real exports differ: separators (, ; tab |), header names and languages,
// decimal commas, currency symbols inside values, day-first or month-first
// dates, Persian or Arabic digits, Excel workbooks. This module:
//   1. reads the table (CSV/TSV/XLSX),
//   2. proposes a mapping from the file's columns to our fields, scored by
//      header name AND by what the values look like,
//   3. normalizes values (numbers, dates, currency),
//   4. proposes mappings for category values (channel, region, distributor)
//      by matching customer IDs the project already knows,
//   5. converts to the canonical CSV that ingest.js reads.
// A person confirms the proposal before anything is stored. Nothing here
// calls a model; an optional model suggestion is handled by the coordinator
// and verified by the same content checks.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const Cal = require('./calendar');
const { parseCsv } = require('./ingest');

// ---------- field dictionary ----------
const FIELDS = {
  invoices: [
    { key: 'invoice_id', label: 'شماره فاکتور', req: true, type: 'text', syn: ['invoice_id', 'invoice', 'invoice no', 'invoice number', 'inv no', 'document no', 'doc no', 'belegnummer', 'rechnungsnummer', 'beleg', 'facture', 'numero de facture', 'fatura no', 'fatura', 'شماره فاکتور', 'فاکتور', 'شماره سند'] },
    { key: 'date', label: 'تاریخ', req: true, type: 'date', syn: ['date', 'invoice date', 'doc date', 'document date', 'datum', 'belegdatum', 'rechnungsdatum', 'date facture', 'tarih', 'تاریخ', 'تاریخ فاکتور'] },
    { key: 'customer_id', label: 'مشتری', req: true, type: 'text', syn: ['customer_id', 'customer', 'customer id', 'customer code', 'customer no', 'client', 'kunde', 'kundennummer', 'musteri', 'کد مشتری', 'مشتری'] },
    { key: 'channel', label: 'کانال', type: 'cat', syn: ['channel', 'sales channel', 'kanal', 'canal', 'vertriebskanal', 'کانال', 'کانال فروش'] },
    { key: 'region', label: 'منطقه', type: 'cat', syn: ['region', 'area', 'territory', 'gebiet', 'bolge', 'منطقه', 'ناحیه'] },
    { key: 'distributor', label: 'توزیع‌کننده', type: 'cat', syn: ['distributor', 'wholesaler', 'dealer', 'handler', 'haendler', 'distributeur', 'dagitici', 'پخش', 'توزیع کننده', 'شرکت پخش'] },
    { key: 'sku', label: 'کالا', req: true, type: 'text', syn: ['sku', 'item', 'item code', 'item no', 'product', 'product code', 'article', 'artikel', 'artikelnummer', 'urun', 'urun kodu', 'کد کالا', 'کالا', 'محصول'] },
    { key: 'qty', label: 'تعداد', req: true, type: 'number', syn: ['qty', 'quantity', 'units', 'menge', 'anzahl', 'quantite', 'miktar', 'adet', 'تعداد', 'مقدار'] },
    { key: 'unit_price', label: 'قیمت واحد', req: 'price', type: 'money', syn: ['unit_price', 'unit price', 'price', 'net price', 'einzelpreis', 'preis', 'prix unitaire', 'prix', 'birim fiyat', 'fiyat', 'فی', 'قیمت واحد', 'قیمت'] },
    { key: 'line_total', label: 'مبلغ سطر', req: 'price', type: 'money', syn: ['line total', 'line amount', 'amount', 'total', 'net amount', 'betrag', 'nettobetrag', 'montant', 'tutar', 'مبلغ', 'جمع', 'مبلغ کل'] },
    { key: 'discount_pct', label: 'درصد تخفیف', type: 'number', syn: ['discount_pct', 'discount', 'disc %', 'disc', 'discount %', 'rabatt', 'rabatt %', 'remise', 'indirim', 'تخفیف', 'درصد تخفیف'] },
    { key: 'promo_id', label: 'پروموشن', type: 'text', syn: ['promo_id', 'promo', 'promotion', 'promotion id', 'campaign', 'aktion', 'kampanya', 'پروموشن', 'کمپین'] },
  ],
  campaigns: [
    { key: 'promo_id', label: 'شناسه', req: true, type: 'text', syn: ['promo_id', 'promo', 'promotion id', 'campaign id', 'id', 'aktion', 'شناسه', 'کد کمپین'] },
    { key: 'name', label: 'نام', type: 'text', syn: ['name', 'campaign', 'campaign name', 'promotion name', 'bezeichnung', 'نام', 'عنوان'] },
    { key: 'type', label: 'نوع', type: 'text', syn: ['type', 'typ', 'نوع'] },
    { key: 'mechanic', label: 'سازوکار', type: 'text', syn: ['mechanic', 'mechanism', 'mechanik', 'سازوکار', 'مکانیزم'] },
    { key: 'sku', label: 'کالا', req: true, type: 'text', syn: ['sku', 'item', 'product', 'artikel', 'کالا', 'محصول'] },
    { key: 'channels', label: 'کانال‌ها', type: 'text', syn: ['channels', 'channel', 'kanal', 'کانال', 'کانال‌ها'] },
    { key: 'start', label: 'شروع', req: true, type: 'date', syn: ['start', 'start date', 'from', 'beginn', 'von', 'debut', 'شروع', 'تاریخ شروع', 'از'] },
    { key: 'end', label: 'پایان', req: true, type: 'date', syn: ['end', 'end date', 'to', 'ende', 'bis', 'fin', 'پایان', 'تاریخ پایان', 'تا'] },
    { key: 'discount_pct', label: 'درصد تخفیف', type: 'number', syn: ['discount_pct', 'discount', 'rabatt', 'تخفیف'] },
    { key: 'budget', label: 'بودجه', req: true, type: 'money', syn: ['budget', 'spend', 'cost', 'kosten', 'بودجه', 'هزینه'] },
  ],
};
const CANON = {
  invoices: ['invoice_id', 'date', 'customer_id', 'channel', 'region', 'distributor', 'sku', 'qty', 'unit_price', 'discount_pct', 'promo_id'],
  campaigns: ['promo_id', 'name', 'type', 'mechanic', 'sku', 'channels', 'start', 'end', 'discount_pct', 'budget'],
};

// ---------- reading ----------
const latinDigits = (s) => String(s ?? '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
function readTable(name, buffer) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'xlsx' || ext === 'xlsm') {
    const out = execFileSync('python3', ['-I', path.join(__dirname, '..', 'scripts', 'xlsx_rows.py')], { input: buffer, timeout: 60000, maxBuffer: 200e6 });
    const j = JSON.parse(out.toString('utf8'));
    const rows = j.rows.map((r) => r.map((v) => (typeof v === 'number' ? String(v) : String(v ?? ''))));
    return { format: 'xlsx', sheet: j.sheet, delimiter: null, headers: (rows[0] || []).map((h) => String(h).trim()), rows: rows.slice(1) };
  }
  let text = buffer.toString('utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).slice(0, 30);
  const cands = ['\t', ';', ',', '|'];
  const score = (d) => { const counts = lines.map((l) => l.split(d).length); const first = counts[0]; return first > 1 && counts.every((c) => c === first) ? first * 10 : counts.reduce((a, b) => a + b, 0) / counts.length; };
  const delimiter = cands.sort((a, b) => score(b) - score(a))[0];
  if (delimiter !== ',') { // re-split with the detected delimiter; keep quotes
    text = text.split(/\r?\n/).filter((l) => !l.startsWith('#')).map((l) => splitQuoted(l, delimiter).map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
  }
  const rows = parseCsv(text.split(/\r?\n/).filter((l) => !l.startsWith('#')).join('\n'));
  return { format: ext === 'tsv' || delimiter === '\t' ? 'tsv' : 'csv', delimiter, headers: (rows[0] || []).map((h) => h.trim()), rows: rows.slice(1) };
}
function splitQuoted(line, d) { const out = []; let cell = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"') { if (line[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"') q = true; else if (c === d) { out.push(cell); cell = ''; } else cell += c; } out.push(cell); return out; }

// ---------- header matching ----------
const norm = (s) => latinDigits(String(s || '')).toLowerCase().replace(/\|.*$/, '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[ي]/g, 'ی').replace(/[ك]/g, 'ک').replace(/‌/g, ' ')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[_\-./:#]+/g, ' ').replace(/[^\p{L}\p{N} %]/gu, ' ').replace(/\s+/g, ' ').trim();
const unitHint = (h) => { const m = String(h).match(/\|\s*([^|]+)$/) || String(h).match(/\(([^)]+)\)|\[([^\]]+)\]/); if (m) return (m[1] || m[2] || '').trim(); const s = String(h); if (s.includes('€')) return 'EUR'; if (s.includes('$')) return 'USD'; if (s.includes('£')) return 'GBP'; return ''; };
function nameScore(header, syn) {
  const h = norm(header); if (!h) return 0;
  let best = 0;
  for (const s0 of syn) { const s = norm(s0); if (!s) continue;
    if (h === s) best = Math.max(best, 1);
    else if (s.length >= 3 && (` ${h} `).includes(` ${s} `)) best = Math.max(best, 0.8);
    else if (h.length >= 3 && (` ${s} `).includes(` ${h} `)) best = Math.max(best, 0.6);
    else if (s.length >= 4 && h.includes(s)) best = Math.max(best, 0.55); }
  return best;
}

// ---------- value parsing ----------
const CUR_SIGNS = [['€', 'EUR'], ['$', 'USD'], ['£', 'GBP'], ['eur', 'EUR'], ['usd', 'USD'], ['gbp', 'GBP'], ['aed', 'AED'], ['try', 'TRY'], ['ریال', 'IRR'], ['تومان', 'تومان']];
function currencyInValue(v) { const s = String(v).toLowerCase(); for (const [k, c] of CUR_SIGNS) if (s.includes(k)) return c; return ''; }
function detectDecimal(values) {
  let comma = 0, dot = 0;
  values.forEach((v0) => { const v = latinDigits(v0).replace(/[^\d.,٫٬-]/g, ''); if (/٫/.test(v)) comma++; else if (/,\d{1,2}$/.test(v) || /\.\d{3},\d+$/.test(v)) comma++; else if (/\.\d{1,2}$/.test(v) || /,\d{3}\.\d+$/.test(v)) dot++; });
  return comma > dot ? ',' : '.';
}
function parseNumber(v0, decimal) {
  let v = latinDigits(v0).trim(); if (v === '') return null;
  let neg = false; if (/^\(.*\)$/.test(v)) { neg = true; v = v.slice(1, -1); } if (/-$/.test(v)) { neg = true; v = v.slice(0, -1); }
  v = v.replace(/[٬\s ']/g, '').replace(/٫/g, decimal === ',' ? ',' : '.').replace(/[^\d.,-]/g, '');
  if (decimal === ',') v = v.replace(/\./g, '').replace(',', '.'); else v = v.replace(/,/g, '');
  const n = Number(v); if (!Number.isFinite(n) || v === '' || v === '-') return null;
  return neg ? -Math.abs(n) : n;
}
function detectDateOrder(values) {
  let dmy = false, mdy = false, ymd = 0, two = 0;
  values.forEach((v0) => { const v = latinDigits(v0).trim().slice(0, 10);
    if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(v)) { ymd++; return; }
    const m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); if (!m) return; two++;
    if (+m[1] > 12) dmy = true; if (+m[2] > 12) mdy = true; });
  if (ymd >= two) return { order: 'YMD', ambiguous: false };
  if (dmy && !mdy) return { order: 'DMY', ambiguous: false };
  if (mdy && !dmy) return { order: 'MDY', ambiguous: false };
  return { order: 'DMY', ambiguous: !(dmy && mdy) && two > 0 };
}
function parseDate(v0, order) {
  const v = latinDigits(v0).trim().slice(0, 10);
  let y, m, d; let mm;
  if ((mm = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) { y = +mm[1]; m = +mm[2]; d = +mm[3]; }
  else if ((mm = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) { y = +mm[3]; if (order === 'MDY') { m = +mm[1]; d = +mm[2]; } else { d = +mm[1]; m = +mm[2]; } }
  else if (/^\d{5}(\.\d+)?$/.test(v)) { const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(+v) * 864e5); y = t.getUTCFullYear(); m = t.getUTCMonth() + 1; d = t.getUTCDate(); } // Excel serial
  else return null;
  const p = Cal.parse(`${y}-${m}-${d}`); if (!p) return null;
  return p.cal === 'jalali' ? `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}` : `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function contentScore(type, values, opts) {
  const vals = values.filter((v) => String(v).trim() !== ''); if (!vals.length) return 0;
  const ok = vals.filter((v) => (type === 'date' ? parseDate(v, opts.dateOrder) !== null : type === 'number' || type === 'money' ? parseNumber(v, opts.decimal) !== null && !/^\d{4}[-/.]\d/.test(latinDigits(v)) : true)).length;
  return ok / vals.length;
}

// ---------- proposal ----------
function detectKind(headers) {
  const sc = (k) => FIELDS[k].filter((f) => f.req).reduce((a, f) => a + Math.max(0, ...headers.map((h) => nameScore(h, f.syn))), 0);
  const inv = sc('invoices'), camp = sc('campaigns');
  if (Math.max(inv, camp) < 1.5) return null;
  return inv >= camp ? 'invoices' : 'campaigns';
}
const signature = (headers) => headers.map(norm).join('|');
function isCanonical(headers) {
  const h = headers.map((x) => x.split('|')[0].trim());
  return ['invoices', 'campaigns'].find((k) => FIELDS[k].filter((f) => f.req === true).every((f) => h.includes(f.key)) && h.every((x) => CANON[k].includes(x) || x === '')) || null;
}

function propose(table, kind, opts0 = {}) {
  const sample = table.rows.slice(0, 400);
  const col = (i) => sample.map((r) => r[i] ?? '');
  const fields = FIELDS[kind];
  const moneyCols = table.headers.map((h, i) => i);
  const decimal = opts0.decimal || detectDecimal(moneyCols.flatMap((i) => col(i)).filter((v) => /\d[.,٫]\d/.test(latinDigits(v))));
  const dateCands = table.headers.map((h, i) => i).filter((i) => col(i).slice(0, 50).some((v) => /\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}/.test(latinDigits(v))));
  const dateInfo = opts0.dateOrder ? { order: opts0.dateOrder, ambiguous: false } : detectDateOrder(dateCands.flatMap((i) => col(i)));
  const opts = { decimal, dateOrder: dateInfo.order };
  // score every (field, column) pair; assign greedily
  const pairs = [];
  fields.forEach((f) => table.headers.forEach((h, i) => { const n = nameScore(h, f.syn); const c = contentScore(f.type, col(i), opts); const conf = n ? n * 0.6 + c * 0.4 : 0; if (conf >= 0.45 && c >= 0.5) pairs.push({ field: f.key, col: i, conf, n, c }); }));
  pairs.sort((a, b) => b.conf - a.conf);
  const used = new Set(), mapping = {};
  pairs.forEach((p) => { if (mapping[p.field] !== undefined || used.has(p.col)) return; mapping[p.field] = p.col; used.add(p.col); p.chosen = true; });
  if (opts0.mapping) Object.entries(opts0.mapping).forEach(([k, h]) => { if (h === null || h === '') delete mapping[k]; else { const i = table.headers.indexOf(h); if (i >= 0) mapping[k] = i; } });
  const conf = Object.fromEntries(Object.entries(mapping).map(([k, i]) => { const p = pairs.find((x) => x.field === k && x.col === i); return [k, p ? p.conf : 1]; }));
  // currency: explicit choice, header unit, then symbols inside values
  const priceCol = mapping.unit_price ?? mapping.line_total ?? mapping.budget;
  let currency = opts0.currency || '', currencySource = 'user';
  if (!currency && priceCol !== undefined) { currency = unitHint(table.headers[priceCol]); currencySource = 'header'; }
  if (!currency && priceCol !== undefined) { const seen = col(priceCol).map(currencyInValue).filter(Boolean); if (seen.length) { currency = seen[0]; currencySource = 'values'; } }
  if (!currency) currencySource = 'missing';
  const qtyUnit = opts0.qtyUnit || (mapping.qty !== undefined ? unitHint(table.headers[mapping.qty]) : '') || '';
  const issues = [];
  fields.filter((f) => f.req === true && mapping[f.key] === undefined).forEach((f) => issues.push({ level: 'block', text: `ستون «${f.label}» پیدا نشد` }));
  if (fields.some((f) => f.req === 'price') && mapping.unit_price === undefined && mapping.line_total === undefined) issues.push({ level: 'block', text: 'نه قیمت واحد پیدا شد نه مبلغ سطر' });
  if (!currency) issues.push({ level: 'block', text: 'واحد پول مشخص نیست؛ آن را انتخاب کنید (مثلاً EUR)' });
  if (dateInfo.ambiguous) issues.push({ level: 'confirm', text: 'ترتیب روز و ماه در تاریخ‌ها از داده قابل تشخیص نیست (همه روزها ۱۲ یا کمتر)؛ ترتیب را تأیید کنید' });
  Object.entries(conf).filter(([, c]) => c < 0.7).forEach(([k]) => issues.push({ level: 'confirm', text: `نگاشت «${fields.find((f) => f.key === k).label}» با اطمینان کم پیشنهاد شده است` }));
  const unmapped = table.headers.filter((h, i) => !Object.values(mapping).includes(i));
  return { kind, opts: { ...opts, currency, currencySource, qtyUnit, dateAmbiguous: dateInfo.ambiguous }, mapping: Object.fromEntries(Object.entries(mapping).map(([k, i]) => [k, table.headers[i]])), confidence: conf, unmapped, issues, ready: !issues.some((x) => x.level === 'block') };
}

// ---------- conversion ----------
function convert(table, kind, proposal, valueMaps) {
  const idx = Object.fromEntries(Object.entries(proposal.mapping).map(([k, h]) => [k, table.headers.indexOf(h)]));
  const get = (r, k) => (idx[k] !== undefined && idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
  const { decimal, dateOrder } = proposal.opts;
  const vm = valueMaps || {};
  const mapVal = (k, v) => (vm[k] && Object.prototype.hasOwnProperty.call(vm[k], v) && vm[k][v] ? vm[k][v] : v);
  const out = [], skipped = []; let returns = 0;
  const csv = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  table.rows.forEach((r, n) => {
    if (r.every((c) => String(c).trim() === '')) return;
    if (kind === 'invoices') {
      const date = parseDate(get(r, 'date'), dateOrder); const qty = parseNumber(get(r, 'qty'), decimal);
      let price = idx.unit_price !== undefined ? parseNumber(get(r, 'unit_price'), decimal) : null;
      const disc = parseNumber(get(r, 'discount_pct'), decimal); const discPct = disc === null ? 0 : disc > 0 && disc < 1 ? disc * 100 : disc;
      // a line total is net of discount: list price = total / qty / (1 − discount)
      if (price === null && idx.line_total !== undefined && qty) { const t = parseNumber(get(r, 'line_total'), decimal); if (t !== null && discPct < 100) price = Math.round(Math.abs(t / qty) / (1 - discPct / 100) * 10000) / 10000; }
      if (!date || qty === null || price === null || !get(r, 'invoice_id') || !get(r, 'sku')) { skipped.push(n + 2); return; }
      if (qty < 0) returns++;
      out.push([get(r, 'invoice_id'), date, get(r, 'customer_id'), mapVal('channel', get(r, 'channel')), mapVal('region', get(r, 'region')), mapVal('distributor', get(r, 'distributor')), get(r, 'sku'), qty, price, discPct, get(r, 'promo_id')].map(csv).join(','));
    } else {
      const s = parseDate(get(r, 'start'), dateOrder), e = parseDate(get(r, 'end'), dateOrder), b = parseNumber(get(r, 'budget'), decimal);
      if (!s || !e || b === null || !get(r, 'promo_id')) { skipped.push(n + 2); return; }
      const d = parseNumber(get(r, 'discount_pct'), decimal);
      out.push([get(r, 'promo_id'), get(r, 'name') || get(r, 'promo_id'), get(r, 'type') || 'promo', get(r, 'mechanic'), get(r, 'sku'), get(r, 'channels'), s, e, d === null ? 0 : d, b].map(csv).join(','));
    }
  });
  const cur = proposal.opts.currency;
  const header = kind === 'invoices'
    ? `invoice_id,date,customer_id,channel,region,distributor,sku,qty|${proposal.opts.qtyUnit || 'واحد'},unit_price|${cur},discount_pct,promo_id`
    : `promo_id,name,type,mechanic,sku,channels,start,end,discount_pct,budget|${cur}`;
  return { text: header + '\n' + out.join('\n') + '\n', rows: out.length, skipped, returns };
}

// category values: suggest a match for values the project hasn't seen, using customers both files share
function valueSuggestions(table, proposal, existingRows) {
  if (proposal.kind !== 'invoices' || proposal.mapping.customer_id === undefined) return [];
  const ci = table.headers.indexOf(proposal.mapping.customer_id);
  const byCustomer = {}; existingRows.forEach((r) => { (byCustomer[r.customer_id] = byCustomer[r.customer_id] || []).push(r); });
  const out = [];
  for (const k of ['channel', 'region', 'distributor']) {
    if (proposal.mapping[k] === undefined) continue;
    const i = table.headers.indexOf(proposal.mapping[k]);
    const known = new Set(existingRows.map((r) => r[k]));
    const counts = {}; table.rows.forEach((r) => { const v = String(r[i] ?? '').trim(); if (v) counts[v] = (counts[v] || 0) + 1; });
    Object.entries(counts).forEach(([v, n]) => {
      if (known.has(v)) return;
      const votes = {}; let shared = 0; const custs = new Set(table.rows.filter((r) => String(r[i] ?? '').trim() === v).map((r) => String(r[ci] ?? '').trim()));
      custs.forEach((c) => { const prev = byCustomer[c]; if (!prev) return; shared++; const seen = new Set(prev.map((p) => p[k])); seen.forEach((s) => { votes[s] = (votes[s] || 0) + 1; }); });
      const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
      out.push({ field: k, value: v, rows: n, suggestion: best ? best[0] : '', support: best ? best[1] : 0, shared, options: [...known].sort() });
    });
  }
  return out;
}

module.exports = { FIELDS, readTable, detectKind, isCanonical, propose, convert, valueSuggestions, signature, parseNumber, parseDate, detectDecimal, detectDateOrder };
