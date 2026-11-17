'use strict';
// Generates the synthetic operational data for the sample cases. Deterministic
// (seeded), so the files, the tests and the demo always match.
//   node scripts/generate-invoices.js
// Writes:
//   data/cases/sepideh/06-sales-24m.csv   monthly table from the accounting system (complete)
//   data/cases/sepideh/09-invoices.csv    invoice lines (one distributor-month is missing: a data gap)
//   data/cases/sepideh/10-campaigns.csv   promotions and media campaigns, budgets in Toman
//   data/cases/kouhsar/07-invoices.csv    two months, price column with no declared currency
// Planted patterns (what the named runs should find):
//   - golab in chain stores in Tehran declines through 1403 while online grows
//   - P2 «۱+۱» on golab: big spike, then a deep dip (sales pulled forward)
//   - P1 percentage discount on nana: moderate lift, no dip
//   - P3 gift with purchase online: lift and a small halo afterwards
//   - C1 Instagram media campaign: tiny effect for a large budget
//   - one distributor (پخش البرز) carries close to half of revenue
//   - several chain/supermarket customers stop buying from 1403/04–06
//   - پخش خزر has no invoices for 1403/06 (the accounting table still has them)
const fs = require('node:fs');
const path = require('node:path');
const J = require('../server/jalali');

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(1405);
const pick = (a) => a[Math.floor(R() * a.length)];

const START = J.toDay('1402/01/01'), END = J.toDay('1403/12/30');
const SKUS = { golab: { price: 1800000, base: 1.0 }, nana: { price: 950000, base: 0.42 }, bid: { price: 1050000, base: 0.23 } };
const REGION_DIST = { 'تهران': 'پخش البرز', 'کرج': 'پخش البرز', 'اصفهان': 'پخش زاگرس', 'شیراز': 'پخش زاگرس', 'مشهد': 'پخش کویر', 'تبریز': 'پخش خزر', 'رشت': 'پخش خزر' };
const CH = { chain: 'زنجیره‌ای', super: 'سوپرمارکت', online: 'آنلاین', whole: 'عمده' };

// customers
const customers = [];
const add = (n, ch, size, regions) => { for (let i = 0; i < n; i++) { const region = pick(regions); customers.push({ id: `C${String(customers.length + 1).padStart(3, '0')}`, ch, size: size * (0.6 + R() * 0.8), region, dist: ch === 'online' ? 'فروش مستقیم' : REGION_DIST[region], every: ch === 'super' ? 2 : 1, churnAt: null }); } };
add(10, 'chain', 26, ['تهران', 'تهران', 'تهران', 'کرج', 'اصفهان', 'مشهد']);
add(48, 'super', 4.5, ['تهران', 'تهران', 'تهران', 'تهران', 'کرج', 'اصفهان', 'شیراز', 'مشهد', 'تبریز']);
add(3, 'online', 20, ['تهران']);
add(16, 'whole', 11, ['تهران', 'تهران', 'تهران', 'اصفهان', 'شیراز', 'مشهد', 'تبریز', 'رشت']);
// churners: stop in 1403/07..1403/09
['super', 'super', 'super', 'super', 'chain', 'whole'].forEach((ch) => { const c = customers.find((x) => x.ch === ch && !x.churnAt && x.region !== 'تهران' || (x.ch === ch && !x.churnAt && ch === 'chain' && x.region === 'کرج')); if (c) c.churnAt = J.toDay(`1403/0${4 + Math.floor(R() * 3)}/01`); });

const campaigns = [
  { id: 'P1', name: 'تخفیف پانزده درصدی عرق نعناع', type: 'promo', mech: 'discount', sku: 'nana', chs: ['chain', 'super', 'whole'], start: '1402/11/01', end: '1402/11/28', disc: 15, budget: 80000000, during: 1.38, post: 0.97 },
  { id: 'C1', name: 'کمپین اینستاگرام اصالت کاشان', type: 'media', mech: 'media', sku: 'golab', chs: ['chain', 'super', 'online', 'whole'], start: '1402/06/01', end: '1402/06/31', disc: 0, budget: 400000000, during: 1.03, post: 1.0 },
  { id: 'P3', name: 'هدیه بطری کوچک با خرید گلاب', type: 'promo', mech: 'gift', sku: 'golab', chs: ['online'], start: '1403/03/01', end: '1403/03/28', disc: 0, budget: 60000000, during: 1.45, post: 1.08 },
  { id: 'P2', name: 'یکی بخر دوتا ببر گلاب دوآتیشه', type: 'promo', mech: 'bogo', sku: 'golab', chs: ['chain', 'super'], start: '1403/08/01', end: '1403/08/21', disc: 50, budget: 120000000, during: 2.1, post: 0.42 },
];
campaigns.forEach((c) => { c.s = J.toDay(c.start); c.e = J.toDay(c.end); });

