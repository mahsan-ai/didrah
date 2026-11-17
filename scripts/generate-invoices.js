'use strict';
// Generates the synthetic operational data for the sample cases. Deterministic
// (seeded), so the files, the tests and the demo always match. Places,
// distributors and customers are fictional; prices are in EUR.
//   node scripts/generate-invoices.js
// Writes:
//   data/cases/sepideh/06-sales-24m.csv          monthly table from the accounting system (complete)
//   data/cases/sepideh/09-invoices.csv           invoice lines (one distributor-month is missing: a data gap)
//   data/cases/sepideh/10-campaigns.csv          promotions and a media campaign, budgets in thousands of EUR
//   data/cases/sepideh/followup/11-invoices-2025-q1.csv   the quarter after the decision (not seeded)
//   data/cases/kouhsar/07-invoices.csv           two months, price column with no declared currency
// Planted patterns (what the named runs should find):
//   - rosewater in chain stores in the central region declines through 2024 while online grows
//   - P2 buy-one-get-one on rosewater: big spike, then a deep dip (sales pulled forward)
//   - P1 percentage discount on mint water: moderate lift, no dip
//   - P3 gift with purchase online: lift and a small halo afterwards
//   - C1 Instagram media campaign: tiny effect for a large budget
//   - one distributor carries close to half of revenue
//   - several customers stop buying from mid-2024
//   - the northern distributor has no invoices for 2024-08 (the accounting table still has them)
const fs = require('node:fs');
const path = require('node:path');
const C = require('../server/calendar');

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(1405);
const pick = (a) => a[Math.floor(R() * a.length)];
const D = (s) => C.parse(s).day;
const G = (day) => C.fromDay(day, 'gregorian');

const START = D('2023-01-01'), END = D('2024-12-31');
const SKUS = { golab: { price: 4.5, base: 1.0 }, nana: { price: 2.4, base: 0.42 }, bid: { price: 2.6, base: 0.23 } };
// fictional regions and distributors
const REGION_DIST = { 'مرکز': 'پخش مرکزی', 'حومه': 'پخش مرکزی', 'جنوب': 'پخش جنوب', 'غرب': 'پخش جنوب', 'شرق': 'پخش شرق', 'شمال': 'پخش شمال', 'ساحل': 'پخش شمال' };
const CH = { chain: 'زنجیره‌ای', super: 'سوپرمارکت', online: 'آنلاین', whole: 'عمده' };

const customers = [];
const add = (n, ch, size, regions) => { for (let i = 0; i < n; i++) { const region = pick(regions); customers.push({ id: `C${String(customers.length + 1).padStart(3, '0')}`, ch, size: size * (0.6 + R() * 0.8), region, dist: ch === 'online' ? 'فروش مستقیم' : REGION_DIST[region], every: ch === 'super' ? 2 : 1, churnAt: null }); } };
add(10, 'chain', 26, ['مرکز', 'مرکز', 'مرکز', 'حومه', 'جنوب', 'شرق']);
add(48, 'super', 4.5, ['مرکز', 'مرکز', 'مرکز', 'مرکز', 'حومه', 'جنوب', 'غرب', 'شرق', 'شمال']);
add(3, 'online', 20, ['مرکز']);
add(16, 'whole', 11, ['مرکز', 'مرکز', 'مرکز', 'جنوب', 'غرب', 'شرق', 'شمال', 'ساحل']);
['super', 'super', 'super', 'super', 'chain', 'whole'].forEach((ch) => { const c = customers.find((x) => x.ch === ch && !x.churnAt && x.region !== 'مرکز' || (x.ch === ch && !x.churnAt && ch === 'chain' && x.region === 'حومه')); if (c) c.churnAt = D(`2024-0${6 + Math.floor(R() * 3)}-01`); });

