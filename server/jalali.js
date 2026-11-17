'use strict';
// Jalali (Solar Hijri) date arithmetic used by the data layer. Dates are kept
// as 'YYYY/MM/DD' strings (canonical, as in the source files) and converted to
// a day index for SQL windows. Leap years follow the 33-year rule
// (year mod 33 in {1,5,9,13,17,22,26,30}), which is exact for 1343–1472.
const LEAP = new Set([1, 5, 9, 13, 17, 22, 26, 30]);
const ORIGIN = 1400; // day 0 = 1400/01/01

const isLeap = (y) => LEAP.has(((y % 33) + 33) % 33);
const monthLen = (y, m) => (m <= 6 ? 31 : m <= 11 ? 30 : isLeap(y) ? 30 : 29);
const yearLen = (y) => (isLeap(y) ? 366 : 365);

function parse(s) {
  const m = String(s || '').trim().replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > monthLen(y, mo)) return null;
  return { y, m: mo, d };
}
function toDay(s) {
  const p = typeof s === 'string' ? parse(s) : s; if (!p) return null;
  let n = 0;
  if (p.y >= ORIGIN) for (let y = ORIGIN; y < p.y; y++) n += yearLen(y);
  else for (let y = p.y; y < ORIGIN; y++) n -= yearLen(y);
  for (let m = 1; m < p.m; m++) n += monthLen(p.y, m);
  return n + p.d - 1;
}
function fromDay(n) {
  let y = ORIGIN;
  while (n < 0) { y--; n += yearLen(y); }
  while (n >= yearLen(y)) { n -= yearLen(y); y++; }
  let m = 1; while (n >= monthLen(y, m)) { n -= monthLen(y, m); m++; }
  return { y, m, d: n + 1 };
}
const pad = (x) => String(x).padStart(2, '0');
const fmt = (p) => `${p.y}/${pad(p.m)}/${pad(p.d)}`;
const monthKey = (p) => `${p.y}-${pad(p.m)}`;
const week = (day) => Math.floor(day / 7);

module.exports = { isLeap, monthLen, yearLen, parse, toDay, fromDay, fmt, monthKey, week };
