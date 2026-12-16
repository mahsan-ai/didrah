'use strict';
// Content performance: one row per post or message, from any platform export.
// No platform is assumed. Column roles come from header words (Views,
// Impressions, Plays, Reach, Accounts reached, Saves, Shares, Forwards, …, in
// English or Persian). A Telegram-style JSON export is read if its messages
// carry view counts; if they don't, the file is accepted and says so.
//
// Rules:
//   - metrics are never pooled across platforms: a Telegram "view" and an
//     Instagram "view" are counted differently;
//   - a rate uses reach as its base when the platform reports reach, and views
//     otherwise, and the base is named next to every number;
//   - one group leads another only when the 95 % interval of the difference
//     excludes zero; groups with fewer than MIN_N posts are shown but not ranked;
//   - posting time and frequency effects are associations, never causes.

const MIN_N = 8;
const FA_DIG = (s) => String(s).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
const fa = (x) => String(x).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const num = (n) => fa(Math.round(n).toLocaleString('en-US')).replace(/,/g, '٬');
const pc = (x, d = 1) => fa((Math.round(x * 100 * 10 ** d) / 10 ** d).toString()) + '٪';
const sg = (x) => (x >= 0 ? '+' : '−') + fa(Math.abs(Math.round(x * 1000) / 10).toString()) + '٪';
const parseCsv = (t) => require('./ingest').parseCsv(t);
const tq = (df) => require('./experiments').tq(df);

const ROLES = [
  ['date', /^(publish(ed)?[ _]?(time|date)|date|time|posted|created|تاریخ|زمان)/i],
  ['id', /^(post[ _]?id|message[ _]?id|id|permalink|link|شناسه|لینک)$/i],
  ['platform', /^(platform|network|channel[ _]?name|account|پلتفرم|شبکه)$/i],
  ['format', /^(post[ _]?type|type|format|media[ _]?type|نوع|قالب)$/i],
  ['topic', /^(topic|theme|pillar|category|tag|موضوع|محور|دسته)$/i],
  ['views', /^(views?|impressions?|plays?|video[ _]?views?|بازدید|نمایش)$/i],
  ['reach', /^(reach|accounts[ _]?reached|دسترسی|مخاطب منحصربه‌فرد)$/i],
  ['likes', /^(likes?|reactions?|لایک|واکنش)$/i],
  ['comments', /^(comments?|replies|کامنت|نظر)$/i],
  ['saves', /^(saves?|saved|ذخیره)$/i],
  ['shares', /^(shares?|forwards?|reposts?|اشتراک|فوروارد)$/i],
  ['follows', /^(follows?|new[ _]?followers?|subscribers?[ _]?gained|joins?|فالو|عضو جدید)$/i],
  ['clicks', /^(link[ _]?clicks?|clicks?|website[ _]?taps?|کلیک)$/i],
];
const METRIC_FA = { views: 'بازدید', reach: 'دسترسی', likes: 'لایک', comments: 'کامنت', saves: 'ذخیره', shares: 'اشتراک‌گذاری', follows: 'فالوور تازه', clicks: 'کلیک' };
const isNum = (v) => v !== '' && v !== undefined && Number.isFinite(Number(FA_DIG(v).replace(/,/g, '')));
const toNum = (v) => (v === '' || v === undefined || v === null ? null : Number(FA_DIG(v).replace(/,/g, '')));
function parseDate(v) {
  const s = FA_DIG(String(v || '')).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) { const y = +m[1]; if (y < 1700) { const C = require('./calendar'); const p = C.parse(`${m[1]}/${m[2]}/${m[3]}`); return p ? p.day : null; } return Date.UTC(y, m[2] - 1, +m[3]) / 864e5; }
  m = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/); // Meta exports: MM/DD/YYYY
  if (m) return Date.UTC(+m[3], +m[1] - 1, +m[2]) / 864e5;
  return null;
}
const iso = (day) => new Date(day * 864e5).toISOString().slice(0, 10);