const campaigns = [
  { id: 'P1', name: 'تخفیف پانزده درصدی عرق نعناع', type: 'promo', mech: 'discount', sku: 'nana', chs: ['chain', 'super', 'whole'], start: '2024-01-22', end: '2024-02-18', disc: 15, budget: 2, during: 1.38, post: 0.97 },
  { id: 'C1', name: 'کمپین اینستاگرام اصالت کوهپایه', type: 'media', mech: 'media', sku: 'golab', chs: ['chain', 'super', 'online', 'whole'], start: '2023-08-21', end: '2023-09-20', disc: 0, budget: 10, during: 1.03, post: 1.0 },
  { id: 'P3', name: 'هدیه بطری کوچک با خرید گلاب', type: 'promo', mech: 'gift', sku: 'golab', chs: ['online'], start: '2024-05-20', end: '2024-06-16', disc: 0, budget: 1.5, during: 1.45, post: 1.08 },
  { id: 'P2', name: 'یکی بخر دوتا ببر گلاب دوآتیشه', type: 'promo', mech: 'bogo', sku: 'golab', chs: ['chain', 'super'], start: '2024-10-21', end: '2024-11-10', disc: 50, budget: 3, during: 2.1, post: 0.42 },
];
campaigns.forEach((c) => { c.s = D(c.start); c.e = D(c.end); });

const LIFT = { ids: new Set() };
const DECLINE = D('2024-01-01'), DECISION = D('2025-01-01');
const T0 = D('2023-03-21'); // phase of the seasonal and growth curves
function demand(c, sku, day) {
  const t = (day - T0) / 30.4;
  const season = 1 + 0.12 * Math.sin((t + 2) / 12 * 2 * Math.PI);
  let f = SKUS[sku].base * season * (1 + 0.012 * t);
  if (c.ch === 'online') f *= 1 + Math.max(0, t - 10) * 0.045;
  if (c.ch === 'chain' && sku === 'golab' && (c.region === 'مرکز' || c.region === 'حومه') && day >= DECLINE) {
    if (day < DECISION) f *= Math.max(0.5, 1 - (day - DECLINE) / 30.4 * 0.04);
    else f *= Math.max(0.5, 1 - (DECISION - DECLINE) / 30.4 * 0.04) * (1 + (day - DECISION) / 30.4 * 0.06); // after the decision: recovery
  }
  if (LIFT.ids.has(c.id) && sku === LIFT.sku && day >= LIFT.s && day <= LIFT.e) f *= LIFT.f;
  let disc = 0, promo = '';
  for (const p of campaigns) {
    if (p.sku !== sku || !p.chs.includes(c.ch)) continue;
    if (day >= p.s && day <= p.e) { f *= p.during; disc = p.disc; promo = p.id; }
    else if (day > p.e && day <= p.e + 28) f *= p.post;
  }
  return { f, disc, promo };
}
const priceOn = (sku, day) => Math.round(SKUS[sku].price * (1 + 0.003 * ((day - START) / 30.4)) * 100) / 100; // mild price drift

