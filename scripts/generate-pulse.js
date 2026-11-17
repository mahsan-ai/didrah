'use strict';
// Synthetic answers to the customer pulse for the sample case. Deterministic.
//   node scripts/generate-pulse.js
// Writes data/cases/sepideh/pulse/12-pulse-responses.csv
// Planted truth (what the analysis should find):
//   - o1 (traceable purity) leads on believability and purchase intent
//   - o3 (heritage) scores low on distinctiveness: the space is crowded
//   - o2 (daily ritual) is liked but does not convert to intent
//   - hypothesis f6 (people judge purity by checkable signs) is supported (~70 %)
//   - hypothesis f12 (information on the bottle matters more than price) is a coin toss
//   - online buyers respond to o1 more strongly than chain-store buyers
//   - six straight-liners and three incomplete answers to be removed
const fs = require('node:fs');
const path = require('node:path');
const { rng } = require('../server/experiments');
const R = rng('sepideh-pulse');
const gauss = () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const clamp = (x) => Math.max(1, Math.min(5, Math.round(x)));
const MU = {
  o1: { appeal: 3.9, believe: 4.0, unique: 4.1, intent: 3.75 },
  o2: { appeal: 3.8, believe: 3.4, unique: 3.0, intent: 3.05 },
  o3: { appeal: 3.6, believe: 3.6, unique: 2.4, intent: 3.0 },
};
const CH = [['زنجیره‌ای', 0.45], ['سوپرمارکت', 0.33], ['آنلاین', 0.22]];
const chShift = { 'زنجیره‌ای': { o1: -0.2 }, 'سوپرمارکت': {}, 'آنلاین': { o1: 0.45, o3: -0.2 } };
const OPTS = ['o1', 'o2', 'o3'], DIMS = ['appeal', 'believe', 'unique', 'intent'];
const head = ['respondent_id', 'channel', 'order', ...OPTS.flatMap((o) => DIMS.map((d) => `${o}_${d}`)), 'h_f6', 'h_f12', 'comment'];
const COMMENTS = ['', '', '', '', 'کد ردیابی را اگر واقعاً کار کند امتحان می‌کنم', 'همه می‌گویند اصیل؛ فرقی نمی‌بینم', 'قیمت برایم مهم است', 'دوست دارم بدانم از کدام باغ است', 'بوی گلاب مهم‌تر از برچسب است', ''];
const rows = [];
for (let i = 1; i <= 152; i++) {
  let x = R(), ch = CH[0][0]; for (const [c, p] of CH) { if (x < p) { ch = c; break; } x -= p; }
  const bias = gauss() * 0.45; // some people answer high, some low
  const order = OPTS.slice().sort(() => R() - 0.5);
  const r = { respondent_id: `R${String(i).padStart(3, '0')}`, channel: ch, order: order.join('|') };
  OPTS.forEach((o) => DIMS.forEach((d) => { r[`${o}_${d}`] = clamp(MU[o][d] + bias + (d === 'intent' || d === 'believe' ? (chShift[ch][o] || 0) : 0) + gauss() * 0.85); }));
  r.h_f6 = clamp(3.75 + bias + gauss() * 0.9);
  r.h_f12 = clamp(3.35 + bias + gauss() * 1.0);
  r.comment = COMMENTS[Math.floor(R() * COMMENTS.length)];
  if (i % 25 === 0) { const v = 3 + Math.floor(R() * 2); head.slice(3, -1).forEach((k) => { r[k] = v; }); } // straight-liner
  if (i % 50 === 7) head.slice(3, 12).forEach((k) => { r[k] = ''; }); // incomplete
  rows.push(r);
}
const csv = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
const out = path.join(__dirname, '..', 'data', 'cases', 'sepideh', 'pulse', '12-pulse-responses.csv');
fs.writeFileSync(out, '# پاسخ‌های ساختگی به نظرسنجی نبض مشتری (داده مصنوعی برای نمایش)\n' + head.join(',') + '\n' + rows.map((r) => head.map((k) => csv(r[k])).join(',')).join('\n') + '\n');
const a = require('../server/pulse').analyze(fs.readFileSync(out, 'utf8'));
console.log(`responses ${a.total}, valid ${a.n}, excluded`, a.excluded, 'lead', a.lead);
a.options.forEach((o) => console.log(o.id, Object.entries(o.dims).map(([k, s]) => `${k} ${s.mean.toFixed(2)} [${s.low.toFixed(2)},${s.high.toFixed(2)}]`).join(' | ')));
a.hypotheses.forEach((h) => console.log(h.finding, h.agree.toFixed(2), h.low.toFixed(2), h.high.toFixed(2), h.verdict));
a.channels.forEach((c) => console.log(c.channel, c.n, JSON.stringify(c.intent)));
a.compare.forEach((c) => console.log(c.dim, c.a, c.b, c.mean.toFixed(2), c.low.toFixed(2), c.high.toFixed(2), c.verdict));
