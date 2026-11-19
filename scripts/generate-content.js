'use strict';
// Synthetic content-performance data for the sample agency case (fictional
// coffee brand «قهوه نوا»). Deterministic. Shapes follow what platform exports
// usually look like; real exports differ in column names, which the importer
// maps by header words.
//   node scripts/generate-content.js
// Planted patterns:
//   - Instagram carousels get the most saves and shares per reach; reels get
//     the most views but the fewest saves per reach
//   - the topic «آموزش دم‌آوری» (brewing guides) gets the most saves; «تخفیف و
//     مسابقه» (giveaways) gets comments but few saves
//   - posting dropped from five a week to two in the last four weeks; views per
//     post did not change, so the drop in total views comes from frequency
//   - a handful of reels carry a large share of all views
//   - on Telegram, brewing guides are forwarded most
const fs = require('node:fs');
const path = require('node:path');
const { rng } = require('../server/experiments');
const R = rng('nova-content');
const gauss = () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const DIR = path.join(__dirname, '..', 'data', 'cases', 'nova');
const day0 = Date.UTC(2026, 4, 18) / 864e5, last = Date.UTC(2026, 10, 15) / 864e5, cut = last - 28;
const TOPICS = [['آموزش دم‌آوری', 2.0, 1.0, 1.4], ['پشت صحنه رُست', 1.0, 1.0, 1.0], ['معرفی محصول', 0.75, 0.9, 0.8], ['تخفیف و مسابقه', 0.45, 1.25, 0.9]]; // name, save mult, reach mult, follow mult
const FORMATS = [['IG reel', 2600, 0.010, 0.35], ['IG carousel', 1300, 0.040, 0.15], ['IG image', 1000, 0.016, 0.10]]; // type, base reach, save+share rate, share of rate that is shares... (simplified)
const pickW = (arr, w) => { let x = R() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < arr.length; i++) { x -= w[i]; if (x <= 0) return arr[i]; } return arr[arr.length - 1]; };
const mdy = (d) => { const t = new Date(d * 864e5); return `${String(t.getUTCMonth() + 1).padStart(2, '0')}/${String(t.getUTCDate()).padStart(2, '0')}/${t.getUTCFullYear()}`; };
const ig = [];
for (let d = day0; d <= last; d++) {
  const wd = (d + 4) % 7; // 0 = Sunday
  const posting = d > cut ? [2, 5] : [0, 1, 2, 4, 5];
  if (!posting.includes(wd)) continue;
  const [type, baseReach, rate, shareShare] = pickW(FORMATS, [0.4, 0.35, 0.25]);
  const [topic, sm, rm, fm] = pickW(TOPICS, [0.3, 0.25, 0.25, 0.2]);
  const viral = type === 'IG reel' && R() < 0.08 ? 6 + R() * 6 : 1;
  const reach = Math.round(baseReach * rm * viral * Math.exp(gauss() * 0.25));
  const views = Math.round(reach * (type === 'IG reel' ? 1.9 : type === 'IG carousel' ? 1.6 : 1.25) * Math.exp(gauss() * 0.08));
  const vr = Math.max(0.002, rate * sm * Math.exp(gauss() * 0.3)); const val = reach * vr;
  const saves = Math.round(val * (1 - shareShare)), shares = Math.round(val * shareShare);
  const likes = Math.round(reach * 0.045 * Math.exp(gauss() * 0.2)), comments = Math.round(reach * (topic === 'تخفیف و مسابقه' ? 0.03 : 0.004) * Math.exp(gauss() * 0.3));
  const follows = Math.round(reach * 0.004 * fm * Math.exp(gauss() * 0.4));
  const hour = 17 + Math.floor(R() * 5);
  ig.push([`17${String(ig.length + 1).padStart(6, '0')}`, `${mdy(d)} ${hour}:${R() < 0.5 ? '00' : '30'}`, type, `${topic} · پست ${ig.length + 1}`, topic, views, reach, likes, comments, saves, shares, follows]);
}
const csv = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
fs.writeFileSync(path.join(DIR, '02-instagram-posts.csv'), 'Post ID,Publish time,Post type,Description,Topic,Views,Reach,Likes,Comments,Saves,Shares,Follows\n' + ig.map((r) => r.map(csv).join(',')).join('\n') + '\n');
// Telegram channel export (JSON, Telegram-Desktop-like, with per-message views)
const TT = [['آموزش_دم_آوری', 1.0, 3.0], ['پشت_صحنه', 1.0, 1.0], ['محصول_تازه', 0.9, 0.8], ['تخفیف', 1.1, 0.6]];
const msgs = []; let id = 100;
for (let d = day0; d <= last; d++) {
  const wd = (d + 4) % 7; if (![1, 3, 6].includes(wd)) continue;
  const [tag, vm, fm] = pickW(TT, [0.3, 0.25, 0.25, 0.2]);
  const media = pickW(['photo', 'video', 'text'], [0.5, 0.2, 0.3]);
  const views = Math.round(1500 * vm * Math.exp(gauss() * 0.18) * (1 + (d - day0) / 900));
  const m = { id: id++, type: 'message', date: new Date((d * 864e5) + 10 * 36e5).toISOString().slice(0, 19), date_unixtime: String(Math.round(d * 86400 + 36000)), from: 'قهوه نوا', text: [`یادداشت امروز `, { type: 'hashtag', text: '#' + tag }], views, forwards: Math.round(views * 0.012 * fm * Math.exp(gauss() * 0.35)), reactions: [{ type: 'emoji', count: Math.round(views * 0.02 * Math.exp(gauss() * 0.3)), emoji: '👍' }] };
  if (media === 'photo') m.photo = `photos/photo_${m.id}.jpg`; if (media === 'video') m.media_type = 'video_file';
  msgs.push(m);
}
fs.writeFileSync(path.join(DIR, '03-telegram-channel.json'), JSON.stringify({ name: 'قهوه نوا', type: 'public_channel', id: 1000000001, messages: msgs }, null, 1) + '\n');
console.log('instagram posts', ig.length, 'last 28 days', ig.filter((r) => true).length, 'telegram messages', msgs.length);