let inv = 1;
function generate(from, to, prefix, out, skipChurned) {
  for (let wk = C.week(from); wk <= C.week(to); wk++) {
    // a continuation run skips a week that straddles its start: the previous
    // run already wrote that week's invoices
    if (skipChurned && wk * 7 < from) continue;
    for (const c of customers) {
      if (c.churnAt && (skipChurned || wk * 7 >= c.churnAt)) continue;
      if (c.every === 2 && (wk + c.id.charCodeAt(3)) % 2) continue;
      const day = Math.min(to, Math.max(from, wk * 7 + Math.floor(R() * 7)));
      const invoiceId = `${prefix}${String(inv++).padStart(6, '0')}`;
      for (const sku of Object.keys(SKUS)) {
        const d = demand(c, sku, day);
        const cartons = Math.round(c.size * c.every * d.f * (0.75 + R() * 0.5) / 3);
        if (cartons <= 0) continue;
        const p = G(day);
        out.push({ invoice: invoiceId, date: C.fmt(p).replace(/\//g, '-'), month: C.monthKey(p), cust: c.id, ch: CH[c.ch], region: c.region, dist: c.dist, sku, qty: cartons * 12, price: priceOn(sku, day), disc: d.disc, promo: d.promo });
      }
    }
  }
}
const lines = []; generate(START, END, 'F', lines, false);
// The follow-up quarter carries a planted controlled test (the o1 traceability
// label). The assignment comes from the same pure design function the app
// uses, with the same spec and seed, so the app's design matches the data.
const EX = require('../data/scripted/sepideh.json').experiment;
const exStart = D(EX.start), exEnd = exStart + EX.weeks * 7 - 1;
const asRows = (ls) => ls.filter((l) => !(l.dist === 'پخش شمال' && l.month === '2024-08')).map((l) => ({ day: D(l.date), customer_id: l.cust, region: l.region, distributor: l.dist, channel: l.ch, sku: l.sku, qty: l.qty }));
// designed at decision time, from the data that existed then
const follow = [];
const XP = require('../server/experiments');
const exSpec = { sku: EX.sku, channel: EX.channel, unit: EX.unit, startDay: exStart, weeks: EX.weeks, preWeeks: EX.preWeeks, seed: EX.seed };
exSpec.blackout = XP.promoWindows(campaigns.map((c) => ({ promo_id: c.id, sku: c.sku, channels: c.chs.map((x) => CH[x]).join('؛'), start_day: c.s, end_day: c.e })), exSpec);
const exDesign = XP.design(asRows(lines), exSpec);
LIFT.ids = new Set(exDesign.test); LIFT.sku = EX.sku; LIFT.s = exStart; LIFT.e = exEnd; LIFT.f = 1.18;
generate(D('2025-01-01'), D('2025-03-31'), 'G', follow, true);

const months = []; for (let y = 2023; y <= 2024; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
const sums = { golab: {}, nana: {}, bid: {} };
lines.forEach((l) => { sums[l.sku][l.month] = (sums[l.sku][l.month] || 0) + l.qty / 12; });
const tot = (k) => months.reduce((a, m) => a + (sums[k][m] || 0), 0);
const dir = (c) => path.join(__dirname, '..', 'data', 'cases', c);
fs.writeFileSync(path.join(dir('sepideh'), '06-sales-24m.csv'),
  'period,unit,golab|کارتن ۱۲تایی,nana|کارتن ۱۲تایی,bid|کارتن ۱۲تایی\n' +
  '# def:golab=فروش خالص گلاب دوآتیشه پس از مرجوعی، همه کانال‌ها\n# def:nana=فروش خالص عرق نعناع پس از مرجوعی\n# def:bid=فروش خالص عرق بیدمشک پس از مرجوعی\n' +
  `# reported:golab=${tot('golab')}\n# reported:nana=${tot('nana')}\n# reported:bid=${tot('bid')}\n` +
  months.map((m) => `${m},کارتن ۱۲تایی,${sums.golab[m] || 0},${sums.nana[m] || 0},${sums.bid[m] || 0}`).join('\n') + '\n');

const csv = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
const HEAD = 'invoice_id,date,customer_id,channel,region,distributor,sku,qty|بطری,unit_price|EUR,discount_pct,promo_id\n';
const row = (l) => [l.invoice, l.date, l.cust, l.ch, l.region, l.dist, l.sku, l.qty, l.price.toFixed(2), l.disc, l.promo].map(csv).join(',');
const kept = lines.filter((l) => !(l.dist === 'پخش شمال' && l.month === '2024-08'));
fs.writeFileSync(path.join(dir('sepideh'), '09-invoices.csv'), HEAD + kept.map(row).join('\n') + '\n');
fs.writeFileSync(path.join(dir('sepideh'), '10-campaigns.csv'),
  'promo_id,name,type,mechanic,sku,channels,start,end,discount_pct,budget|kEUR\n' +
  campaigns.map((c) => [c.id, c.name, c.type, c.mech, c.sku, c.chs.map((x) => CH[x]).join('؛'), c.start, c.end, c.disc, c.budget].map(csv).join(',')).join('\n') + '\n');
fs.mkdirSync(path.join(dir('sepideh'), 'followup'), { recursive: true });
for (const f of fs.readdirSync(path.join(dir('sepideh'), 'followup'))) fs.unlinkSync(path.join(dir('sepideh'), 'followup', f));
fs.writeFileSync(path.join(dir('sepideh'), 'followup', '11-invoices-2025-q1.csv'), HEAD + follow.map(row).join('\n') + '\n');

// The same follow-up quarter as another system would export it: semicolons,
// English headers and values, day-first dates, decimal commas. Used to show
// the importer (column mapping, value mapping by shared customer IDs).
const EN = { 'زنجیره‌ای': 'Chain', 'سوپرمارکت': 'Supermarket', 'آنلاین': 'Online', 'عمده': 'Wholesale', 'مرکز': 'Central', 'حومه': 'Suburb', 'جنوب': 'South', 'غرب': 'West', 'شرق': 'East', 'شمال': 'North', 'ساحل': 'Coast', 'پخش مرکزی': 'Central Distribution', 'پخش جنوب': 'South Distribution', 'پخش شرق': 'East Distribution', 'پخش شمال': 'North Distribution', 'فروش مستقیم': 'Direct' };
const dmy = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
fs.writeFileSync(path.join(dir('sepideh'), 'followup', '11-erp-export-2025-q1.csv'),
  'Invoice No;Invoice Date;Customer;Sales Channel;Region;Distributor;Item Code;Qty;Unit Price (EUR);Discount %;Promotion\n' +
  follow.map((l) => [l.invoice, dmy(l.date), l.cust, EN[l.ch], EN[l.region], EN[l.dist], l.sku, l.qty, l.price.toFixed(2).replace('.', ','), l.disc, l.promo].join(';')).join('\n') + '\n');

// kouhsar: two months, no currency on price
const K = rng(7); const kl = [];
for (let i = 0; i < 46; i++) { const m = i < 23 ? '01' : '02'; kl.push([`K${1000 + i}`, `2024-${m}-${String(1 + Math.floor(K() * 28)).padStart(2, '0')}`, `R${10 + Math.floor(K() * 12)}`, ['سوپرمارکت', 'عمده'][Math.floor(K() * 2)], 'شمال', 'پخش شمال', 'black-tea', 40 + Math.floor(K() * 60), (7 + K()).toFixed(2), 0, '']); }
fs.writeFileSync(path.join(dir('kouhsar'), '07-invoices.csv'), 'invoice_id,date,customer_id,channel,region,distributor,sku,qty|کیلوگرم,unit_price,discount_pct,promo_id\n' + kl.map((r) => r.map(csv).join(',')).join('\n') + '\n');

const rev = {}; let all = 0; lines.filter((l) => l.month >= '2024-01').forEach((l) => { const v = l.qty * l.price * (1 - l.disc / 100); rev[l.dist] = (rev[l.dist] || 0) + v; all += v; });
console.log(`experiment: ${exDesign.test.length} test / ${exDesign.control.length} control stores, MDE ${(exDesign.mde * 100).toFixed(1)}%, planted +${Math.round((LIFT.f - 1) * 100)}%`);
console.log(`invoice lines: ${kept.length} (dropped ${lines.length - kept.length} for the data gap); follow-up ${follow.length}; customers ${customers.length}; churners ${customers.filter((c) => c.churnAt).length}`);
console.log('table totals (cartons):', tot('golab'), tot('nana'), tot('bid'), 'golab share', (tot('golab') / (tot('golab') + tot('nana') + tot('bid')) * 100).toFixed(1) + '%');
const y = (yy) => ['golab', 'nana', 'bid'].reduce((a, k) => a + months.filter((m) => m.startsWith(yy)).reduce((b, m) => b + (sums[k][m] || 0), 0), 0);
console.log('2023 vs 2024:', y('2023'), y('2024'));
console.log('2024 revenue share:', Object.fromEntries(Object.entries(rev).map(([k, v]) => [k, (v / all * 100).toFixed(1) + '%'])));