function fromCsv(text, name) {
  const rows = parseCsv(String(text).replace(/^﻿/, '')).filter((r) => r.some((c) => String(c).trim()));
  if (rows.length < 3) return null;
  const H = rows[0].map((h) => String(h).trim());
  const role = {}; H.forEach((h) => { const r = ROLES.find(([, re]) => re.test(h)); if (r && !role[r[0]]) role[r[0]] = h; });
  if (!role.date || !(role.views || role.reach)) return null;
  const others = ['likes', 'comments', 'saves', 'shares'].filter((k) => role[k]);
  if (!others.length) return null; // a sales table also has a date and a number; content has engagement columns
  const body = rows.slice(1).map((r) => Object.fromEntries(H.map((h, i) => [h, String(r[i] ?? '').trim()])));
  if (!body.every((r) => parseDate(r[role.date]) !== null)) return null;
  const platform = role.platform ? null : guessPlatform(name, [...H, ...(role.format ? body.slice(0, 50).map((r) => r[role.format]) : [])]);
  return { source: 'csv', columns: role, rows: body.map((r) => ({ platform: role.platform ? r[role.platform] : platform, id: role.id ? r[role.id] : '', day: parseDate(r[role.date]), format: role.format ? r[role.format] : '—', topic: role.topic ? r[role.topic] || '—' : '—',
    ...Object.fromEntries(Object.keys(METRIC_FA).map((k) => [k, role[k] && isNum(r[role[k]]) ? toNum(r[role[k]]) : null])) })) };
}
function guessPlatform(name, headers) {
  const n = String(name).toLowerCase() + ' ' + headers.join(' ').toLowerCase();
  return /insta|(^|[^a-z])ig([^a-z]|$)|reel|carousel/.test(n) ? 'Instagram' : /telegram|تلگرام|forward/.test(n) ? 'Telegram' : /tiktok/.test(n) ? 'TikTok' : /youtube/.test(n) ? 'YouTube' : /linkedin/.test(n) ? 'LinkedIn' : 'نامشخص';
}
// Telegram-style JSON: { name, type, messages: [{ id, date, text, views?, forwards?, reactions?, media_type?, photo? }] }
function fromJson(text) {
  let j; try { j = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { return null; }
  const msgs = j && Array.isArray(j.messages) ? j.messages.filter((m) => m && (m.type === undefined || m.type === 'message')) : null;
  if (!msgs || !msgs.length) return null;
  const plain = (t) => Array.isArray(t) ? t.map((x) => (typeof x === 'string' ? x : x.text || '')).join('') : String(t || '');
  const withViews = msgs.filter((m) => Number.isFinite(Number(m.views)));
  const fmt = (m) => m.media_type === 'video_file' || m.media_type === 'animation' ? 'ویدیو' : m.photo ? 'تصویر' : m.media_type === 'voice_message' || m.media_type === 'audio_file' ? 'صوت' : 'متن';
  const tagOf = (m) => { const t = plain(m.text); const h = t.match(/#([\p{L}\p{N}_‌]+)/u); return h ? h[1].replace(/_/g, ' ') : '—'; };
  return { source: 'json', channel: j.name || '', noViews: withViews.length === 0, columns: { date: 'date', views: withViews.length ? 'views' : null, shares: 'forwards', likes: 'reactions' },
    rows: msgs.map((m) => ({ platform: 'Telegram', id: String(m.id), day: parseDate(m.date), format: fmt(m), topic: tagOf(m), views: Number.isFinite(Number(m.views)) ? Number(m.views) : null, reach: null,
      likes: Array.isArray(m.reactions) ? m.reactions.reduce((a, r) => a + (Number(r.count) || 0), 0) : null, comments: null, saves: null, shares: Number.isFinite(Number(m.forwards)) ? Number(m.forwards) : null, follows: null, clicks: null })).filter((r) => r.day !== null) };
}
function read(text, name = '') { return /\.json$/i.test(name) ? fromJson(text) : fromCsv(text, name); }
const isContent = (text, name) => !!read(text, name);

// ---- statistics
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const variance = (a) => { if (a.length < 2) return 0; const m = mean(a); return a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1); };
const median = (a) => { const s = a.slice().sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
function welch(a, b) { const va = variance(a) / a.length, vb = variance(b) / b.length, d = mean(a) - mean(b), se = Math.sqrt(va + vb); const df = (va + vb) ** 2 / ((va ** 2) / (a.length - 1 || 1) + (vb ** 2) / (b.length - 1 || 1)) || 1; const h = tq(Math.max(1, Math.floor(df))) * se; return { d, low: d - h, high: d + h }; }

// ---- analysis per platform
function analyzePlatform(rows, platform, lastDay) {
  const hasReach = rows.some((r) => r.reach !== null);
  const base = hasReach ? 'reach' : 'views';
  const valueKeys = ['saves', 'shares'].filter((k) => rows.some((r) => r[k] !== null));
  const valueFa = valueKeys.map((k) => METRIC_FA[k]).join(' و ');
  const rate = (r) => (r[base] ? valueKeys.reduce((a, k) => a + (r[k] || 0), 0) / r[base] : null);
  const posts = rows.filter((r) => r[base]);
  if (!posts.length) return { platform, posts: 0 }; // e.g. a channel export without view counts: nothing to rate
  const groups = (key) => {
    const vals = [...new Set(posts.map((r) => r[key]))];
    const out = vals.map((v) => { const g = posts.filter((r) => r[key] === v); const rs = g.map(rate).filter((x) => x !== null);
      return { value: v, n: g.length, medianViews: median(g.map((r) => r.views ?? r.reach)), rate: mean(rs), followsPer1k: g.some((r) => r.follows !== null) ? g.reduce((a, r) => a + (r.follows || 0), 0) / g.reduce((a, r) => a + r[base], 0) * 1000 : null, rates: rs }; })
      .sort((x, y) => y.rate - x.rate);
    out.forEach((g) => { if (g.n < MIN_N) { g.verdict = 'small'; return; } const rest = posts.filter((r) => r[key] !== g.value).map(rate).filter((x) => x !== null); if (rest.length < MIN_N) { g.verdict = 'none'; return; } const w = welch(g.rates, rest); g.vsRest = w; g.verdict = w.low > 0 ? 'higher' : w.high < 0 ? 'lower' : 'same'; });
    return out.map(({ rates, ...g }) => g);
  };
  // last 28 days vs the 28 before
  const w = (a, b) => posts.filter((r) => r.day > lastDay - a && r.day <= lastDay - b);
  const now = w(28, 0), prev = w(56, 28);
  const tot = (g) => g.reduce((a, r) => a + (r.views ?? r.reach), 0);
  const trend = prev.length && now.length ? { postsNow: now.length, postsPrev: prev.length, viewsNow: tot(now), viewsPrev: tot(prev), perPostNow: tot(now) / now.length, perPostPrev: tot(prev) / prev.length } : null;
  if (trend) { trend.total = trend.viewsNow / trend.viewsPrev - 1; trend.count = trend.postsNow / trend.postsPrev - 1; trend.perPost = trend.perPostNow / trend.perPostPrev - 1;
    // the median post is not moved by one viral post; the mean is
    trend.medianNow = median(now.map((r) => r.views ?? r.reach)); trend.medianPrev = median(prev.map((r) => r.views ?? r.reach)); trend.perPostMedian = trend.medianNow / trend.medianPrev - 1;
    const vir = (g) => { const m = median(g.map((r) => r.views ?? r.reach)); return g.filter((r) => (r.views ?? r.reach) > 3 * m).length; };
    trend.viralPrev = vir(prev); trend.viralNow = vir(now);
    const lt = Math.log(trend.viewsNow / trend.viewsPrev); trend.fromCount = lt ? Math.log(trend.postsNow / trend.postsPrev) / lt : 0; }
  // concentration
  const sorted = posts.map((r) => r.views ?? r.reach).sort((a, b) => b - a); const top = Math.max(1, Math.round(sorted.length / 10));
  const conc = { topShare: sorted.slice(0, top).reduce((a, b) => a + b, 0) / (sorted.reduce((a, b) => a + b, 0) || 1), top };
  return { platform, posts: posts.length, from: iso(Math.min(...posts.map((r) => r.day))), to: iso(Math.max(...posts.map((r) => r.day))), base, valueKeys, valueFa, hasFollows: rows.some((r) => r.follows !== null),
    formats: groups('format'), topics: groups('topic'), trend, conc, totals: Object.fromEntries(Object.keys(METRIC_FA).map((k) => [k, rows.some((r) => r[k] !== null) ? rows.reduce((a, r) => a + (r[k] || 0), 0) : null])) };
}

function analyze(items) {
  // items: [{ evidence, rows, noViews }]
  const rows = items.flatMap((i) => i.rows);
  if (!rows.length) return null;
  const lastDay = Math.max(...rows.map((r) => r.day));
  const platforms = [...new Set(rows.map((r) => r.platform))];
  return { platforms: platforms.map((p) => analyzePlatform(rows.filter((r) => r.platform === p), p, lastDay)).filter((x) => x.posts), noViews: items.filter((i) => i.noViews).map((i) => i.evidence), minN: MIN_N, lastDay: iso(lastDay) };
}

// ---- answer cards (same shape as the operational layer's decision cards)
function card(title, claim, evidence, level, reasons, action, risk, gap) { return { title, answer: { claim, evidence, confidence: { level, reasons }, action, risk, data_gap: gap } }; }
function answers(a) {
  if (!a) return [];
  const out = [];
  a.platforms.forEach((p) => {
    const baseFa = p.base === 'reach' ? 'دسترسی' : 'بازدید';
    const rateFa = `(${p.valueFa}) ÷ ${baseFa}`;
    const lead = (gs) => gs.filter((g) => g.verdict === 'higher');
    const low = (gs) => gs.filter((g) => g.verdict === 'lower');
    const few = p.posts < 30;
    const reasons = (extra) => [`${fa(p.posts)} پست از ${fa(p.from)} تا ${fa(p.to)}`, few ? 'کمتر از سی پست: نتیجه‌ها شکننده‌اند' : 'نمونه کافی برای مقایسه گروه‌ها', ...extra];
    if (p.valueKeys.length) {
      for (const [key, label] of [['formats', 'قالب'], ['topics', 'موضوع']]) {
        const gs = p[key]; if (gs.length < 2 || gs.every((g) => g.value === '—')) continue;
        const L = lead(gs), W = low(gs);
        out.push(card(`${p.platform}: کدام ${label} ارزش بیشتری ساخته؟`,
          L.length ? `در ${p.platform}، ${label} «${L.map((g) => g.value).join('»، «')}» به نسبت ${baseFa} ${p.valueFa} بیشتری گرفته است؛ ${W.length ? `«${W.map((g) => g.value).join('»، «')}» کمتر از بقیه.` : 'باقی گروه‌ها تفاوت روشنی ندارند.'}` : `در ${p.platform}، هیچ ${label}ی به‌طور روشن از بقیه ${p.valueFa} بیشتری نگرفته است.`,
          gs.map((g) => ({ label: `${g.value} (${fa(g.n)} پست)`, value: `${pc(g.rate, 2)} نرخ ${p.valueFa} • میانه ${baseFa === 'دسترسی' ? 'بازدید' : baseFa} ${num(g.medianViews)}${g.followsPer1k !== null ? ` • ${fa((Math.round(g.followsPer1k * 10) / 10).toString())} فالوور در هر هزار ${baseFa}` : ''}${g.verdict === 'small' ? ' • نمونه کم' : ''}`, ref: '' })),
          L.length && !few ? 'medium' : 'low',
          reasons([`نرخ = ${rateFa}، میانگین روی پست‌ها؛ برتری فقط وقتی که بازه ۹۵٪ اختلاف با بقیه صفر را در بر نگیرد`, `گروه‌های کمتر از ${fa(MIN_N)} پست رتبه نمی‌گیرند`]),
          L.length ? `سهم «${L[0].value}» را در برنامه دو هفته آینده بیشتر کنید و همین مقایسه را بعد از آن دوباره اجرا کنید.` : `پیش از تغییر برنامه، با هر ${label} دست‌کم ${fa(MIN_N)} پست منتشر کنید تا مقایسه ممکن شود.`,
          `${label}ها با موضوع، زمان انتشار و تبلیغ پولی هم‌زمان عوض می‌شوند؛ این مقایسه علت را جدا نمی‌کند.`,
          ['هزینه تولید هر قالب', 'اثر تبلیغ پولی روی هر پست', ...(p.hasFollows ? [] : ['فالوور تازه به تفکیک پست'])]));
      }
    }
    if (p.trend) {
      const t = p.trend; const flat = Math.abs(t.total) < 0.05;
      // frequency explains the change when the typical post did not move but the number of posts did
      const byCount = !flat && Math.abs(t.count) > 0.2 && Math.sign(t.count) === Math.sign(t.total) && (t.total < 0 ? t.perPostMedian > -0.15 : t.perPostMedian < 0.15);
      const viralNote = t.viralPrev !== t.viralNow ? ` میانگین بازدید هر پست (${sg(t.perPost)}) گمراه‌کننده است: ${fa(t.viralPrev)} پست پربازدید (بیش از سه برابر میانه) در دوره قبل بود و ${fa(t.viralNow)} پست در دوره اخیر.` : '';
      out.push(card(`${p.platform}: ${flat ? 'بازدید تقریباً ثابت مانده' : `بازدید چرا ${t.total < 0 ? 'افت کرده' : 'بالا رفته'}؟`}`,
        `بازدید کل ۲۸ روز اخیر نسبت به ۲۸ روز قبل ${sg(t.total)} تغییر کرده و تعداد پست ${sg(t.count)}. ${flat ? 'تغییر معناداری دیده نمی‌شود.' : byCount ? `بازدید پست معمولی (میانه) ${sg(t.perPostMedian)} تغییر کرده، یعنی ${t.total < 0 ? 'بدتر نشده' : 'بهتر نشده'}؛ پس بیشتر این تغییر از ${t.count < 0 ? 'کمتر شدن' : 'بیشتر شدن'} تعداد انتشار است، نه از ${t.total < 0 ? 'ضعیف شدن' : 'بهتر شدن'} محتوا.` : `بازدید پست معمولی (میانه) هم ${sg(t.perPostMedian)} تغییر کرده؛ پس تغییر فقط از تعداد انتشار نیست.`}${viralNote}`,
        [{ label: 'بازدید کل', value: `${num(t.viewsPrev)} ← ${num(t.viewsNow)}`, ref: '' }, { label: 'تعداد پست', value: `${fa(t.postsPrev)} ← ${fa(t.postsNow)}`, ref: '' }, { label: 'میانه بازدید هر پست', value: `${num(t.medianPrev)} ← ${num(t.medianNow)}`, ref: '' }, { label: 'میانگین بازدید هر پست', value: `${num(t.perPostPrev)} ← ${num(t.perPostNow)}`, ref: '' }, { label: 'پست‌های پربازدید', value: `${fa(t.viralPrev)} ← ${fa(t.viralNow)}`, ref: '' }],
        t.postsNow >= 8 && t.postsPrev >= 8 ? 'medium' : 'low', reasons(['میانه بازدید هر پست برای جدا کردن اثر تعداد انتشار از اثر چند پست پربازدید', 'مقایسه دو دوره پشت سر هم؛ فصل و الگوریتم پلتفرم کنترل نشده', ...(t.postsNow < 8 || t.postsPrev < 8 ? ['کمتر از هشت پست در یکی از دو دوره'] : [])]),
        flat ? 'برنامه فعلی را نگه دارید.' : byCount ? (t.count < 0 ? 'پیش از تغییر قالب یا موضوع، تعداد انتشار را به سطح قبل برگردانید.' : 'تعداد انتشار را نگه دارید و عملکرد هر پست را پایش کنید.') : (t.perPostMedian < 0 ? 'پست‌های دوره اخیر را با پست‌های پربازدید دوره قبل مقایسه کنید: قالب، موضوع، ساعت.' : 'آنچه در دوره اخیر تغییر کرده را ثبت کنید تا قابل تکرار باشد.'),
        'تغییر الگوریتم پلتفرم یا یک پست پربازدید می‌تواند کل تصویر را عوض کند.', ['دسترسی از صفحه اکسپلور یا جست‌وجو به تفکیک', 'تغییرات الگوریتم در این دوره']));
    }
    out.push(card(`${p.platform}: بازدید چقدر به چند پست وابسته است؟`,
      `${fa(p.conc.top)} پست برتر (ده درصد پست‌ها) ${pc(p.conc.topShare, 0)} بازدید کل را ساخته‌اند.`,
      [{ label: 'پست‌ها', value: fa(p.posts), ref: '' }, { label: 'سهم ده درصد برتر', value: pc(p.conc.topShare, 0), ref: '' }],
      'medium', reasons(['سهم بازدید ده درصد پست‌های پربازدید از کل']),
      p.conc.topShare > 0.4 ? 'ویژگی‌های مشترک پست‌های برتر را بنویسید و آن را آزمون کنید؛ برنامه را روی میانگین نسازید.' : 'بازدید پخش است؛ میانگین پست‌ها مبنای خوبی برای برنامه‌ریزی است.',
      'چند پست پربازدید می‌توانند نتیجه یک بار اتفاق باشند.', []));
  });
  // focus: three things for this week
  const items = [];
  a.platforms.forEach((p) => {
    if (p.trend && p.trend.total < -0.1 && p.trend.perPostMedian > -0.15 && p.trend.count < -0.2) items.push({ w: -p.trend.total, t: `${p.platform}: تعداد انتشار را برگردانید (بازدید ${sg(p.trend.total)}، بیشترش از کمتر شدن پست‌ها)` });
    const lf = p.formats.find((g) => g.verdict === 'higher'); if (lf) items.push({ w: lf.rate, t: `${p.platform}: سهم «${lf.value}» را بیشتر کنید (بیشترین نرخ ${p.valueFa})` });
    const lt = p.topics.find((g) => g.verdict === 'higher'); if (lt) items.push({ w: lt.rate, t: `${p.platform}: موضوع «${lt.value}» را تکرار کنید` });
    const wt = p.topics.find((g) => g.verdict === 'lower'); if (wt) items.push({ w: 0.001, t: `${p.platform}: موضوع «${wt.value}» را کم کنید یا هدفش را بازتعریف کنید` });
  });
  if (items.length) out.unshift(card('این هفته روی چه تمرکز کنیم؟', `روی ${fa(Math.min(3, items.length))} مورد تمرکز کنید.`, items.sort((x, y) => y.w - x.w).slice(0, 3).map((x, i) => ({ label: fa(i + 1), value: x.t, ref: '' })), 'medium', ['از پاسخ‌های همین برگه، به ترتیب اندازه اثر'], 'هر مورد را با یک تاریخ بازبینی در برنامه انتشار بگذارید.', 'همه این‌ها هم‌زمانی‌اند، نه علت؛ آزمون قالب، علت را روشن‌تر می‌کند.', []));
  return out;
}

// citable metrics: {m:E-02.content.Instagram.format.Carousel.rate}
function metrics(e, a) {
  if (!a) return [];
  const out = []; const add = (id, label, value, text, formula) => out.push({ id: `${e.label}.content.${id}`, evidence: e.id, basis: 'behavioral', label, value, text, formula });
  a.platforms.forEach((p) => {
    add(`${p.platform}.posts`, `تعداد پست ${p.platform}`, p.posts, fa(p.posts), `${fa(p.from)} تا ${fa(p.to)}`);
    for (const [k, l] of [['formats', 'format'], ['topics', 'topic']]) p[k].forEach((g) => add(`${p.platform}.${l}.${g.value}.rate`, `نرخ ${p.valueFa} «${g.value}» در ${p.platform}`, g.rate * 100, pc(g.rate, 2), `میانگین (${p.valueFa}) ÷ ${p.base === 'reach' ? 'دسترسی' : 'بازدید'} روی ${fa(g.n)} پست`));
    if (p.trend) { add(`${p.platform}.views28`, `تغییر بازدید ۲۸ روز اخیر ${p.platform}`, p.trend.total * 100, sg(p.trend.total), 'بازدید کل ۲۸ روز اخیر ÷ ۲۸ روز قبل − ۱'); add(`${p.platform}.posts28`, `تغییر تعداد پست ۲۸ روز اخیر ${p.platform}`, p.trend.count * 100, sg(p.trend.count), 'تعداد پست ۲۸ روز اخیر ÷ ۲۸ روز قبل − ۱'); }
    add(`${p.platform}.top10`, `سهم بازدید ده درصد پست‌های برتر ${p.platform}`, p.conc.topShare * 100, pc(p.conc.topShare, 0), 'جمع بازدید ده درصد برتر ÷ بازدید کل');
  });
  return out;
}

function summary(r) { return { source: r.source, channel: r.channel || '', posts: r.rows.length, platforms: [...new Set(r.rows.map((x) => x.platform))], from: iso(Math.min(...r.rows.map((x) => x.day))), to: iso(Math.max(...r.rows.map((x) => x.day))), columns: r.columns, noViews: !!r.noViews }; }

module.exports = { read, isContent, analyze, answers, metrics, summary, METRIC_FA, MIN_N };