function demand(c, sku, day) {
  const t = (day - START) / 30.4;               // months since start
  const season = 1 + 0.12 * Math.sin((t + 2) / 12 * 2 * Math.PI);
  let f = SKUS[sku].base * season * (1 + 0.012 * t);
  if (c.ch === 'online') f *= 1 + Math.max(0, t - 10) * 0.045;               // online grows in 1403
  if (c.ch === 'chain' && sku === 'golab' && (c.region === 'تهران' || c.region === 'کرج') && day >= J.toDay('1403/01/01')) {
    const Y = J.toDay('1404/01/01');
    if (day < Y) f *= Math.max(0.5, 1 - (day - J.toDay('1403/01/01')) / 30.4 * 0.04);
    else f *= Math.max(0.5, 1 - (Y - J.toDay('1403/01/01')) / 30.4 * 0.04) * (1 + (day - Y) / 30.4 * 0.06); // after the decision: recovery
  }
  let disc = 0, promo = '';
  for (const p of campaigns) {
    if (p.sku !== sku || !p.chs.includes(c.ch)) continue;
    if (day >= p.s && day <= p.e) { f *= p.during; disc = p.disc; promo = p.id; }
    else if (day > p.e && day <= p.e + 28) f *= p.post;
  }
  return { f, disc, promo };
}

const lines = []; let inv = 1;
for (let wk = J.week(START); wk <= J.week(END); wk++) {
  for (const c of customers) {
    if (c.churnAt && wk * 7 >= c.churnAt) continue;
    if (c.every === 2 && (wk + c.id.charCodeAt(3)) % 2) continue;
    const day = Math.min(END, Math.max(START, wk * 7 + Math.floor(R() * 7)));
    const invoiceId = `F${String(inv++).padStart(6, '0')}`;
    for (const sku of Object.keys(SKUS)) {
      const d = demand(c, sku, day);
      const cartons = Math.round(c.size * c.every * d.f * (0.75 + R() * 0.5) / 3);
      if (cartons <= 0) continue;
      const p = J.fromDay(day);
      const price = Math.round(SKUS[sku].price * (1 + 0.025 * ((day - START) / 30.4)) / 1000) * 1000; // monthly price rises
      lines.push({ invoice: invoiceId, date: J.fmt(p), month: J.monthKey(p), cust: c.id, ch: CH[c.ch], region: c.region, dist: c.dist, sku, qty: cartons * 12, price, disc: d.disc, promo: d.promo });
    }
  }
}

// follow-up quarter (1404/01–03), written separately and NOT seeded: it is uploaded
// during the demo to show the decision monitor updating. No promotion is repeated.
const F0 = J.toDay('1404/01/01'), F1 = J.toDay('1404/03/31'); const follow = [];
for (let wk = J.week(F0); wk <= J.week(F1); wk++) {
  for (const c of customers) {
    if (c.churnAt) continue;
    if (c.every === 2 && (wk + c.id.charCodeAt(3)) % 2) continue;
    const day = Math.min(F1, Math.max(F0, wk * 7 + Math.floor(R() * 7)));
    const invoiceId = `G${String(inv++).padStart(6, '0')}`;
    for (const sku of Object.keys(SKUS)) {
      const d = demand(c, sku, day);
      const cartons = Math.round(c.size * c.every * d.f * (0.75 + R() * 0.5) / 3);
      if (cartons <= 0) continue;
      const p = J.fromDay(day);
      const price = Math.round(SKUS[sku].price * (1 + 0.025 * ((day - START) / 30.4)) / 1000) * 1000;
      follow.push({ invoice: invoiceId, date: J.fmt(p), month: J.monthKey(p), cust: c.id, ch: CH[c.ch], region: c.region, dist: c.dist, sku, qty: cartons * 12, price, disc: 0, promo: '' });
    }
  }
}

