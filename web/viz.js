'use strict';
/* DIDRAH visual layer. Hand-drawn SVG and CSS charts over numbers the server
   already computed; nothing here calculates a business figure or decides.
   Loaded before app.js; uses its helpers (fa, num, esc) at call time. */
const VZ = {
  // SVG text runs left-to-right here so anchors stay predictable; each Persian label is isolated as right-to-left
  iso(svg) { const flip = { start: 'end', end: 'start', middle: 'middle' }; return svg.replace(/<text([^>]*)>([^<]*[\u0600-\u06FF][^<]*)<\/text>/g, (m, a, t) => `<text${a.replace(/text-anchor="(\w+)"/, (x, k) => `text-anchor="${flip[k]}"`)} direction="rtl">${t}</text>`); },
  // compact Persian number: 12 500 000 → «۱۲٫۵ میلیون»
  compact(n) {
    const a = Math.abs(n), s = n < 0 ? '−' : '';
    const f = (x, u) => s + fa(String(+x.toFixed(x < 10 ? 1 : 0)).replace('.', '٫')) + (u ? ' ' + u : '');
    if (a >= 1e9) return f(a / 1e9, 'میلیارد'); if (a >= 1e6) return f(a / 1e6, 'میلیون'); if (a >= 1e3) return f(a / 1e3, 'هزار'); return f(a, '');
  },
  // a horizontal stacked bar with a 2px gap between segments; labels sit under it
  stack(segs, opts = {}) {
    const tot = segs.reduce((a, s) => a + s.n, 0) || 1;
    return `<div class="vz-stack" role="img" aria-label="${esc(segs.map((s) => `${s.label} ${fa(s.n)}`).join('، '))}"><div class="vz-stack-bar">${segs.filter((s) => s.n).map((s) => `<i class="${s.cls}" style="flex:${s.n}" title="${esc(s.label)}: ${fa(s.n)}"></i>`).join('')}</div>
      ${opts.legend === false ? '' : `<ul class="vz-key">${segs.map((s) => `<li><i class="${s.cls}"></i>${esc(s.label)} <b>${fa(s.n)}</b>${opts.pct ? ` <span class="muted">${fa(Math.round(s.n / tot * 100))}٪</span>` : ''}</li>`).join('')}</ul>`}</div>`;
  },
  // dots for a small count (risk, data needed), capped with a +n
  dots(n, cls, cap = 6) { return `<span class="vz-dots ${cls}" aria-label="${fa(n)}">${'<i></i>'.repeat(Math.min(n, cap))}${n > cap ? `<b>+${fa(n - cap)}</b>` : ''}</span>`; },
  // simple ranked horizontal bars: [{label, n, title?}]
  bars(items, max) {
    const m = max || Math.max(1, ...items.map((i) => i.n));
    return `<ul class="vz-bars">${items.map((i) => `<li title="${esc(i.title || i.label)}"><span class="bl">${esc(i.label)}</span><span class="bt"><i style="--w:${(i.n / m * 100).toFixed(1)}%"></i></span><b>${fa(i.n)}</b></li>`).join('')}</ul>`;
  },
  // the revenue check as a picture: every row, reported against units × price, on log scales
  checkScatter(c) {
    const P = (c.points || []).filter((p) => p[0] > 0 && p[1] > 0); if (P.length < 3) return '';
    const W = 640, H = 300, L = 64, R = 18, T = 16, Bm = 44;
    const lo = Math.min(...P.map((p) => Math.min(p[0], p[1]))), hi = Math.max(...P.map((p) => Math.max(p[0], p[1])));
    const a = Math.floor(Math.log10(lo)), z = Math.ceil(Math.log10(hi)) || a + 1;
    const sx = (v) => L + (Math.log10(v) - a) / (z - a) * (W - L - R), sy = (v) => H - Bm - (Math.log10(v) - a) / (z - a) * (H - T - Bm);
    const ticks = []; for (let k = a; k <= z; k++) ticks.push(k);
    const grid = ticks.map((k) => `<line class="vz-grid" x1="${L}" x2="${W - R}" y1="${sy(10 ** k)}" y2="${sy(10 ** k)}"/><text class="vz-tick" x="${L - 8}" y="${sy(10 ** k) + 4}" text-anchor="end">${VZ.compact(10 ** k)}</text><text class="vz-tick" x="${sx(10 ** k)}" y="${H - Bm + 18}" text-anchor="middle">${VZ.compact(10 ** k)}</text>`).join('');
    const ok = P.filter((p) => !p[2]), bad = P.filter((p) => p[2]);
    const dot = (p, cls) => `<circle class="${cls}" cx="${sx(p[0]).toFixed(1)}" cy="${sy(p[1]).toFixed(1)}" r="${cls === 'vz-bad' ? 5 : 4}"><title>تعداد × قیمت: ${num(p[0])} • گزارش‌شده: ${num(p[1])}</title></circle>`;
    const bx = bad.length ? bad.reduce((s, p) => s + sx(p[0]), 0) / bad.length : 0, byy = bad.length ? Math.min(...bad.map((p) => sy(p[1]))) : 0;
    return VZ.iso(`<figure class="vz-fig"><svg viewBox="0 0 ${W} ${H}" class="vz-svg" role="img" aria-label="${fa(P.length)} ردیف؛ ${fa(bad.length)} ردیف دور از خط برابری">
      ${grid}<line class="vz-diag" x1="${sx(10 ** a)}" y1="${sy(10 ** a)}" x2="${sx(10 ** z)}" y2="${sy(10 ** z)}"/>
      <text class="vz-note" x="${sx(10 ** (z - 0.15))}" y="${sy(10 ** (z - 0.15)) + 16}" text-anchor="end">خط برابری: گزارش = تعداد × قیمت</text>
      ${ok.map((p) => dot(p, 'vz-ok')).join('')}${bad.map((p) => dot(p, 'vz-bad')).join('')}
      ${bad.length ? `<text class="vz-callout" x="${Math.min(W - R - 4, Math.max(L + 120, bx))}" y="${Math.max(T + 12, byy - 12)}" text-anchor="middle">${fa(bad.length)} ردیف${c.factor ? ` • حدود ${fa(c.factor)}×` : ''}</text>` : ''}
      <text class="vz-axis" x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">تعداد × قیمت (محاسبه کد)</text>
      <text class="vz-axis" transform="translate(14 ${(T + H - Bm) / 2}) rotate(-90)" text-anchor="middle">فروش گزارش‌شده</text></svg>
      <figcaption class="vz-key"><li><i class="vz-ok"></i>با هم می‌خوانند <b>${fa(ok.length)}</b></li><li><i class="vz-bad"></i>نمی‌خوانند <b>${fa(bad.length)}</b></li><li class="muted">مقیاس لگاریتمی؛ روی هر نقطه بروید تا عددش را ببینید</li></figcaption></figure>`);
  },
  // options on two axes: support from findings (right = more) and risk (up = less)
  optionMap(b) {
    const O = b.options; if (!O.length) return '';
    const W = 560, H = 300, L = 40, R = 24, T = 24, Bm = 40;
    const sup = (o) => o.refs.reduce((s, r) => { const f = b.findings.find((x) => x.id === r); return s + (!f ? 0 : f.cat === 'hypothesis' ? 0.5 : 1); }, 0);
    const risk = (o) => o.risks.length + o.cons.length;
    const S = O.map(sup), K = O.map(risk);
    const s0 = 0, s1 = Math.max(4, ...S) + 1, k0 = 0, k1 = Math.max(4, ...K) + 1;
    const sx = (v) => L + (v - s0) / (s1 - s0) * (W - L - R), sy = (v) => T + (v - k0) / (k1 - k0) * (H - T - Bm);
    const d = b.decision;
    const pts = O.map((o, i) => ({ o, i, x: sx(S[i]), y: sy(K[i]) }));
    pts.forEach((p, i) => pts.slice(0, i).forEach((q) => { if (Math.hypot(p.x - q.x, p.y - q.y) < 30) p.y += 30; }));
    const midX = sx((s0 + s1) / 2), midY = sy((k0 + k1) / 2);
    return VZ.iso(`<figure class="vz-fig"><svg viewBox="0 0 ${W} ${H}" class="vz-svg" role="img" aria-label="نقشه گزینه‌ها: پشتوانه و ریسک">
      <rect class="vz-zone" x="${midX}" y="${T}" width="${W - R - midX}" height="${midY - T}" rx="10"/>
      <text class="vz-note" x="${W - R - 10}" y="${T + 18}" text-anchor="end">پشتوانه بیشتر، ریسک کمتر</text>
      <line class="vz-grid" x1="${L}" x2="${W - R}" y1="${midY}" y2="${midY}"/><line class="vz-grid" x1="${midX}" x2="${midX}" y1="${T}" y2="${H - Bm}"/>
      <line class="vz-axisl" x1="${L}" x2="${W - R}" y1="${H - Bm}" y2="${H - Bm}"/><line class="vz-axisl" x1="${L}" x2="${L}" y1="${T}" y2="${H - Bm}"/>
      <text class="vz-axis" x="${W - R}" y="${H - 12}" text-anchor="end">پشتوانه بیشتر</text><text class="vz-axis" x="${L - 6}" y="${H - 12}" text-anchor="start">کم</text>
      <text class="vz-axis" transform="translate(16 ${T}) rotate(-90)" text-anchor="end">ریسک و محدودیت کمتر ↑</text>
      ${pts.map((p) => { const sel = d && d.option === p.o.id, dim = d && !sel; return `<g class="vz-opt${sel ? ' sel' : ''}${dim ? ' dim' : ''}" data-a="optjump" data-o="${p.o.id}" tabindex="0" role="button" aria-label="${esc(p.o.title)}"><title>${esc(p.o.title)} • پشتوانه ${fa(S[p.i])} • ریسک و محدودیت ${fa(K[p.i])}</title><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="16"/><text class="vz-on" x="${p.x.toFixed(1)}" y="${(p.y + 5).toFixed(1)}" text-anchor="middle">${fa(p.i + 1)}</text><text class="vz-ol" x="${(p.x + (p.x > W / 2 ? -24 : 24)).toFixed(1)}" y="${(p.y + 5).toFixed(1)}" text-anchor="${p.x > W / 2 ? 'end' : 'start'}">${esc(p.o.title.length > 26 ? p.o.title.slice(0, 25) + '…' : p.o.title)}</text></g>`; }).join('')}
      </svg><figcaption class="small muted">پشتوانه = یافته‌هایی که گزینه به آن‌ها تکیه دارد (فرضیه نیم امتیاز). ریسک = ریسک‌ها و محدودیت‌های خود گزینه. شمارش است، نه پیش‌بینی.</figcaption></figure>`);
  },
  // what an option rests on: support by kind of evidence, risks, data still needed
  optionProfile(b, o) {
    const bs = { behavioral: 0, perceptual: 0, documentary: 0 }; o.refs.forEach((r) => { const f = b.findings.find((x) => x.id === r); (f && f.basis || []).forEach((k) => { if (k in bs) bs[k]++; }); });
    const cats = { fact: 0, hypothesis: 0, insight: 0 }; o.refs.forEach((r) => { const f = b.findings.find((x) => x.id === r); if (f) cats[f.cat]++; });
    return `<dl class="vz-prof"><dt>پشتوانه</dt><dd>${VZ.stack([{ n: cats.fact, cls: 'k-fact', label: 'واقعیت' }, { n: cats.insight, cls: 'k-insight', label: 'بینش' }, { n: cats.hypothesis, cls: 'k-hyp', label: 'فرضیه' }], { legend: false })}<span class="small">${fa(o.refs.length)} یافته</span></dd>
      <dt>نوع شاهد</dt><dd class="small">${Object.entries(bs).filter(([, n]) => n).map(([k, n]) => `<span class="pill ${BASIS[k][1]}">${BASIS[k][0]} ${fa(n)}</span>`).join(' ') || '—'}${!bs.perceptual ? ' <span class="vz-warn" title="جایگاه‌یابی بدون شاهد ادراکی کامل نیست">بدون شاهد ادراکی</span>' : ''}</dd>
      <dt>ریسک</dt><dd>${VZ.dots(o.risks.length, 'd-risk')}</dd><dt>محدودیت</dt><dd>${VZ.dots(o.cons.length, 'd-con')}</dd><dt>داده لازم</dt><dd>${VZ.dots(o.need.length, 'd-need')}</dd></dl>`;
  },
  // decision value against today, on one shared scale per indicator
  dumbbell(m) {
    if (m.status === 'missing' || typeof m.now !== 'number') return `<div class="vz-db missing small muted">این شاخص در داده فعلی نیست</div>`;
    const lo = Math.min(m.value, m.now), hi = Math.max(m.value, m.now), pad = (hi - lo) * 0.25 || Math.abs(hi) * 0.1 || 1;
    const a = lo - pad, z = hi + pad, x = (v) => ((v - a) / (z - a) * 100).toFixed(1);
    const good = m.status === 'better', bad = m.status === 'worse';
    return `<div class="vz-db ${good ? 'up' : bad ? 'down' : 'flat'}" role="img" aria-label="هنگام تصمیم ${esc(m.text)}، اکنون ${esc(m.nowText || '')}"><span class="vz-db-line" style="--a:${Math.min(x(m.value), x(m.now))}%;--b:${Math.max(x(m.value), x(m.now))}%"></span><i class="then" style="--x:${x(m.value)}%" title="هنگام تصمیم: ${esc(m.text)}"></i><i class="now" style="--x:${x(m.now)}%" title="اکنون: ${esc(m.nowText || '')}"></i></div>
      <div class="vz-db-l small"><span><i class="then"></i>هنگام تصمیم <b>${esc(m.text)}</b></span><span><i class="now"></i>اکنون <b>${esc(m.nowText || '—')}</b></span></div>`;
  },
  // the eight stages as a small system diagram: right to left, the current box lit, side checks as forks,
  // and the revision loop running back to the brief. Every state comes from the bundle; nothing is estimated.
  flowMap(b, st) {
    const W = 1120, H = 196, y = 92, w = 124, h = 46, n = 7, x0 = W - 78, gap = (x0 - 78) / (n - 1);
    const cx = (i) => x0 - i * gap;
    const WHO = ['human', 'code', 'code', 'model', 'model', 'human', 'model', 'code'];
    const open = (b.dataIssues || []).filter((x) => !x.resolution), bad = (b.dataIssues || []).reduce((a, x) => a + x.check.bad, 0);
    const flagged = b.evidence.filter((e) => e.status === 'flagged').length;
    const state = (i) => open.length && i === 2 ? 'stop' : open.length && i > 2 ? 'todo' : i === st.cur ? 'cur' : i < st.cur || (i === 7 && b.changes.length) ? 'done' : 'todo';
    const node = (i, x, yy, ww, hh) => { const s = state(i); return `<g class="fm-n fm-${s} fm-w-${WHO[i]}" data-a="tab" data-t="${STAGE_TAB[i]}" role="button" tabindex="0" aria-label="${fa(i + 1)}. ${esc(STAGES[i])}${s === 'cur' ? ' (مرحله فعلی)' : ''}">
      <rect x="${x - ww / 2}" y="${yy - hh / 2}" width="${ww}" height="${hh}" rx="3"/><rect class="fm-who" x="${x + ww / 2 - 9}" y="${yy - hh / 2 + 5}" width="5" height="5"/>
      <text class="fm-en" x="${x}" y="${yy - 5}" text-anchor="middle">${String(i + 1).padStart(2, '0')} / ${STAGE_EN[i]}</text><text class="fm-fa" x="${x}" y="${yy + 13}" text-anchor="middle">${esc(STAGES[i])}</text></g>`; };
    const edge = (i) => { const a = cx(i) - w / 2, z = cx(i + 1) + w / 2; const s = state(i) === 'stop' ? 'stop' : open.length && i >= 2 ? 'todo' : i + 1 === st.cur ? 'live' : i + 1 < st.cur ? 'done' : 'todo';
      return `<line class="fm-e fm-e-${s}" x1="${a}" y1="${y}" x2="${z}" y2="${y}"/>${s === 'live' ? `<circle class="fm-pulse" r="3.5" cx="${z + 4}" cy="${y}"/>` : ''}`; };
    // side checks: forks above the spine, joined with elbows like a wiring diagram
    const fork = (i, label, cls, dx) => { const x = cx(i) + (dx || 0), yy = 22; return `<path class="fm-e fm-e-${cls === 'bad' ? 'stop' : 'done'}" d="M${cx(i)} ${y - h / 2} V${yy + 24} H${x} V${yy + 14}"/>
      <g class="fm-side fm-${cls}"><rect x="${x - 74}" y="${yy - 14}" width="148" height="28" rx="3"/><text x="${x}" y="${yy + 5}" text-anchor="middle">${label}</text></g>`; };
    const sides = [
      b.evidence.length ? fork(1, bad ? (open.length ? `${fa(bad)} ردیف ناسازگار • منتظر شما` : `${fa(bad)} ردیف • تصمیم ثبت شد`) : 'بررسی عددی • بی‌مشکل', open.length ? 'bad' : 'ok', 0) : '',
      b.evidence.length ? fork(2, `کامل‌بودن داده ${fa(b.sufficiency.completeness)}٪`, b.sufficiency.completeness >= 100 ? 'ok' : 'part', -4) : '',
      flagged ? fork(3, `${fa(flagged)} دستور پنهان پرچم خورد`, 'part', 0) : '',
      b.decision ? fork(5, 'فقط با نام یک انسان', 'ok', 0) : '',
    ].join('');
    // revision: under the last box, with a dashed return to the brief
    const rx = cx(6), ry = 160, nr = b.outputs.filter((o) => o.status === 'needs_review').length;
    const loop = `<path class="fm-e fm-e-${b.changes.length ? 'done' : 'todo'} fm-loop" d="M${rx} ${y + h / 2} V${ry - 15}"/><path class="fm-e fm-loop fm-e-todo" d="M${rx + w / 2} ${ry} H${cx(0)} V${y + h / 2}"/>
      <text class="fm-note" x="${(rx + w / 2 + cx(0)) / 2}" y="${ry - 6}" text-anchor="middle">${nr ? `تغییر بریف • ${fa(nr)} خروجی برای بازبینی علامت خورد` : 'هر تغییر ورودی، خروجی‌های وابسته را برای بازبینی علامت می‌زند'}</text>${node(7, rx, ry, w, 30).replace(/<text class="fm-en"[^>]*>[^<]*<\/text>/, '').replace(/y="(\d+(?:\.\d+)?)" text-anchor="middle">بازبینی/, `y="${ry + 4}" text-anchor="middle">بازبینی`)}`;
    return VZ.iso(`<figure class="fm" aria-label="مسیر هشت‌مرحله‌ای پرونده"><svg viewBox="0 0 ${W} ${H}" class="fm-svg" role="group">
      <defs><pattern id="fmgrid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" class="fm-grid"/></pattern></defs>
      <rect x="0" y="0" width="${W}" height="${H}" fill="url(#fmgrid)" class="fm-bg"/>
      ${sides}${Array.from({ length: n - 1 }, (_, i) => edge(i)).join('')}${loop}${Array.from({ length: n }, (_, i) => node(i, cx(i), y, w, h)).join('')}
      <text class="fm-cap" x="12" y="${H - 8}">R-01 / CASE PIPELINE</text></svg>
      <figcaption class="fm-key"><span><i class="fm-k-code"></i>کد</span><span><i class="fm-k-model"></i>مدل</span><span><i class="fm-k-human"></i>انسان</span><span class="muted">روی هر مرحله بزنید</span></figcaption></figure>`);
  },
  // days left to a review date (Gregorian ISO or Solar Hijri typed by a person); null if unreadable
  daysTo(s) {
    const t = String(s || '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); const m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/); if (!m) return null;
    let y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1700) { const g = VZ.jalaliToG(y, mo, d); y = g[0]; mo = g[1]; d = g[2]; }
    return Math.round((Date.UTC(y, mo - 1, d) - Date.now()) / 864e5);
  },
  jalaliToG(jy, jm, jd) { // standard arithmetic conversion
    jy += 1595; let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
    let gy = 400 * Math.floor(days / 146097); days %= 146097;
    if (days > 36524) { gy += 100 * Math.floor(--days / 36524); days %= 36524; if (days >= 365) days++; }
    gy += 4 * Math.floor(days / 1461); days %= 1461; if (days > 365) { gy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
    let gd = days + 1; const ml = [0, 31, (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; let gm = 1;
    for (; gm <= 12 && gd > ml[gm]; gm++) gd -= ml[gm];
    return [gy, gm, gd];
  },
};
