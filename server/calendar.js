'use strict';
// Calendar-neutral dates. Files may use Gregorian (YYYY-MM-DD or YYYY/MM/DD,
// years 1900–2199) or Solar Hijri / Jalali dates (years 1300–1599). Both are
// converted to one day index (days since 1970-01-01, UTC), so SQL windows,
// weeks and comparisons work the same whatever calendar a file uses.
const J = require('./jalali');

const DAY = 86400000;
const JALALI_EPOCH = Date.UTC(2021, 2, 21) / DAY - J.toDay('1400/01/01'); // 1400/01/01 = 2021-03-21

const digits = (s) => String(s || '').trim().replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

function parse(s) {
  const m = digits(s).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y >= 1900 && y < 2200) {
    const t = Date.UTC(y, mo - 1, d); const back = new Date(t);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return { cal: 'gregorian', y, m: mo, d, day: t / DAY };
  }
  if (y >= 1300 && y < 1600) {
    const jd = J.toDay(`${y}/${mo}/${d}`); if (jd === null) return null;
    return { cal: 'jalali', y, m: mo, d, day: jd + JALALI_EPOCH };
  }
  return null;
}
const pad = (x) => String(x).padStart(2, '0');
function fromDay(day, cal) {
  if (cal === 'jalali') { const p = J.fromDay(day - JALALI_EPOCH); return { cal, ...p }; }
  const t = new Date(day * DAY); return { cal: 'gregorian', y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
const fmt = (p) => `${p.y}/${pad(p.m)}/${pad(p.d)}`;
const monthKey = (p) => `${p.y}-${pad(p.m)}`;
const week = (day) => Math.floor(day / 7);
const monthLen = (cal, y, m) => (cal === 'jalali' ? J.monthLen(y, m) : new Date(Date.UTC(y, m, 0)).getUTCDate());
function monthStart(cal, key) { const [y, m] = key.split('-').map(Number); return (cal === 'jalali' ? J.toDay(`${y}/${m}/01`) + JALALI_EPOCH : Date.UTC(y, m - 1, 1) / DAY); }

module.exports = { parse, fromDay, fmt, monthKey, week, monthLen, monthStart, digits };
