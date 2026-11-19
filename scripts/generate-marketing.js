'use strict';
// Synthetic marketing data for the sample case «قهوه نوا». Deterministic.
//   node scripts/generate-marketing.js
// Writes data/cases/nova/:
//   04-meta-ads.csv          Meta Ads Manager-like export, daily × campaign × region
//   05-google-ads.csv        Google Ads-like export, daily × campaign, currency in a column
//   06-budget-plan.csv       planned budget per channel and month (EUR)
//   07-orders.csv            online orders by region, March to the day before the test
//   followup/08-orders-test-period.csv   orders during and after the hold-back test (not seeded)
// Planted truth:
//   - Meta ads really add about 10 % of orders where they run; Meta reports
//     about 30 % of orders as its own purchases
//   - Google brand search reports a very high return; it mostly catches people
//     already looking for the brand (real effect about 2 %)
//   - Meta spend runs about 20 % over plan; the influencer line has a plan but no data
//   - a hold-back test pauses Meta in the test regions of a design made by the
//     same pure function the app uses (same spec, same seed)
const fs = require('node:fs');
const path = require('node:path');
const XP = require('../server/experiments');
const R = XP.rng('nova-marketing');
const gauss = () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const pois = (l) => { if (l > 40) return Math.max(0, Math.round(l + Math.sqrt(l) * gauss())); let L = Math.exp(-l), k = 0, p = 1; do { k++; p *= R(); } while (p > L); return k - 1; };
const DIR = path.join(__dirname, '..', 'data', 'cases', 'nova');
const EX = require('../data/scripted/nova.json').experiment;
const D = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
const iso = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
const START = D('2026-03-01'), TEST = D(EX.start), TEST_END = TEST + EX.weeks * 7 - 1, END = D('2026-10-31');
const REGIONS = Array.from({ length: 16 }, (_, i) => ({ id: `R${String(i + 1).padStart(2, '0')}`, base: 6 + R() * 22 }));
const META = 0.10, GOOGLE = 0.02, PRICE = 12.5;
let paused = new Set();
const lines = [], meta = [], google = [];
let inv = 1;
function day(d) {
  const wk = [1.0, 0.92, 0.95, 0.97, 1.05, 1.18, 1.12][(d + 4) % 7];
  const trend = 1 + (d - START) / 365 * 0.15;
  let all = 0;
  for (const r of REGIONS) {
    const metaOn = !(paused.has(r.id) && d >= TEST && d <= TEST_END);
    const lam = r.base * wk * trend * (1 + (metaOn ? META : 0) + GOOGLE);
    const orders = pois(lam); all += orders;
    if (orders > 0) lines.push([`W${String(inv++).padStart(6, '0')}`, iso(d), `WEB-${r.id}`, 'آنلاین', r.id, 'ارسال مستقیم', 'beans', orders, PRICE.toFixed(2), 0, '']);
    if (metaOn) for (const [camp, share, cpm] of [['Prospecting · cold', 0.65, 7.5], ['Retargeting · site visitors', 0.35, 11]]) {
      const spend = r.base * 0.42 * share * 1.2 * Math.exp(gauss() * 0.15); const imp = Math.round(spend / cpm * 1000);
      const claimed = Math.round(orders * 0.30 * share * Math.exp(gauss() * 0.2) * (camp.startsWith('Retarget') ? 1.6 : 0.7));
      meta.push([iso(d), camp, r.id, spend.toFixed(2), imp, Math.round(imp * (camp.startsWith('Retarget') ? 0.013 : 0.008)), claimed, (claimed * PRICE * 1.1).toFixed(2)]);
    }
  }
  for (const [camp, share, cpc, conv] of [['Search · brand', 0.35, 0.35, 0.10], ['Search · generic coffee', 0.65, 0.9, 0.025]]) {
    const cost = 40 * share * Math.exp(gauss() * 0.12); const clicks = Math.round(cost / cpc); const c = Math.round(all * conv * Math.exp(gauss() * 0.15));
    google.push([iso(d), camp, cost.toFixed(2), 'EUR', Math.round(clicks * (camp.includes('brand') ? 4 : 22)), clicks, c, (c * PRICE * 1.1).toFixed(2)]);
  }
}
for (let d = START; d < TEST; d++) day(d);
// the test is designed before it starts, from the orders that exist then
const rows = lines.map((l) => ({ day: D(l[1]), customer_id: l[2], channel: l[3], region: l[4], distributor: l[5], sku: l[6], qty: l[7] }));
const design = XP.design(rows, { sku: EX.sku, channel: EX.channel, unit: EX.unit, startDay: TEST, weeks: EX.weeks, preWeeks: EX.preWeeks, seed: EX.seed });
paused = new Set(design.test);
const preCount = lines.length;
for (let d = TEST; d <= END; d++) day(d);
const csv = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
const write = (f, head, rs) => fs.writeFileSync(path.join(DIR, f), head + '\n' + rs.map((r) => r.map(csv).join(',')).join('\n') + '\n');
const OH = 'invoice_id,date,customer_id,channel,region,distributor,sku,qty|سفارش,unit_price|EUR,discount_pct,promo_id';
write('07-orders.csv', OH, lines.slice(0, preCount));
write('followup/08-orders-test-period.csv', OH, lines.slice(preCount));
write('04-meta-ads.csv', 'Day,Campaign name,Region,Amount spent (EUR),Impressions,Link clicks,Results,Purchase conversion value', meta);
write('05-google-ads.csv', 'Day,Campaign,Cost,Currency code,Impressions,Clicks,Conversions,Conv. value', google);
const months = []; for (let m = 3; m <= 10; m++) months.push(`2026-${String(m).padStart(2, '0')}`);
write('06-budget-plan.csv', 'Channel,Month,Planned budget (EUR)', months.flatMap((m) => [['Meta', m, 3000], ['Google Ads', m, 1200], ['Influencer', m, 900]]));
const sum = (a, i) => a.reduce((s, r) => s + Number(r[i]), 0);
console.log(`design: ${design.test.length} test / ${design.control.length} control regions, MDE ${(design.mde * 100).toFixed(1)}%, issues ${design.issues.length}`);
console.log(`orders pre ${preCount} lines, test-period ${lines.length - preCount}; meta spend ${sum(meta, 3).toFixed(0)} EUR claimed ${sum(meta, 6)} purchases; google cost ${sum(google, 2).toFixed(0)} conv ${sum(google, 6)}; orders total ${sum(lines, 7)}`);