// accounting table (complete), in cartons
const months = []; for (let y = 1402; y <= 1403; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
const sums = { golab: {}, nana: {}, bid: {} };
lines.forEach((l) => { sums[l.sku][l.month] = (sums[l.sku][l.month] || 0) + l.qty / 12; });
const tot = (k) => months.reduce((a, m) => a + (sums[k][m] || 0), 0);
const dir = (c) => path.join(__dirname, '..', 'data', 'cases', c);
fs.writeFileSync(path.join(dir('sepideh'), '06-sales-24m.csv'),
  'period,unit,golab|کارتن ۱۲تایی,nana|کارتن ۱۲تایی,bid|کارتن ۱۲تایی\n' +
  '# def:golab=فروش خالص گلاب دوآتیشه پس از مرجوعی، همه کانال‌ها\n# def:nana=فروش خالص عرق نعناع پس از مرجوعی\n# def:bid=فروش خالص عرق بیدمشک پس از مرجوعی\n' +
  `# reported:golab=${tot('golab')}\n# reported:nana=${tot('nana')}\n# reported:bid=${tot('bid')}\n` +
  months.map((m) => `${m},کارتن ۱۲تایی,${sums.golab[m] || 0},${sums.nana[m] || 0},${sums.bid[m] || 0}`).join('\n') + '\n');

// invoice file: drop پخش خزر in 1403/06 (data gap)
const kept = lines.filter((l) => !(l.dist === 'پخش خزر' && l.month === '1403-06'));
const csv = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
fs.writeFileSync(path.join(dir('sepideh'), '09-invoices.csv'),
  'invoice_id,date,customer_id,channel,region,distributor,sku,qty|بطری,unit_price|ریال,discount_pct,promo_id\n' +
  kept.map((l) => [l.invoice, l.date, l.cust, l.ch, l.region, l.dist, l.sku, l.qty, l.price, l.disc, l.promo].map(csv).join(',')).join('\n') + '\n');
fs.writeFileSync(path.join(dir('sepideh'), '10-campaigns.csv'),
  'promo_id,name,type,mechanic,sku,channels,start,end,discount_pct,budget|تومان\n' +
  campaigns.map((c) => [c.id, c.name, c.type, c.mech, c.sku, c.chs.map((x) => CH[x]).join('؛'), c.start, c.end, c.disc, c.budget].map(csv).join(',')).join('\n') + '\n');

fs.mkdirSync(path.join(dir('sepideh'), 'followup'), { recursive: true });
fs.writeFileSync(path.join(dir('sepideh'), 'followup', '11-invoices-1404-q1.csv'),
  'invoice_id,date,customer_id,channel,region,distributor,sku,qty|بطری,unit_price|ریال,discount_pct,promo_id\n' +
  follow.map((l) => [l.invoice, l.date, l.cust, l.ch, l.region, l.dist, l.sku, l.qty, l.price, l.disc, l.promo].map(csv).join(',')).join('\n') + '\n');

// kouhsar: two months, no currency on price, mixed units
const K = rng(7); const kl = [];
for (let i = 0; i < 46; i++) { const m = i < 23 ? '01' : '02'; kl.push([`K${1000 + i}`, `1403/${m}/${String(1 + Math.floor(K() * 28)).padStart(2, '0')}`, `R${10 + Math.floor(K() * 12)}`, pick(['سوپرمارکت', 'عمده']), 'لاهیجان', 'پخش شمال', 'black-tea', 40 + Math.floor(K() * 60), 3200000 + Math.floor(K() * 400000), 0, '']); }
fs.writeFileSync(path.join(dir('kouhsar'), '07-invoices.csv'), 'invoice_id,date,customer_id,channel,region,distributor,sku,qty|کیلوگرم,unit_price,discount_pct,promo_id\n' + kl.map((r) => r.map(csv).join(',')).join('\n') + '\n');

const rev = {}; let all = 0; lines.filter((l) => l.month >= '1403-01').forEach((l) => { const v = l.qty * l.price * (1 - l.disc / 100); rev[l.dist] = (rev[l.dist] || 0) + v; all += v; });
console.log(`follow-up lines (1404 Q1): ${follow.length}`);
console.log(`invoice lines: ${kept.length} (dropped ${lines.length - kept.length} for the data gap); customers ${customers.length}; churners ${customers.filter((c) => c.churnAt).length}`);
console.log('table totals (cartons):', tot('golab'), tot('nana'), tot('bid'), 'golab share', (tot('golab') / (tot('golab') + tot('nana') + tot('bid')) * 100).toFixed(1) + '%');
const y = (yy) => ['golab', 'nana', 'bid'].reduce((a, k) => a + months.filter((m) => m.startsWith(yy)).reduce((b, m) => b + (sums[k][m] || 0), 0), 0);
console.log('1402 vs 1403:', y('1402'), y('1403'));
console.log('1403 revenue share by distributor:', Object.fromEntries(Object.entries(rev).map(([k, v]) => [k, (v / all * 100).toFixed(1) + '%'])));
