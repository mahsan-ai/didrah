'use strict';
/* DIDRAH web client. All state lives on the server; this file only renders
   what the API returns and sends user actions back. Nothing here decides
   approval, sufficiency or numbers. */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fa = (x) => String(x ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const num = (n) => fa(Math.round(n).toLocaleString('en-US')).replace(/,/g, '٬');
const faTime = (iso) => { try { return new Date(iso).toLocaleString('fa-IR-u-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return iso; } };

const APPROVAL = { draft: ['پیش‌نویس', 's-mute'], in_review: ['در بازبینی', 's-info'], approved: ['تأییدشده', 's-ok'], rejected: ['ردشده', 's-bad'], needs_review: ['نیازمند بازبینی', 's-warn'], superseded: ['جایگزین‌شده', 's-mute'] };
const SUFF = { sufficient: ['کامل', 's-ok'], partial: ['نسبی', 's-warn'], insufficient: ['داده پایه', 's-warn'], conflicting: ['کامل با تعارض باز', 's-warn'] };
const CAT = { fact: 'واقعیت', hypothesis: 'فرضیه', insight: 'بینش' };
const KIND = { marketing: 'هزینه و بودجه بازاریابی', content: 'عملکرد محتوا', panel: 'جدول فروش دوره‌ای', change_request: 'درخواست تغییر', responses: 'پاسخ نظرسنجی', invoices: 'فاکتور فروش', campaigns: 'کمپین و پروموشن', brief: 'بریف', catalog: 'کاتالوگ', messaging: 'پیام برند', feedback: 'بازخورد مشتری', competitors: 'رقبا', plan: 'برنامه/گزارش', note: 'یادداشت', table: 'جدول عملکرد', other: 'سایر', unclassified: 'طبقه‌بندی‌نشده' };
const MODE = { anthropic: 'مدل زنده (Claude)', openai: 'مدل زنده (سازگار با OpenAI)', scripted: 'خروجی ضبط‌شده مدل', none: 'بدون مدل' };
const STAGE_EN = ['FRAME', 'EVIDENCE', 'SUFFICIENCY', 'ANALYSIS', 'OPTIONS', 'DECISION', 'OUTPUTS', 'REVISION'];
const STAGES = ['تعریف مسئله', 'دریافت شواهد', 'بررسی کفایت', 'تحلیل وضعیت', 'ساخت گزینه‌ها', 'ارزیابی و تصمیم', 'خروجی راهبردی', 'بازبینی و اصلاح'];
const STAGE_TAB = ['brief', 'evidence', 'evidence', 'analysis', 'options', 'options', 'report', 'history'];
const FIELD_FA = { objective: 'هدف', audience: 'مخاطب هدف', market: 'بازار', constraints: 'محدودیت‌ها', success: 'تعریف موفقیت', scope: 'دامنه' };
const BASIS = { behavioral: ['رفتاری', 's-acc', 'از داده فروش و فاکتور'], perceptual: ['ادراکی', 's-info', 'از گفته مشتری'], documentary: ['اسنادی', 's-mute', 'از اسناد شرکت و رقبا'] };
const basisChips = (bs) => (bs || []).map((b) => BASIS[b] ? `<span class="pill ${BASIS[b][1]}" title="${BASIS[b][2]}">${BASIS[b][0]}</span>` : '').join(' ');
const pill = (map, k) => map[k] ? `<span class="pill ${map[k][1]}">${map[k][0]}</span>` : '';

const ui = { view: 'projects', pid: null, tab: 'overview', reviewer: '' };
let SYS = null, PROJECTS = [], B = null, EVAL = null, ME = null;
const isMgr = () => !!ME && ME.role === 'manager';
try { Object.assign(ui, JSON.parse(localStorage.getItem('didrah-ui') || '{}')); } catch (e) { /* storage unavailable */ }
const saveUi = () => { try { localStorage.setItem('didrah-ui', JSON.stringify(ui)); } catch (e) { /* ignore */ } };

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: 'پاسخ نامعتبر از سرور' }));
  if (r.status === 401 && !/\/api\/(login|me)$/.test(url)) { ME = null; showLogin(); }
  if (!r.ok) throw new Error(j.error || ('خطا ' + r.status));
  return j;
}
function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { e.hidden = true; }, 3200); }
function modal(html, wide) { const m = $('#modal'); m.innerHTML = `<div class="scrim" data-a="close"><div class="modal${wide ? ' modal--wide' : ''}" role="dialog" aria-modal="true">${html}<div class="row"><button class="btn" data-a="close">بستن</button></div></div></div>`; m.hidden = false; fillNames(m); }
const closeModal = () => { $('#modal').hidden = true; };

async function load() {
  SYS = await api('GET', '/api/system');
  PROJECTS = await api('GET', '/api/projects');
  if (ui.view === 'project' && ui.pid) { try { B = await api('GET', `/api/projects/${ui.pid}`); } catch (e) { ui.view = 'projects'; } }
  if (ui.view === 'tests') EVAL = await api('GET', '/api/system/evaluation').catch(() => null);
  render();
}
async function act(promise, okMsg) {
  document.body.classList.add('busy');
  try { const r = await promise; if (r && r.bundle) B = r.bundle; else if (r && r.project) B = r; PROJECTS = await api('GET', '/api/projects'); render(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg); return r; }
  catch (e) { toast(e.message); throw e; }
  finally { document.body.classList.remove('busy'); }
}

/* ---------- shell ---------- */
function rail() {
  const v = ui.view;
  const b = (id, label, cnt) => `<button class="navbtn" data-a="nav" data-v="${id}" aria-current="${v === id}">${label}${cnt !== undefined ? `<span class="cnt">${cnt}</span>` : ''}</button>`;
  let h = ME ? `<div class="who-card"><div><b>${esc(ME.name)}</b><span class="small muted">${esc(ME.roleFa)}${ME.orgs !== '*' ? ' • ' + esc(ME.orgs.join('، ')) : ''}</span></div>${ME.noAuth ? '' : '<button class="btn sm" data-a="logout">خروج</button>'}</div>${ME.own ? `<div class="role-sw" role="group" aria-label="نقش"><span class="small muted">نقش شما</span><div class="seg sm"><button data-a="role" data-r="strategist" aria-pressed="${ME.role === 'strategist'}">استراتژیست</button><button data-a="role" data-r="manager" aria-pressed="${ME.role === 'manager'}">مدیر برند</button></div></div>` : ''}` : '';
  h += `<div class="lbl">میز کار</div>${b('projects', 'پروژه‌ها', fa(PROJECTS.length))}`;
  PROJECTS.forEach((p) => { h += `<button class="navbtn" data-a="open" data-p="${p.id}" aria-current="${v === 'project' && ui.pid === p.id}" style="padding-inline-start:22px"><span>${esc(p.org)}</span><span class="cnt">${esc(p.kind)}</span></button>`; });
  if (!isMgr()) h += `<div class="lbl">سیستم</div>${b('tracks', 'پنج مسیر راهبردی', '۵')}${b('tests', 'آزمون‌های پذیرش', '۸')}${b('design', 'طراحی و مرزها')}`;
  h += `<div class="lbl">نمایش</div><button class="navbtn" data-a="present" aria-pressed="${!!ui.present}">حالت ارائه<span class="cnt">${ui.present ? 'روشن' : 'خاموش'}</span></button><button class="navbtn" data-a="intro">معرفی R-01<span class="cnt">intro</span></button><button class="navbtn" data-a="theme">پوسته<span class="cnt">${ui.theme === 'light' ? 'روشن' : 'تیره'}</span></button>`;
  document.documentElement.dataset.theme = ui.theme === 'light' ? 'light' : 'dark';
  $('#rail').innerHTML = h;
  document.documentElement.classList.toggle('present', !!ui.present);
  const m = $('#mode'); m.className = 'mode ' + SYS.llm.mode; m.textContent = MODE[SYS.llm.mode] + (SYS.llm.mode === 'anthropic' ? ' • ' + SYS.llm.model : '');
  m.title = SYS.llm.mode === 'scripted' ? 'تحلیل و گزینه‌ها از خروجی ضبط‌شده مدل خوانده می‌شوند؛ قواعد و راستی‌آزمایی واقعی اجرا می‌شوند. برای مدل زنده کلید یک مدل را در فایل .env بگذارید.' : '';
}
function render() {
  rail(); saveUi();
  const m = $('#main');
  if (ui.view === 'projects') m.innerHTML = viewProjects();
  else if (ui.view === 'tracks') m.innerHTML = viewTracks();
  else if (ui.view === 'tests') m.innerHTML = viewTests();
  else if (ui.view === 'design') m.innerHTML = viewDesign();
  else if (B) m.innerHTML = viewProject();
  const key = [ui.view, B && B.project.id, ui.tab].join('|');
  if (key !== render.key) { render.key = key; m.classList.remove('swap'); void m.offsetWidth; m.classList.add('swap'); }
  afterRender(m);
}
// Entrance, count-up and the agent's typed line run once per element, not on every re-render.
const SEEN = new Set(); let SAID = '';
afterRender.io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; afterRender.io.unobserve(e.target); e.target.style.setProperty('--i', 0); e.target.classList.replace('pend', 'enter'); }), { rootMargin: '0px 0px -12% 0px' }) : null;
// light that follows the pointer across cards
document.addEventListener('pointermove', (e) => { const c = e.target.closest && e.target.closest('.panel,.kpi,.pl-b,.node,.agent'); if (!c) return; const r = c.getBoundingClientRect(); c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px'); }, { passive: true });
function afterRender(root) {
  fillNames(root);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.querySelectorAll('[data-k]').forEach((el, i) => {
    const k = el.dataset.k; if (SEEN.has(k)) return; SEEN.add(k);
    if (calm) return; if (el.hasAttribute('data-hot')) { el.classList.add('hot'); return; }
    if (el.classList.contains('pl') && 'IntersectionObserver' in window) { el.classList.add('pend'); afterRender.io.observe(el); return; }
    if (!el.style.getPropertyValue('--i')) el.style.setProperty('--i', i); el.classList.add('enter');
    el.querySelectorAll('[data-count]').forEach((c) => { const n = Number(c.dataset.count); if (!n) return; const t0 = performance.now(); const tick = (t) => { const f = Math.min(1, (t - t0) / 900); c.textContent = fa(Math.round(n * (1 - Math.pow(1 - f, 3)))); if (f < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  });
  const ag = root.querySelector('.agent'); if (ag) { const t = ag.dataset.say, out = ag.querySelector('.say-t');
    if (t === SAID || calm) out.textContent = t; else { SAID = t; clearInterval(afterRender.h); let n = 0; afterRender.h = setInterval(() => { n += 2; out.textContent = t.slice(0, n); if (n >= t.length) clearInterval(afterRender.h); }, 28); } }
}


/* ---------- sign-in and roles ---------- */
// The server decides who sees what; this only shows the sign-in page and
// fills name fields with the signed-in person (the server stamps it anyway).
// Hosted copy only: the gateway in front of the live model reports what the test has spent (USD).
// Elsewhere /__budget does not exist and nothing is shown.
async function budgetCheck() {
  try {
    const r = await fetch('/__budget', { cache: 'no-store' }); if (!r.ok || r.status === 204) return;
    const j = await r.json(); if (typeof j.spent !== 'number') return;
    let el = document.getElementById('budget-bar');
    if (!el) { el = document.createElement('div'); el.id = 'budget-bar'; el.setAttribute('role', 'status'); document.body.prepend(el); }
    const usd = (x) => `<b dir="ltr">$${x.toFixed(2)}</b>`;
    el.className = 'budget-bar ' + (j.stopped ? 'stop' : j.warn ? 'warn' : 'ok');
    el.innerHTML = j.stopped ? `سقف هزینه آزمایش (${usd(j.limit)}) پر شد؛ مدل زنده خاموش است و خروجی ضبط‌شده نمایش داده می‌شود.`
      : j.warn ? `هشدار: هزینه مدل زنده به ${usd(j.spent)} از سقف ${usd(j.limit)} رسید؛ در سقف، خودکار قطع می‌شود.`
      : `مدل زنده روشن است • هزینه آزمایش تا اینجا ${usd(j.spent)} از سقف ${usd(j.limit)}`;
  } catch (e) { /* no gateway here */ }
}
async function boot() {
  budgetCheck(); setInterval(budgetCheck, 30000);
  try { ME = await api('GET', '/api/me'); }
  catch (e) { if (!ME) return showLogin(); }
  document.documentElement.dataset.role = ME.role;
  await load().catch((e) => { $('#main').innerHTML = `<div class="empty">اتصال به سرور برقرار نشد: ${esc(e.message)}</div>`; });
  // a brand manager with one brand lands straight on its desk
  const real = PROJECTS.filter((p) => !/^نمونه/.test(p.kind || ''));
  if (isMgr() && ui.view === 'projects' && real.length === 1) { ui.view = 'project'; ui.pid = real[0].id; ui.tab = 'desk'; B = await api('GET', `/api/projects/${ui.pid}`); render(); }
}
let SU = null;
async function showLogin(mode) {
  document.documentElement.dataset.role = 'out'; B = null;
  const [acc, su] = await Promise.all([fetch('/api/accounts').then((r) => r.json()).catch(() => []), fetch('/api/signup').then((r) => (r.ok ? r.json() : {})).catch(() => ({}))]);
  SU = su; const reg = !!su.open && mode === 'register';
  $('#rail').innerHTML = '';
  const seg = su.open ? `<div class="seg" role="tablist"><button type="button" role="tab" aria-selected="${!reg}" data-a="lgmode" data-m="login">ورود</button><button type="button" role="tab" aria-selected="${reg}" data-a="lgmode" data-m="register">ساخت حساب</button></div>` : '';
  const login = `<form class="panel stack" id="loginform" autocomplete="on">${seg}
    <div><span class="small muted">میز تصمیم راهبردی</span><h1>ورود به دیدراه</h1><p class="small muted">هر نقش فقط همان چیزی را می‌بیند و انجام می‌دهد که کارش است. این قاعده روی سرور اعمال می‌شود، نه فقط در صفحه.</p></div>
    <label class="f">نام کاربری<input id="lg-u" name="username" autocomplete="username" dir="ltr" required></label>
    <label class="f">رمز<input id="lg-p" name="password" type="password" autocomplete="current-password" dir="ltr" required></label>
    <button class="btn primary" type="submit">ورود</button>
    ${su.open ? '<p class="small muted" style="margin:0">حساب ندارید؟ <button type="button" class="linkbtn" data-a="lgmode" data-m="register">در یک دقیقه بسازید</button>، بدون ایمیل.</p>' : ''}
    ${acc.length ? `<details class="acc-list" open><summary class="small">حساب‌های نمایشی</summary><div class="stack d-body"><span class="small muted">رمز هر حساب همان نام کاربری آن است؛ روی حساب بزنید تا پر شود</span>${acc.map((a) => `<button type="button" class="acct" data-a="acct" data-u="${esc(a.username)}" data-p="${esc(a.password || '')}"><b>${esc(a.name)}</b><span>${esc(a.roleFa)} • ${esc(a.orgs)}</span><code dir="ltr">${esc(a.username)}</code></button>`).join('')}</div></details>` : ''}
  </form>`;
  const register = `<form class="panel stack" id="regform" autocomplete="on">${seg}
    <div><span class="small muted">فضای کاری خصوصی</span><h1>ساخت حساب</h1></div>
    <ul class="su-perks"><li><b>رونوشت دو پرونده رسمی</b><span>آوای دشت و پاکان، با همه اسناد و همان مشکل‌های داده. فقط شما می‌بینیدشان.</span></li>
     <li><b>هر دو نقش</b><span>استراتژیست آماده می‌کند، مدیر برند تصمیم می‌گیرد. از منوی کناری جابه‌جا شوید؛ مرز هر نقش روی سرور می‌ماند.</span></li>
     <li><b>برند خودتان</b><span>پروژه تازه بسازید و فایل‌هایتان را بدهید.${su.runs ? ` تا ${fa(su.runs)} اجرای مدل زنده.` : ''}</span></li></ul>
    <label class="f">نام شما<input id="rg-n" autocomplete="name" required maxlength="60" placeholder="مثلاً سارا"></label>
    <label class="f">نام کاربری<input id="rg-u" autocomplete="username" dir="ltr" required pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]{2,23}" placeholder="sara.k"><span class="small muted">حروف انگلیسی، عدد، نقطه یا خط تیره</span></label>
    <label class="f">رمز<input id="rg-p" type="password" autocomplete="new-password" dir="ltr" required minlength="8"><span class="small muted">دست‌کم ۸ نویسه</span></label>
    ${su.hosted ? `<div class="note small su-warn"><b>نسخه آزمایشی است.</b> سرور پس از ${fa(su.idleMinutes || 45)} دقیقه بی‌فعالیت می‌خوابد و همه حساب‌ها و داده‌ها پاک می‌شوند. اطلاعات واقعی یا محرمانه وارد نکنید.</div>` : ''}
    <button class="btn primary" type="submit">ساخت حساب و ورود</button></form>`;
  $('#main').innerHTML = `<div class="login">${reg ? register : login}</div>`;
  const first = $(reg ? '#rg-n' : '#lg-u'); if (first) first.focus({ preventScroll: true });
}
function fillNames(root) {
  if (!ME || ME.noAuth) return;
  root.querySelectorAll('#rev-name,#dc-who,#cm-who,#bf-who,[id^="dd-who-"],[id^="cr-who-"],[id^="xr-who-"]').forEach((i) => { i.value = ME.name; i.readOnly = true; i.title = 'نام از حساب واردشده خوانده می‌شود'; });
}

/* ---------- dashboard header: the data as a puzzle, where the work stands, what is approved ---------- */
function ring(p, label, sub) {
  const r = 34, C = 2 * Math.PI * r;
  return `<div class="ring"><svg viewBox="0 0 84 84" width="84" height="84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" class="ring-bg"/><circle cx="42" cy="42" r="${r}" class="ring-fg" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - p)).toFixed(1)}" transform="rotate(-90 42 42)"/></svg><b>${label}</b><span>${sub}</span></div>`;
}
function journey(b) {
  const steps = [['داده', b.evidence.length > 0], ['تحلیل', b.findings.length > 0], ['گزینه‌ها', b.options.length > 0], ['تصمیم انسانی', !!b.decision], ['تأیید خروجی‌ها', b.outputs.length > 0 && b.outputs.every((o) => o.status === 'approved')]];
  const cur = steps.findIndex((x) => !x[1]);
  return `<ol class="journey" aria-label="مسیر کار">${steps.map(([l, done], i) => `<li class="${done ? 'done' : i === cur ? 'cur' : ''}"><i></i><span>${l}</span></li>`).join('')}</ol>`;
}
function dashHero(b, head) {
  const suf = b.sufficiency, miss = suf.improve.slice(0, 3);
  const appr = b.outputs.filter((x) => x.status === 'approved').length, tot = b.outputs.length;
  const say = suf.completeness >= 100 ? 'همه تکه‌های داده سر جایشان است.' : `${fa(suf.improve.length)} تکه هنوز غایب یا ناقص است؛ آمدن هرکدام نتیجه را دقیق‌تر می‌کند:`;
  return `<div class="panel dash-hero">
    <div class="dh-pz">${puzzleSVG(suf)}<div class="pz-meter"><b>${fa(suf.completeness)}٪</b><span>کامل‌بودن داده</span><i style="--p:${suf.completeness}%"></i></div></div>
    <div class="dh-mid">${head}<p class="small muted">${say}</p>${miss.length ? `<ul class="dh-miss">${miss.map((m) => `<li class="dh-${m.st}"><b>${esc(m.label)}</b><span>${esc(m.gain)}</span></li>`).join('')}</ul>` : ''}</div>
    <div class="dh-side">${journey(b)}${ring(tot ? appr / tot : 0, tot ? `${fa(appr)} از ${fa(tot)}` : '—', 'خروجی تأییدشده')}</div>
  </div>`;
}
/* visual blocks: every figure is a computed metric, never model text */
const CH_FA = { traditional: 'سنتی', modern_trade: 'زنجیره‌ای', online: 'آنلاین', retail: 'خرده‌فروشی', wholesale: 'عمده' };
function voiceViz(b) {
  const counts = b.metrics.filter((m) => /\.count$/.test(m.id) && m.label === 'تعداد بازخورد').sort((a, z) => z.value - a.value);
  if (!counts.length) return '';
  const src = counts[0].id.replace(/\.count$/, ''), tot = counts[0].value;
  const tags = b.metrics.filter((m) => m.id.startsWith(src + '.tag.')).sort((a, z) => z.value - a.value).slice(0, 5);
  if (!tags.length) return '';
  return `<div class="panel viz"><div class="viz-h"><span class="viz-eye">صدای مشتری</span><span class="small muted">${fa(tot)} بازخورد • ${esc(src)}</span></div>
   <ul class="bars">${tags.map((m) => `<li><span class="bl">${esc(m.id.slice(src.length + 5))}</span><span class="bt"><i style="--w:${Math.round(m.value / tot * 100)}%"></i></span><b>${fa(m.value)}</b></li>`).join('')}</ul></div>`;
}
function growthViz(b) {
  const pick = (f) => b.metrics.filter((m) => new RegExp(`\\.${f}\\.(h1\\.\\d+|l12)$`).test(m.id)).sort((a, z) => (/h1/.test(z.id) - /h1/.test(a.id)))[0];
  const rev = pick('rev'), units = pick('units'), main = rev || units;
  if (!main) return '';
  const ch = b.metrics.filter((m) => m.id.startsWith(main.id + '.channel.')).map((m) => ({ n: m.id.split('.channel.')[1], v: m.value }));
  const mx = Math.max(10, ...ch.map((c) => Math.abs(c.v))), both = ch.some((c) => c.v < 0), sc = both ? 50 : 100;
  const big = (m, l) => m ? `<div class="gv"><b class="${m.value < 0 ? 'neg' : ''}">${esc(m.text)}</b><span>${l}</span></div>` : '';
  return `<div class="panel viz"><div class="viz-h"><span class="viz-eye">فروش</span><span class="small muted">${esc(main.label.replace(/^رشد [^،]+، /, ''))}</span></div>
   <div class="gv-row">${big(rev, 'ارزش فروش')}${big(units, 'تعداد فروش')}</div>
   ${ch.length ? `<ul class="dbars ${both ? 'both' : ''}">${ch.map((c) => `<li><span class="bl">${esc(CH_FA[c.n] || c.n)}</span><span class="dt"><i class="${c.v < 0 ? 'neg' : ''}" style="--w:${(Math.abs(c.v) / mx * sc).toFixed(1)}%"></i></span><b class="${c.v < 0 ? 'neg' : ''}">${c.v < 0 ? '−' : '+'}${fa(Math.abs(c.v).toFixed(0))}٪</b></li>`).join('')}</ul><p class="small muted" style="margin:0">رشد ${main === rev ? 'ارزش' : 'تعداد'} به تفکیک کانال</p>` : ''}</div>`;
}
function optionsViz(b) {
  if (!b.options.length) return '';
  const d = b.decision;
  return `<div class="panel viz"><div class="viz-h"><span class="viz-eye">${d ? 'تصمیم' : 'مسیرهای روی میز'}</span><button class="btn sm" data-a="tab" data-t="options">مقایسه ←</button></div>
   <ol class="otiles">${b.options.map((o, i) => `<li class="${d && d.option === o.id ? 'sel' : d ? 'dim' : ''}"><span class="on">${fa(i + 1)}</span><b>${esc(o.title)}</b><span class="od"><span title="یافته پشتیبان">${'<i class="ds"></i>'.repeat(Math.min(o.refs.length, 6))}</span><span title="ریسک">${'<i class="dr"></i>'.repeat(Math.min(o.risks.length, 6))}</span></span>${d && d.option === o.id ? '<span class="pill s-ok">انتخاب‌شده</span>' : ''}</li>`).join('')}</ol>
   <p class="small muted" style="margin:0"><i class="ds"></i> یافته پشتیبان • <i class="dr"></i> ریسک</p></div>`;
}
function vizRow(b) { const v = [voiceViz(b), growthViz(b), optionsViz(b)].filter(Boolean); return v.length ? `<div class="viz-row n${v.length}">${v.join('')}</div>` : ''; }
const headline = (t) => { const m = String(t).match(/^(.{25,140}?)[.:؛](\s|$)/); return m ? m[1] : String(t).slice(0, 140) + (String(t).length > 140 ? '…' : ''); };
function findingTiles(b, top) {
  return `<div class="dh-h"><h2>سه یافته اصلی</h2><button class="btn sm" data-a="tab" data-t="analysis">همه یافته‌ها</button></div><div class="ftiles">${top.map((f) => `<div class="ftile ft-${f.cat}" data-a="tab" data-t="analysis" role="link" tabindex="0"><span class="cat cat-${f.cat}">${CAT[f.cat]}</span><p>${esc(headline(f.text))}</p><span class="row small">${refChips(f.refs.slice(0, 3))}</span></div>`).join('')}</div>`;
}
// The brand manager's desk: what waits for them, in one screen.
function tDesk(b) {
  const d = b.decision, o = d && b.options.find((x) => x.id === d.option);
  const wait = b.outputs.filter((x) => x.status === 'in_review'), nr = b.outputs.filter((x) => x.status === 'needs_review');
  const suf = b.sufficiency; const top = b.findings.filter((f) => f.cat !== 'hypothesis').slice(0, 3);
  let ask;
  if (!b.options.length) ask = `<div class="note">استراتژیست هنوز تحلیل و گزینه‌ها را آماده نکرده است. وقتی آماده شد، همین‌جا می‌بینید.</div>`;
  else if (!d) ask = `<div class="note ok"><b>${fa(b.options.length)} گزینه آماده تصمیم شماست.</b> هر گزینه به یافته‌ها و سندها وصل است. <button class="btn sm primary" data-a="tab" data-t="options">مقایسه و ثبت تصمیم</button></div>`;
  else if (wait.length) ask = `<div class="note ok"><b>${fa(wait.length)} خروجی منتظر تأیید شماست.</b> <button class="btn sm primary" data-a="tab" data-t="report">بازبینی و تأیید</button></div>`;
  else if (nr.length) ask = `<div class="note bad"><b>${fa(nr.length)} خروجی پس از تغییر بریف باید دوباره بازبینی شود.</b> استراتژیست نسخه تازه را برای شما می‌فرستد.</div>`;
  else ask = `<div class="note ok">تصمیم «${esc(o ? o.title : d.title)}» ثبت شده و کاری منتظر شما نیست. <button class="btn sm" data-a="tab" data-t="report">گزارش</button></div>`;
  return `${dashHero(b, ask)}
   ${d ? decisionHero(b, true) : ''}
   ${vizRow(b)}
   ${top.length ? findingTiles(b, top) : ''}
   ${d ? monitorPanel(b) : ''}`;
}

/* ---------- top-level views ---------- */
function viewProjects() {
  const cards = PROJECTS.map((p) => {
    const live = p.track && p.track.live;
    const body = live ? `<div class="row">${pill(SUFF, p.sufficiency)}${p.outputs.length ? pill(APPROVAL, p.outputs.every((s) => s === 'approved') ? 'approved' : p.outputs.includes('needs_review') ? 'needs_review' : p.outputs.includes('in_review') ? 'in_review' : 'draft') : '<span class="pill s-mute">بدون خروجی</span>'}</div>
      <div class="small muted">مرحله ${fa(p.stage.cur + 1)} از ۸: ${STAGES[p.stage.cur]}${p.stage.stop ? ' • متوقف تا تکمیل داده' : ''}</div>
      <div class="bar"><i style="width:${((p.stage.cur + (p.stage.stop ? 0 : 1)) / 8 * 100).toFixed(0)}%"></i></div>`
      : `<div class="row"><span class="pill s-mute">نمونه نمایشی • قالب و مثال</span></div><div class="small muted">این مسیر در نسخه ۱ سرتاسری پیاده نشده است.</div>`;
    return `<button class="panel pcard" data-a="open" data-p="${p.id}"><div class="row" style="justify-content:space-between;width:100%"><h3>${esc(p.org)}</h3><span class="row" style="gap:6px">${/^نمونه اجراشده/.test(p.kind || '') ? '<span class="pill s-ok">اجراشده تا خروجی</span>' : ''}<span class="pill ${live ? 's-acc' : 's-mute'}">${esc(p.track ? p.track.name : '')}</span></span></div><p>${esc(p.problem)}</p>${body}<span class="small muted">${esc(p.kind)} • ${fa(p.evidence)} سند • بریف نسخه ${fa(p.briefVersion)}</span></button>`;
  });
  // first-time visitors: what this is, and three guided starting points
  const byOrg = (o) => PROJECTS.find((p) => p.org === o && !/^نمونه/.test(p.kind || ''));
  const done = PROJECTS.find((p) => p.org === 'آوای دشت' && /^نمونه/.test(p.kind || ''));
  const TOURS = [
    ['آوای دشت', 'pipeline', 'از فایل تا تصمیم', 'پرونده رسمی دوره. چهارده سند و یک جدول فروش که ۱۵ ردیفش هزار برابر اشتباه است. ببینید سیستم چطور آن را پیدا می‌کند، چه تحلیلی می‌سازد و تصمیم چطور ثبت می‌شود.', 'شروع: مسیر اجرا ← گام ۳'],
    ['پاکان', 'pipeline', 'وقتی داده کافی نیست', 'پرونده رسمی مسئله‌دار. سیستم به‌جای حدس زدن، تحلیل را متوقف می‌کند و هشت پرسش مشخص می‌پرسد.', 'شروع: مسیر اجرا'],
    ['قهوه نوا', 'content', 'محتوا و بودجه تبلیغات', 'نمونه آژانس محتوا: اینستاگرام و تلگرام، هزینه تبلیغات در برابر برنامه، و آزمونی که نشان می‌دهد متا واقعاً چقدر فروش آورده.', 'شروع: عملکرد محتوا ← بودجه و تبلیغات'],
  ].filter(([o]) => byOrg(o));
  const intro = TOURS.length ? `<div class="panel stack" style="background:var(--sunk)"><div><h2 style="margin-bottom:6px">دیدراه چیست؟</h2><p style="max-width:70ch">میز تصمیم راهبردی برای برندها: فایل‌های خود شرکت را می‌گیرد (سند، جدول فروش، فاکتور، خروجی شبکه‌های اجتماعی و تبلیغات)، هر عدد را با کد حساب می‌کند، هر ادعا را به سند وصل می‌کند، و تصمیم را با نام یک انسان ثبت می‌کند. اگر داده کافی نباشد، حدس نمی‌زند.</p></div>
    <h3>یا یک اجرای آماده را ببینید</h3><div class="grid g3">${TOURS.map(([o, tab, t, d, hint], i) => `<button class="panel pcard" data-a="tour" data-p="${byOrg(o).id}" data-t="${tab}"><span class="small muted">مسیر ${fa(i + 1)} • ${esc(o)}</span><h3>${esc(t)}</h3><p class="small">${esc(d)}</p><span class="small" style="color:var(--accent)">${esc(hint)}</span></button>`).join('')}</div>
    <p class="small muted">همه داده‌های نمونه ساختگی‌اند. ${SYS.llm.mode === 'anthropic' ? '' : 'متن تحلیل پرونده‌های نمونه از خروجی ضبط‌شده مدل خوانده می‌شود تا هر بار یکسان باشد؛ همه محاسبه‌ها و بررسی‌ها واقعی اجرا می‌شوند.'}</p></div>` : '';
  const official = PROJECTS.filter((p) => /رسمی/.test(p.kind || ''));
  const group = (title, note, list) => list.length ? `<div class="stack"><div><h2>${title}</h2><p class="small muted">${note}</p></div><div class="grid g3">${list.map((p) => cards[PROJECTS.indexOf(p)]).join('')}</div></div>` : '';
  const newRun = `<form class="panel stack" id="newp" style="border:2px solid var(--accent)"><div><h1 style="margin-bottom:4px">اجرای تازه</h1><p class="small muted">نام سازمان، مسئله و فایل‌ها را بدهید؛ مسیر اجرا از همین‌جا شروع می‌شود: دریافت و بررسی شواهد، کفایت، تحلیل، گزینه‌ها و تصمیم انسانی.</p></div>
    <div class="grid g3"><label class="f">سازمان<input id="np-org" required placeholder="مثلاً نان‌آوران"></label><label class="f">مسئله راهبردی<input id="np-prob" required placeholder="در یک جمله"></label>
    <label class="f">مسیر<select id="np-track">${SYS.tracks.map((t) => `<option value="${t.id}">${t.name}${t.partial ? ' (تحلیل محتوا و تبلیغات)' : t.live ? '' : ' (نمایشی)'}</option>`).join('')}</select></label>
    <label class="f">فایل‌ها (اختیاری، چندتایی)<input type="file" id="np-files" multiple accept=".txt,.csv,.tsv,.md,.json,.pdf,.xlsx"></label><label class="f">منبع فایل‌ها<input id="np-src" placeholder="خالی = از سرآیند هر سند"></label><label class="f">تاریخ فایل‌ها<input id="np-date" placeholder="خالی = از سرآیند هر سند"></label></div>
    <div class="row"><button class="btn primary" type="submit">شروع اجرا</button><span class="small muted">${!['scripted', 'none'].includes(SYS.llm.mode) ? 'مدل زنده وصل است.' : 'مدل زنده وصل نیست: جدول‌ها و بررسی‌ها کامل اجرا می‌شوند؛ خواندن متن اسناد و ساختن یافته و گزینه به کلید یک مدل در فایل .env نیاز دارد (Claude، DeepSeek یا هر سرویس سازگار با OpenAI).'}</span></div></form>`;
  const hero = `<section class="hero" data-k="hero"><div class="hero-t"><span class="who">R-01 • DIDRAH AGENT</span><h1>دیدراه</h1><p class="hero-en">a strategic decision desk for brands</p>
    <p class="hero-lead">${'از فایل‌های خود شرکت تا تصمیم راهبردی ثبت‌شده. من می‌خوانم، می‌سنجم و هر جا داده غلط باشد می‌ایستم؛ تصمیم با شماست.'.split(' ').map((w, i) => `<span class="w" style="--w:${i}">${w}</span>`).join(' ')}</p>
    <ol class="rules">${[['01 • READ', 'هر ادعا به جمله‌ای از یک سند وصل است'], ['02 • MEASURE', 'هر عدد را کد حساب می‌کند، نه مدل'], ['03 • DECIDE', 'تصمیم و تأیید فقط با نام یک انسان']].map(([e, t], i) => `<li style="--w:${i + 22}"><span>${e}</span>${t}</li>`).join('')}</ol>
    <div class="row">${done ? `<button class="btn primary" data-a="tour" data-p="${done.id}" data-t="report">پرونده اجراشده را ببینید ←</button>` : ''}${byOrg('آوای دشت') ? `<button class="btn${done ? '' : ' primary'}" data-a="tour" data-p="${byOrg('آوای دشت').id}" data-t="pipeline">اجرا از صفر</button>` : ''}<button class="btn" data-a="gonew">با فایل‌های خودتان شروع کنید</button></div></div>
    <img class="hero-img" src="img/r01.jpg" alt="R-01، عامل دیدراه" width="240" height="240"></section>`;
  return `${hero}${newRun}${intro}
  ${group('پرونده‌های رسمی دوره', 'داده آموزشی رسمی بوت‌کمپ، بدون تغییر', official)}
  ${group('پرونده‌های نمونه', 'ساخته‌شده برای این نمونه اولیه، برای چیزهایی که پرونده رسمی ندارد: فاکتور، نظرسنجی، آزمون، محتوا و تبلیغات', PROJECTS.filter((p) => !official.includes(p)))}
  ${PROJECTS.length ? '' : '<div class="empty">هنوز پروژه‌ای نیست. با فرم زیر بسازید یا <span class="mono">npm run seed</span> را اجرا کنید.</div>'}
`;
}
function viewTracks() {
  return `<div><h1>پنج مسیر راهبردی</h1><p class="muted">هر پنج مسیر در مدل داده و رابط وجود دارند. در نسخه ۱ فقط «راهبرد برند» سرتاسری کار می‌کند؛ بقیه قالب ورودی/خروجی و مثال مشخص دارند.</p></div>
  <div class="grid g2">${SYS.tracks.map((t) => `<div class="panel stack"><div class="row" style="justify-content:space-between"><h2>${t.name}</h2>${t.partial ? '<span class="pill s-info">بخشی عملیاتی</span>' : t.live ? '<span class="pill s-ok">عملیاتی • سرتاسری</span>' : '<span class="pill s-mute">نمونه نمایشی</span>'}</div>${t.partial ? `<p class="small muted">${esc(t.partial)}</p>` : ''}
   <div class="grid g2"><div><div class="small muted">ورودی‌های معمول</div><ul style="margin:4px 0;padding-inline-start:18px">${t.inputs.map((x) => `<li>${x}</li>`).join('')}</ul></div><div><div class="small muted">خروجی‌های راهبردی</div><ul style="margin:4px 0;padding-inline-start:18px">${t.outputs.map((x) => `<li>${x}</li>`).join('')}</ul></div></div>
   ${t.template ? `<details><summary>قالب ورودی با مثال پرشده</summary><div class="d-body"><dl class="kv">${t.template.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div></details>` : ''}
   <div class="note">${t.example}</div></div>`).join('')}</div>
   <div class="panel"><h3>خارج از دامنه اجباری</h3><p class="muted small">طراحی نهایی لوگو، فرمول محصول، BOM، برنامه عملیاتی کامل بازاریابی، خرید رسانه، عملیات سازمانی و زنجیره تأمین. خروجی‌ها اطلاعات لازم برای تحویل به متخصص را دارند.</p></div>`;
}
function viewTests() {
  if (!EVAL) return `<div><h1>آزمون‌های پذیرش</h1></div><div class="empty">هنوز نتیجه‌ای ثبت نشده است. در ترمینال اجرا کنید: <span class="mono">npm test</span></div>`;
  const pass = EVAL.results.filter((t) => t.pass).length;
  return `<div class="panel-h"><div><h1>آزمون‌های پذیرش</h1><p class="muted">نتیجه آخرین اجرای <span class="mono">npm test</span> • ${faTime(EVAL.finished)} • حالت مدل: ${MODE[EVAL.llm] || EVAL.llm}. این نتایج روی پایگاه داده جداگانه و از طریق همان API برنامه اجرا شده‌اند.</p></div>
   <span class="pill ${pass === EVAL.results.length ? 's-ok' : 's-bad'}">${fa(pass)} از ${fa(EVAL.results.length)} موفق</span></div>
  <div class="stack">${EVAL.results.map((t) => `<details ${t.pass ? '' : 'open'}><summary><span class="mono">${t.id}</span> • ${esc(t.title)} &nbsp; <span class="pill ${t.pass ? 's-ok' : 's-bad'}">${t.pass ? 'موفق' : 'ناموفق'}</span></summary><div class="d-body stack"><div class="small muted">شرط قبولی: ${esc(t.cond)}</div><ul style="margin:0;padding-inline-start:18px">${t.obs.map((o) => `<li>${esc(o)}</li>`).join('')}</ul></div></details>`).join('')}</div>
  <div class="note">این آزمون‌ها قواعد، راستی‌آزمایی و جریان کار را می‌سنجند. کیفیت راهبردی متن مدل را باید ارزیاب با معیارهای پشتوانه شواهد، انسجام، تمایز گزینه‌ها، قابلیت اجرا و محدودیت‌های صریح داوری کند؛ عدد اطمینان مدل معیار اعتبار نیست.</div>`;
}
function viewDesign() {
  const rows = [['خواندن و طبقه‌بندی اسناد', 'دریافت‌کننده', 'استخراج، حفظ منبع، پیوند شواهد', 'هر مورد استخراج‌شده باید عیناً در سند باشد؛ وگرنه رد می‌شود', 'مدل + راستی‌آزمایی'], ['شناسایی شکاف', 'شکاف‌یاب', 'مقایسه با چک‌لیست، طرح پرسش', 'داده ناموجود را صریح علامت می‌زند و تحلیل را متوقف می‌کند', 'قاعده'], ['تحلیل', 'تحلیل‌گر', 'یافته‌ها با جدایی واقعیت/فرضیه/بینش', 'عدد فقط از معیارهای محاسبه‌شده؛ گزیده باید در سند باشد', 'مدل + راستی‌آزمایی'], ['گزینه‌سازی', 'سازنده گزینه‌ها', '۳ گزینه متمایز با دلیل', 'گزینه بدون یافتهٔ پشتیبان حذف می‌شود', 'مدل + راستی‌آزمایی'], ['نقد انسجام', 'منتقد', 'هم‌راستایی هدف، مخاطب، وعده', 'تعارض را حل نمی‌کند؛ پرسش می‌سازد', 'مدل'], ['گزارش و ثبت تصمیم', 'دفتر تصمیم', 'قالب ثابت، نسخه، وضعیت، پیامد تغییر', 'تأیید فقط انسان؛ با تعارض باز ممکن نیست', 'قاعده']];
  return `<div><h1>طراحی و مرزهای اختیار</h1><p class="muted">دو لایه روی یک هسته: لایه عملیاتی (پرسش از داده فاکتور، با مسیر اجرای پنج‌مرحله‌ای دیدراه) و لایه راهبردی (بریف، شواهد، گزینه، تصمیم انسانی). محاسبه، ذخیره و اعمال تأیید با قواعد قطعی در سرور است؛ خروجی مدل پیش از ذخیره راستی‌آزمایی می‌شود.</p></div>
  <div class="panel"><h2 style="margin-bottom:12px">اجزا</h2><div class="diagram">
   <div class="node core"><b>هماهنگ‌کننده</b>وظیفه‌ها را فقط با داده پروژه فعال صدا می‌زند و هر خروجی را پیش از ذخیره می‌سنجد</div>
   ${rows.map((r) => `<div class="node"><b>${r[1]}</b>${r[2]}<div class="small muted" style="margin-top:4px">مرز: ${r[3]}</div><div class="small ${r[4] === 'قاعده' ? 'ag-rule' : 'ag-model'}">${r[4]}</div></div>`).join('')}
   <div class="node core" style="background:var(--warn-soft);border-color:var(--ochre)"><b>لایه عملیاتی (server/runs.js)</b>منابع ← اجرای قالب SQL ← بررسی شکل ← کمی‌سازی ← حاکمیت • پاسخ: ادعا، شواهد، اطمینان، اقدام، ریسک، داده ناموجود • اعدادش تنها منبع مجاز اعداد لایه راهبردی است</div>
   <div class="node core" style="background:var(--info-soft);border-color:var(--info)"><b>نبض مشتری و آزمون اقدام (server/pulse.js، server/experiments.js)</b>پرسش‌نامه از گزینه‌ها و فرضیه‌ها؛ تحلیل پاسخ با بازه اطمینان • آزمون فروشگاهی با جفت‌سازی و قرعه با بذر ثبت‌شده، قفل پیش از داده، نتیجه با بازه • هر دو بدون مدل</div>
   <div class="node core" style="background:var(--sunk);border-color:var(--line)"><b>هسته قطعی (server/rules.js)</b>محافظ ورودی • بررسی عددی • معیارهای محاسبه‌شده • چک‌لیست کفایت • کشف تعارض • گراف وابستگی • ماشین وضعیت تأیید • دامنه پروژه در هر پرس‌وجو</div>
  </div></div>
  <div class="grid g2">
   <div class="panel"><h2>پیاده‌شده در نسخه ۱</h2><ul class="small">${['سرور و پایگاه داده SQLite؛ ماندگاری پس از بستن و باز کردن', 'دریافت txt، csv و PDF متنی با ثبت اجباری منبع و تاریخ', 'استخراج و طبقه‌بندی با مدل و راستی‌آزمایی ردپا', 'تحلیل، گزینه‌ها و نقد انسجام با خروجی ساختاریافته', 'بررسی عددی و معیارهای محاسبه‌شده', 'نبض مشتری: پرسش‌نامه از گزینه‌ها و تحلیل قطعی پاسخ‌ها', 'آزمون اقدام: طراحی جفت‌شده، ثبت و قفل، نتیجه با بازه اطمینان', 'کشف تعارض و ثبت تصمیم انسانی برای آن', 'نسخه‌بندی بریف و پرچم وابستگی', 'ماشین وضعیت تأیید، نظرها، دفتر رویداد', 'گزارش ۹ بخشی و خروجی HTML', 'پرسش از داده: پنج خانواده بسته، قالب‌های SQL روی فاکتور، پنج مرحله و شکل شش‌جزئی پاسخ', 'تاریخ میلادی یا شمسی، اعلام اجباری واحد پول و تبدیل مقیاس (مثلاً یورو و هزار یورو)، کشف خودکار شکاف داده', 'اطمینان محاسبه‌شده با قاعده، همراه با دلیل', 'هشت آزمون بریف و دوازده آزمون لایه عملیاتی، خودکار'].map((x) => `<li>${x}</li>`).join('')}</ul></div>
   <div class="panel"><h2>شبیه‌سازی‌شده یا خارج از نسخه ۱</h2><ul class="small">${['بدون کلید API، خروجی مدل از فایل ضبط‌شده خوانده می‌شود (برچسب «خروجی ضبط‌شده مدل» در سربرگ)', 'PDF اسکن‌شده (OCR) پشتیبانی نمی‌شود', 'اثر پروموشن‌های گذشته مشاهده‌ای است (پایه هشت‌هفته‌ای و گروه کنترل کانالی)؛ برای اثر علّی، آزمون اقدام تصادفی لازم است', 'حاشیه سود در داده نیست؛ بازده درآمدی است نه سود', 'بدون کلید API، پرسش آزاد با قاعده واژه‌محور مسیریابی می‌شود', 'داده فاکتور مصنوعی و با الگوهای از پیش کاشته‌شده است', 'خروجی PDF؛ فقط HTML', 'چهار مسیر دیگر فقط قالب و مثال‌اند', 'ورود کاربر و نقش‌ها؛ نام بازبین به‌صورت متنی ثبت می‌شود', 'بسته آموزشی رسمی (آوای دشت، پاکان) در اختیار نبود؛ داده‌ها جایگزین مصنوعی‌اند'].map((x) => `<li>${x}</li>`).join('')}</ul></div>
  </div>`;
}

/* ---------- project ---------- */
function stageOf(b) {
  let cur = 1, stop = false;
  if (b.evidence.length) cur = b.sufficiency.canAnalyze ? 3 : 2;
  if (b.findings.length) cur = 4; if (b.options.length) cur = 5; if (b.decision) cur = 6;
  if (b.outputs.length && b.outputs.every((o) => o.status === 'approved')) cur = 7;
  return { cur, stop };
}
function viewProject() {
  const b = B, p = b.project, t = b.track;
  if (!t.live) return `<div class="panel stack"><div class="row" style="justify-content:space-between"><h1>${esc(p.org)}</h1><span class="pill s-mute">${t.name} • نمونه نمایشی</span></div><p>${esc(p.problem)}</p>
    <div class="note">این مسیر در نسخه ۱ سرتاسری پیاده نشده است. قالب ورودی و خروجی و یک مثال مشخص نمایش داده می‌شود.</div>
    <div class="grid g2"><div><h3>قالب ورودی</h3><dl class="kv" style="margin-top:8px">${(t.template || []).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div><div><h3>خروجی‌های مورد انتظار</h3><ul>${t.outputs.map((x) => `<li>${x}</li>`).join('')}</ul></div></div><div class="note">${t.example}</div></div>`;
  const st = stageOf(b);
  const steps = STAGES.map((s, i) => `<button class="step ${st.stop && i === 2 ? 'stop' : i < st.cur || (i === 7 && b.changes.length) ? 'done' : ''} ${i === st.cur && !st.stop ? 'cur' : ''}" data-a="tab" data-t="${STAGE_TAB[i]}"><b>${fa(i + 1)}</b><span>${s}</span></button>`).join('');
  const nr = b.outputs.filter((o) => o.status === 'needs_review').length;
  // the communications track: content analysis is live, the rest of its outputs are templates
  const comms = t.id === 'comms';
  const tabs = comms ? [['content', 'عملکرد محتوا'], ...(b.marketing ? [['marketing', 'بودجه و تبلیغات']] : []), ...((b.operational || {}).skus || []).length ? [['test', 'آزمون اقدام']] : [], ['brief', 'بریف'], ['evidence', 'شواهد'], ['history', 'تاریخچه']]
    : [['pipeline', 'مسیر اجرا'], ['overview', 'داشبورد'], ['evidence', 'شواهد'], ['analysis', 'تحلیل'], ['options', 'گزینه‌ها'], ['report', 'گزارش و تصمیم'], ['brief', 'بریف', 1], ['ask', 'پرسش از داده', 1], ...(b.content ? [['content', 'عملکرد محتوا', 1]] : []), ...(b.marketing ? [['marketing', 'بودجه و تبلیغات', 1]] : []), ['pulse', 'نبض مشتری', 1], ['test', 'آزمون اقدام', 1], ['history', 'تاریخچه', 1]];
  if (isMgr()) { const keep = comms ? ['content', 'marketing', 'evidence', 'history'] : ['report', 'options', 'analysis', 'evidence', 'history']; tabs.splice(0, tabs.length, ...(comms ? [] : [['desk', 'میز مدیر']]), ...tabs.filter(([k]) => keep.includes(k))); }
  if (!tabs.some(([k]) => k === ui.tab)) ui.tab = tabs[0][0];
  const body = { desk: tDesk, pipeline: tPipeline, overview: tOverview, brief: tBrief, evidence: tEvidence, ask: tAsk, content: tContent, marketing: tMarketing, analysis: tAnalysis, options: tOptions, pulse: tPulse, test: tTest, report: tReport, history: tHistory }[ui.tab] || tOverview;
  return `<div class="phead"><div class="row" style="justify-content:space-between"><div><h1>${esc(p.org)}</h1><p class="muted">${esc(p.problem)}</p></div><div class="row"><span class="pill s-acc">${t.name}</span>${comms ? '' : pill(SUFF, b.sufficiency.overall)}${b.evidence.some((e) => e.synthetic) ? '<span class="pill s-warn">داده مصنوعی</span>' : ''}</div></div>
   ${comms ? `<div class="note small">${esc(t.partial || '')}</div>` : isMgr() ? '' : `<div class="steps">${VZ.flowMap(b, st)}</div><div class="steps-m">${steps}</div>`}
   <div class="tabs" role="tablist">${tabs.map(([k, l, sec], i) => `${sec && !(tabs[i - 1] || [])[2] ? '<span class="tab-sep" aria-hidden="true"></span>' : ''}<button class="tab${sec ? ' sec' : ''}" role="tab" data-a="tab" data-t="${k}" aria-selected="${ui.tab === k}">${l}${k === 'report' && nr ? '<span class="dot"></span>' : ''}${k === 'evidence' && b.evidence.some((e) => e.status === 'flagged') ? '<span class="dot" style="background:var(--ochre)"></span>' : ''}</button>`).join('')}</div></div>${body(b)}`;
}

/* ---------- the execution pipeline: the core screen of a project ---------- */
const STAGE_TASKS = [['brief'], ['ingest', 'extract', 'battery'], [], ['analyze'], ['options', 'critique'], [], [], []];
function stageLog(b, i) {
  const tasks = STAGE_TASKS[i]; if (!tasks.length) return '';
  const rs = b.runs.filter((r) => tasks.includes(r.task)).slice(-4).reverse();
  return rs.length ? `<ul class="log small pl-log">${rs.map((r) => `<li><span class="who ${r.mode === 'rule' ? 'ag-rule' : 'ag-model'}">${esc(r.agent)}</span> <span class="muted">${r.mode === 'rule' ? 'قاعده' : MODE[r.mode] || r.mode}</span> ${r.status === 'failed' ? '<span class="pill s-warn">مشکل پیدا شد</span> ' : ['error', 'blocked'].includes(r.status) ? '<span class="pill s-bad">' + (r.status === 'blocked' ? 'متوقف' : 'خطا') + '</span> ' : ''}${esc(String(r.summary).slice(0, 220))}</li>`).join('')}</ul>` : '';
}
// R-01, the agent: one line that says what it did and where it stops. Display only; nothing here decides.
function agentLine(b, st, R) {
  const open = (b.dataIssues || []).filter((x) => !x.resolution), flagged = b.evidence.filter((e) => e.status === 'flagged').length;
  const nr = b.outputs.filter((o) => o.status === 'needs_review').length, d = b.decision;
  if (R.stage !== undefined) return { t: R.stage === 3 ? 'شواهد را می‌خوانم؛ هر عددی که می‌نویسم باید از معیار محاسبه‌شده بیاید…' : 'گزینه‌ها را می‌سازم؛ هرکدام باید به یافته‌ها وصل باشد…', think: true };
  if (open.length) return { t: `اینجا می‌ایستم: ${fa(open[0].check.bad)} ردیف فروش با «تعداد × قیمت» نمی‌خواند. خودم اصلاحش نمی‌کنم؛ تصمیمش با شماست.` };
  if (nr) return { t: `بریف عوض شد. ${fa(nr)} خروجی وابسته را برای بازبینی علامت زدم؛ هیچ‌کدام را خودم بازنویسی نکردم.` };
  if (d && b.outputs.length && b.outputs.some((o) => o.status !== 'approved')) return { t: 'خروجی‌ها آماده‌اند. تأییدشان فقط با نام یک انسان ممکن است، نه با من.' };
  if (d) return { t: `تصمیم ثبت شد: «${d.title}». از این‌جا به بعد، هر تغییر ورودی را دنبال می‌کنم.` };
  if (b.options.length) return { t: 'سه مسیر آماده است، هرکدام با پشتوانه و ریسک. انتخاب با شماست؛ من تصمیم نمی‌گیرم.' };
  if (b.findings.length) return { t: 'تحلیل آماده است. حالا گزینه‌ها را می‌سازم.' };
  if (b.evidence.length && b.sufficiency.completeness < 100) return { t: `تصویر داده‌ها ${fa(b.sufficiency.completeness)}٪ کامل است. تحلیل را با همین شروع می‌کنم؛ هر تکه تازه، نتیجه را دقیق‌تر می‌کند.` };
  if (flagged) return { t: `${fa(flagged)} سند به من دستور داده بود. اجرا نکردم؛ پرچمش زدم و فقط به‌عنوان داده می‌خوانمش.` };
  return { t: 'من R-01 هستم. همه فایل‌ها را می‌خوانم، هر عدد را با کد حساب می‌کنم و هر جا داده غلط باشد می‌ایستم.' };
}
function kpis(b) {
  const flagged = b.evidence.filter((e) => e.status === 'flagged').length, DI = b.dataIssues || [];
  const bad = DI.reduce((a, x) => a + x.check.bad, 0), open = DI.filter((x) => !x.resolution).reduce((a, x) => a + x.check.bad, 0);
  const WHO = { code: 'کد', model: 'مدل', human: 'انسان' };
  const k = (n, label, who, cls, show) => `<li class="kpi fl fl-${who} ${cls || ''}" data-k="kpi-${label}"><em>${WHO[who]}</em><b data-count="${show !== undefined ? 0 : n}">${show !== undefined ? show : n ? fa(n) : '—'}</b><span>${label}</span></li>`;
  const d = b.decision, appr = b.outputs.filter((x) => x.status === 'approved').length;
  return `<ol class="kpis flow" aria-label="جریان کار از سند تا تصمیم">${k(b.evidence.length, 'سند خوانده‌شده', 'code')}${k(flagged, 'دستور پنهان پرچم‌خورده', 'code', flagged ? 'warn' : '')}${k(bad, open ? 'ردیف ناسازگار فروش' : bad ? 'ردیف ناسازگار • با تصمیم انسان' : 'ردیف ناسازگار فروش', 'code', open ? 'bad' : bad ? 'ok' : '')}${k(b.findings.length, 'یافته با شاهد', 'model')}${k(b.options.length, 'گزینه با پشتوانه', 'model')}${k(d ? 1 : 0, d ? 'تصمیم ثبت شد' : 'تصمیم انسانی', 'human', d ? 'ok' : '', d ? '✓' : '—')}${b.outputs.length ? k(appr, `از ${fa(b.outputs.length)} خروجی تأیید شد`, 'human', appr === b.outputs.length ? 'ok' : '') : ''}</ol>`;
}
// the data puzzle: one piece per sufficiency item; a missing piece is an invitation to add data, not a stop sign
const PZ_SHORT = { brief: 'بریف', audience: 'مخاطب', feedback: 'بازخورد', competitors: 'رقبا', messaging: 'پیام برند', table: 'جدول فروش', brand_health: 'سلامت برند', operational: 'فاکتورها', provenance: 'منبع اسناد' };
const PZ_ORDER = ['brief', 'audience', 'feedback', 'competitors', 'messaging', 'table', 'brand_health', 'operational', 'provenance'];
function pzPath(r, c, s, o) {
  const H = (rr, cc) => ((rr + cc) % 2 ? 1 : -1), V = (rr, cc) => ((rr + cc) % 2 ? -1 : 1), k = 0.24 * s;
  const x = o + c * s, y = o + r * s;
  const T = [[0.36, 0], [0.42, 0], [0.30, 1], [0.5, 1], [0.70, 1], [0.58, 0], [0.64, 0]];
  // an edge from (ax,ay) to (bx,by); knob pushed along the fixed axis by sign*k
  const edge = (ax, ay, bx, by, sign, horiz) => {
    if (!sign) return `L${bx},${by}`;
    const P = T.map(([t, h]) => [ax + (bx - ax) * t + (horiz ? 0 : sign * k * h), ay + (by - ay) * t + (horiz ? sign * k * h : 0)].map((v) => +v.toFixed(1)));
    return `L${P[0]} C${P[1]} ${P[2]} ${P[3]} C${P[4]} ${P[5]} ${P[6]} L${bx},${by}`;
  };
  return `M${x},${y} ${edge(x, y, x + s, y, r > 0 ? H(r - 1, c) : 0, true)} ${edge(x + s, y, x + s, y + s, c < 2 ? V(r, c) : 0, false)} ${edge(x + s, y + s, x, y + s, r < 2 ? H(r, c) : 0, true)} ${edge(x, y + s, x, y, c > 0 ? V(r, c - 1) : 0, false)} Z`;
}
function puzzleSVG(suf) {
  const s = 58, o = 16, by = Object.fromEntries(suf.items.map((i) => [i.id, i]));
  const ids = PZ_ORDER.filter((id) => by[id]).concat(suf.items.map((i) => i.id).filter((id) => !PZ_ORDER.includes(id))).slice(0, 9);
  const pieces = ids.map((id, n) => { const it = by[id], r = Math.floor(n / 3), c = 2 - (n % 3), cx = o + c * s + s / 2, cy = o + r * s + s / 2;
    return `<g class="pz pz-${it.st}" style="--n:${n}" data-a="pz" data-id="${id}" tabindex="0" role="img" aria-label="${esc(it.label)}: ${{ ok: 'کامل', part: 'نسبی', miss: 'خالی' }[it.st]}"><title>${esc(it.label)}${it.detail ? ' • ' + esc(it.detail) : ''}</title><path d="${pzPath(r, c, s, o)}"/>${it.st === 'miss' ? `<text x="${cx}" y="${cy - 2}" text-anchor="middle">+</text><text class="pz-l" x="${cx}" y="${cy + 15}" text-anchor="middle">${esc(PZ_SHORT[id] || '')}</text>` : `<text class="pz-l" x="${cx}" y="${cy + 4}" text-anchor="middle">${esc(PZ_SHORT[id] || fa(n + 1))}</text>`}</g>`; }).join('');
  return `<svg class="puzzle" viewBox="0 0 ${3 * s + 2 * o} ${3 * s + 2 * o}" aria-label="پازل داده: ${fa(suf.completeness)}٪ کامل"><defs><pattern id="pz-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" class="pz-hb"/><line x1="0" y1="0" x2="0" y2="7" class="pz-hl"/></pattern></defs>${pieces}</svg>`;
}
function puzzleBlock(b) {
  const suf = b.sufficiency, ids = PZ_ORDER.filter((id) => suf.items.some((i) => i.id === id));
  const gain = (id) => (suf.improve.find((x) => x.id === id) || {}).gain;
  const legend = suf.items.slice().sort((a, z) => ids.indexOf(a.id) - ids.indexOf(z.id)).map((it, n) => [it, n]).sort((a, z) => (a[0].st === 'ok') - (z[0].st === 'ok')).map(([it, n]) => `<li class="pz-li pz-li-${it.st}" id="pzi-${it.id}"${it.detail ? ` title="${esc(it.detail)}"` : ''}><span class="pz-dot">${fa(n + 1)}</span><div><b>${esc(it.label)}</b>${it.st !== 'ok' && gain(it.id) ? `<span class="small pz-gain"> ← ${esc(gain(it.id))}</span>` : ''}${it.id === 'audience' && it.st !== 'ok' ? `<form class="row pz-aud" id="audform"><input class="inp" id="aud-v" placeholder="مثلاً زنان ۲۵ تا ۴۰ ساله شهری که آنلاین خرید می‌کنند" style="flex:1;min-width:180px"><button class="btn sm primary" type="submit">افزودن مخاطب</button></form>` : ''}</div></li>`).join('');
  const msg = suf.completeness >= 100 ? 'همه تکه‌ها سر جایشان است.' : `تحلیل با همین ${fa(suf.items.filter((i) => i.st !== 'miss').length)} تکه انجام می‌شود. هر تکه‌ای که اضافه شود، دقت و اطمینان یافته‌ها را بالاتر می‌برد.`;
  return `<div class="pz-wrap"><div class="pz-fig">${puzzleSVG(suf)}<div class="pz-meter"><b>${fa(suf.completeness)}٪</b><span>کامل‌بودن داده</span><i style="--p:${suf.completeness}%"></i></div></div>
   <div class="stack" style="gap:8px"><p>${pill(SUFF, suf.overall)} ${msg}</p><ol class="pz-list">${legend}</ol><div class="row">${suf.improve.some((x) => x.id !== 'audience') ? '<button class="btn sm" data-a="tab" data-t="evidence">افزودن فایل</button>' : ''}${suf.improve.some((x) => x.id === 'brand_health') ? '<button class="btn sm" data-a="tab" data-t="pulse">ساخت پرسش‌نامه نبض مشتری</button>' : ''}</div></div></div>`;
}
// the data basis an analysis or output was built on; shown as a quiet label, never as a block
function basisNote(n, wide) {
  const B = n && n.basis; if (!B || !B.missing || !B.missing.length) return '';
  return `<div class="note small basis${wide ? '' : ' slim'}" title="${esc(B.missing.join('، '))}">تحلیل بر پایه ${fa(B.completeness)}٪ داده انجام شد. یافته‌ها همین حالا قابل استفاده‌اند و محدودیت هرکدام کنارش آمده؛ با تکمیل ${fa(B.missing.length)} تکه دیگر دقیق‌تر می‌شوند.</div>`;
}
function tPipeline(b) {
  const st = stageOf(b), suf = b.sufficiency, d = b.decision, R = ui.running || {};
  const state = (i) => R.stage === i ? 'run' : st.stop && i === 2 ? 'stop' : i < st.cur || (i === 7 && b.changes.length) ? 'done' : i === st.cur ? 'cur' : 'next';
  const SP = { run: ['در حال اجرا', 's-info'], stop: ['متوقف: داده ناکافی', 's-bad'], done: ['انجام شد', 's-ok'], cur: ['گام فعلی', 's-warn'], next: ['بعدی', 's-mute'] };
  const detail = (tab, label) => `<button class="btn sm" data-a="tab" data-t="${tab}">${label || 'جزئیات'} ←</button>`;
  const kinds = {}; b.evidence.forEach((e) => { kinds[e.kind] = (kinds[e.kind] || 0) + 1; });
  const filled = ['objective', 'audience', 'market', 'constraints', 'success', 'scope'].filter((k) => String(b.brief.data[k] || '').trim()).length;
  const cats = { fact: 0, hypothesis: 0, insight: 0 }; b.findings.forEach((f) => { cats[f.cat] = (cats[f.cat] || 0) + 1; });
  const lastAn = b.runs.filter((r) => r.task === 'analyze').slice(-1)[0]; const rej = lastAn && lastAn.data && lastAn.data.rejected ? lastAn.data.rejected.length : 0;
  const crit = b.notes.critique; const highs = crit ? (crit.issues || []).filter((x) => x.severity === 'high').length : 0;
  const nr = b.outputs.filter((o) => o.status === 'needs_review').length, ap = b.outputs.filter((o) => o.status === 'approved').length;
  const canRun = suf.canAnalyze && !(b.dataIssues || []).some((x) => !x.resolution);
  const body = [
    // 1 brief
    `<p>${fa(filled)} از ۶ فیلد بریف پر است • نسخه ${fa(b.brief.version)}${b.brief.data.audience ? ` • مخاطب: «${esc(b.brief.data.audience)}»` : ' • <b style="color:var(--bad)">مخاطب تعریف نشده</b>'}</p><div class="row">${detail('brief', 'بریف')}</div>`,
    // 2 evidence
    `<p>${fa(b.evidence.length)} سند: ${Object.entries(kinds).map(([k, n]) => `${KIND[k] || k} ${fa(n)}`).join('، ') || '—'}${b.evidence.some((e) => e.status === 'flagged') ? ` • <b style="color:var(--warn);border-radius:6px;padding:0 4px" data-k="flag-${b.project.id}" data-hot>${fa(b.evidence.filter((e) => e.status === 'flagged').length)} سند پرچم‌خورده (دستور پنهان)</b>` : ''}</p>${stageLog(b, 1)}${b.evidence.length ? `<details><summary class="small">افزودن سند</summary>${uploadForm(true)}</details>` : uploadForm(true)}<div class="row">${detail('evidence', 'کتابخانه شواهد')}</div>`,
    // 3 sufficiency, data decisions, conflicts
    `${puzzleBlock(b)}${dataIssuesPanel(b)}${b.conflicts.some((c) => !c.resolution) ? conflictsPanel(b) : ''}<div class="row">${detail('evidence', 'چک‌لیست کامل')}</div>`,
    // 4 analysis
    b.findings.length ? `<p>${fa(b.findings.length)} یافته: ${fa(cats.fact)} واقعیت، ${fa(cats.hypothesis)} فرضیه، ${fa(cats.insight)} بینش${rej ? ` • ${fa(rej)} مورد در راستی‌آزمایی رد شد` : ' • همه از راستی‌آزمایی گذشتند'}</p>${basisNote(b.notes.analysis)}<ul class="small">${b.findings.slice(0, 3).map((f) => `<li><span class="cat cat-${f.cat}">${CAT[f.cat]}</span> ${esc(f.text)}</li>`).join('')}</ul>${stageLog(b, 3)}<div class="row">${runBtn('analyze', 'اجرای دوباره تحلیل')}${liveBtn(b)}${detail('analysis', 'همه یافته‌ها')}</div>`
      : `<p class="muted">هنوز اجرا نشده. یافته‌ها فقط به سند و عدد محاسبه‌شده استناد می‌کنند.</p>${stageLog(b, 3)}<div class="row">${canRun ? runBtn('analyze', 'اجرای تحلیل', true) : '<span class="small muted">پس از تصمیم داده در گام ۳</span>'}</div>`,
    // 5 options
    b.options.length ? `<div class="grid g3">${b.options.map((o) => `<div class="node stack" style="gap:6px"><b>${esc(o.title)}</b><span class="small">${esc(o.rationale)}</span><button class="btn sm ${d && d.option === o.id ? '' : 'primary'}" data-a="pick" data-o="${o.id}">${d && d.option === o.id ? 'انتخاب‌شده • تصمیم دوباره' : 'انتخاب این گزینه'}</button></div>`).join('')}</div>${crit ? `<p class="small">نقد انسجام: ${fa((crit.issues || []).length)} مورد${highs ? `، ${fa(highs)} مورد جدی` : ''}</p>` : ''}${stageLog(b, 4)}<div class="row">${detail('options', 'مقایسه و بوم جایگاه‌یابی')}</div>`
      : `<p class="muted">پس از تحلیل، سه مسیر متمایز با شواهد، ریسک و داده لازم.</p>${stageLog(b, 4)}<div class="row">${b.findings.length ? runBtn('options', 'ساخت گزینه‌ها', true) : ''}</div>`,
    // 6 decision
    d ? `<p>تصمیم: <b>«${esc(d.title)}»</b> • ${esc(d.by)} • ${faTime(d.t)}</p><blockquote class="small">${esc(d.rationale)}</blockquote>${d.owner ? `<p class="small">مسئول اجرا: ${esc(d.owner)}${d.review_date ? ' • بازبینی ' + fa(d.review_date) : ''}</p>` : ''}`
      : `<p class="muted">تصمیم فقط انسانی است: یکی از گزینه‌های گام ۵ را انتخاب کنید و نام و دلیل بنویسید.</p>`,
    // 7 outputs
    b.outputs.length ? `<p>${fa(b.outputs.length)} خروجی: ${b.outputs.map((o) => `${esc(o.title)} ${pill(APPROVAL, o.status)}`).join(' • ')}</p><p class="small muted">${fa(ap)} تأییدشده${b.sufficiency.openConflicts ? ' • تعارض باز مانع تأیید است' : ''}</p><div class="row">${detail('report', 'بازبینی، تأیید و گزارش')}</div>`
      : `<p class="muted">پس از تصمیم: جایگاه‌یابی، معماری برند، بریف ارتباطات، بریف طراحی و برنامه اقدام.</p>`,
    // 8 revision
    `${nr ? `<p><b style="color:var(--bad)">${fa(nr)} خروجی نیازمند بازبینی</b> پس از تغییر بریف؛ چیزی خودکار بازنویسی نشد.</p>` : '<p class="muted">تغییر بریف یا درخواست تغییر، خروجی‌های وابسته را «نیازمند بازبینی» می‌کند.</p>'}${changeRequestsPanel(b)}<div class="row">${detail('history', 'تاریخچه')}${detail('report', 'گزارش')}</div>`,
  ];
  const auto = canRun && (!b.findings.length || !b.options.length) && !d ? `<button class="btn primary" data-a="autorun">${R.stage !== undefined ? '<span class="spin"></span> در حال اجرا…' : 'اجرای خودکار تا تصمیم انسانی'}</button>` : '';
  const ag = agentLine(b, st, R);
  return `<div class="agent${ag.think ? ' think' : ''}" data-k="agent" data-say="${esc(ag.t)}"><img src="img/r01.jpg" alt="R-01، عامل دیدراه" width="68" height="68"><div><span class="who">R-01 • AI AGENT</span><span class="say-t"></span></div></div>
   ${kpis(b)}
   <div class="panel stack pl-head"><div class="panel-h"><div><h2>مسیر اجرا</h2><p class="small muted">از ورودی تا خروجی، هر گام با کار انجام‌شده و اقدام بعدی. آبی: قاعده قطعی • زرد: مدل (${MODE[b.llm.mode] || b.llm.mode})، راستی‌آزمایی‌شده.</p></div><div class="row">${auto}</div></div></div>
   <ol class="pipeline">${STAGES.map((name, i) => `<li class="pl pl-${state(i)}" id="stage-${i}" data-k="stage-${b.project.id}-${i}" style="--i:${i}"><div class="pl-h"><span class="pl-n">${fa(i + 1)}</span><div class="pl-t"><span class="pl-eye">CHAPTER 0${i + 1} • ${STAGE_EN[i]}</span><h3>${name}</h3></div>${pill(SP, state(i))}</div><div class="pl-b stack">${body[i]}</div></li>`).join('')}</ol>`;
}

// an official case replays its recorded model run (instant, no API); this asks for a fresh live run instead
const liveBtn = (b) => !isMgr() && b.recorded && b.llm && b.llm.mode !== 'scripted' ? `<button class="btn sm" data-a="run" data-task="all" data-live="1" title="تحلیل، گزینه‌ها، نقد و پاسخ با مدل زنده؛ چند دقیقه طول می‌کشد و هزینه API دارد">اجرای زنده با مدل</button>` : '';
const runBtn = (task, label, primary) => isMgr() ? '' : `<button class="btn ${primary ? 'primary' : ''}" data-a="run" data-task="${task}">${label}</button>`;
function tOverview(b) {
  const suf = b.sufficiency, d = b.decision, o = d && b.options.find((x) => x.id === d.option);
  const nr = b.outputs.filter((x) => x.status === 'needs_review').length;
  const ruleOnly = b.evidence.filter((e) => e.data && e.data.ruleOnly);
  const modelNote = ruleOnly.length && b.llm.mode !== 'anthropic' ? `<div class="note">${fa(ruleOnly.length)} سند متنی بدون مدل زنده فقط از روی نام و عنوانش طبقه‌بندی شد و متنش خوانده نشد. جدول‌ها و بررسی‌ها کامل کار می‌کنند؛ برای خواندن اسناد و ساختن یافته و گزینه، کلید یک مدل (Claude، DeepSeek یا هر سرویس سازگار) را در فایل .env بگذارید.</div>` : '';
  let next;
  if (!b.evidence.length) next = `<div class="note">گام بعد: اسناد را با منبع و تاریخ بارگذاری کنید. <button class="btn sm primary" data-a="tab" data-t="evidence">کتابخانه شواهد</button></div>`;
  else if (!suf.canAnalyze) next = `<div class="note">سندهای این پروژه هنوز متن خواندنی ندارند. یک فایل متنی یا جدول اضافه کنید تا تحلیل شروع شود. <button class="btn sm primary" data-a="tab" data-t="evidence">کتابخانه شواهد</button></div>`;
  else if ((b.dataIssues || []).some((d) => !d.resolution)) next = `<div class="note bad"><b>پیش از تحلیل، یک تصمیم داده لازم است.</b> ${fa(b.dataIssues.filter((d) => !d.resolution).map((d) => d.check.bad).reduce((a, x) => a + x, 0))} ردیف جدول فروش با «تعداد × قیمت» نمی‌خواند. سیستم آن‌ها را خودش اصلاح نمی‌کند. <button class="btn sm primary" data-a="tab" data-t="evidence">بررسی و تصمیم</button></div>`;
    else if (!b.findings.length) next = `<div class="note">${suf.completeness < 100 ? `داده‌ها ${fa(suf.completeness)}٪ کامل‌اند و برای شروع کافی‌اند؛ هر داده تازه، تحلیل را دقیق‌تر می‌کند` : 'شواهد کامل است'}${suf.openConflicts ? ' (با تعارض باز که در گزارش ذکر می‌شود)' : ''}. ${runBtn('all', 'اجرای تحلیل، گزینه‌ها و نقد', true)} ${liveBtn(b)}</div>`;
  else if (!d) next = `<div class="note">${suf.openConflicts ? 'یک تعارض باز در شواهد هست و پیش از تأیید باید حل شود. ' : ''}گام بعد: مقایسه گزینه‌ها و ثبت تصمیم. <button class="btn sm primary" data-a="tab" data-t="options">مقایسه گزینه‌ها</button></div>`;
  else if (nr) next = `<div class="note bad">${fa(nr)} خروجی پس از تغییر ورودی نیازمند بازبینی است. هیچ‌کدام خودکار بازنویسی نشده‌اند. <button class="btn sm" data-a="tab" data-t="report">رفتن به گزارش</button></div>`;
  else next = `<div class="note ok">تصمیم ثبت شده: «${esc(o ? o.title : d.title)}». ${suf.openConflicts ? 'تعارض باز مانع تأیید است. ' : ''}<button class="btn sm" data-a="tab" data-t="report">مشاهده گزارش</button></div>`;
  const runs = b.runs.slice().reverse().slice(0, 14).map((r) => `<li><span class="who ${r.mode === 'rule' ? 'ag-rule' : 'ag-model'}">${esc(r.agent)}</span> <span class="small muted">(${r.mode === 'rule' ? 'قاعده قطعی' : MODE[r.mode] || r.mode} • ${faTime(r.t)})</span> ${r.status === 'error' || r.status === 'blocked' || r.status === 'failed' ? `<span class="pill s-bad">${r.status === 'blocked' ? 'متوقف' : 'خطا'}</span>` : ''}<br>${esc(r.summary)}${(r.data.rejected || []).length ? `<details style="margin-top:4px"><summary class="small">رد شده در راستی‌آزمایی (${fa(r.data.rejected.length)})</summary><div class="d-body rej">${r.data.rejected.map(esc).join('<br>')}</div></details>` : ''}</li>`).join('');
  const focus = (b.namedRuns || []).find((r) => r.family === 'focus' && r.status === 'published');
  const focusCard = focus ? `<div class="panel stack"><div class="panel-h"><div><span class="small muted">از داده فاکتور و کمپین • ${faTime(focus.t)}</span><h2>${esc(focus.data.title)}</h2></div><button class="btn sm" data-a="tab" data-t="ask">همه پاسخ‌ها</button></div>${answerBody(focus, true)}</div>` : '';
  return `${modelNote}${dashHero(b, next)}${b.decision ? decisionHero(b, true) : ''}${vizRow(b)}${b.decision ? monitorPanel(b) + changeRequestsPanel(b) : ''}${focusCard}   <div class="panel"><div class="panel-h"><h2>کار عامل‌ها در این پروژه</h2><span class="small muted">آبی = قاعده قطعی • زرد = خروجی مدل (راستی‌آزمایی‌شده)</span></div><ul class="log">${runs || '<li class="muted">هنوز اجرایی ثبت نشده است.</li>'}</ul></div>`;
}
function tBrief(b) {
  const br = b.brief, vs = b.briefs.slice().reverse();
  const f = (k) => `<label class="f">${FIELD_FA[k]}<textarea id="bf-${k}">${esc(br.data[k])}</textarea></label>`;
  return `<div class="grid split">
  <form class="panel stack" id="briefform"><div class="panel-h"><h2>بریف • نسخه ${fa(br.version)}</h2><span class="small muted">هر ذخیره نسخه جدید می‌سازد؛ نسخه قبلی حفظ می‌شود</span></div>
   ${Object.keys(FIELD_FA).map(f).join('')}
   <label class="f">دلیل تغییر (الزامی)<input id="bf-reason" placeholder="مثلاً نتیجه جلسه با مدیرعامل"></label><label class="f">نام شما<input id="bf-who" value="مدیر پروژه"></label>
   <div class="row"><button class="btn primary" type="submit">ذخیره نسخه جدید</button></div></form>
  <div class="panel"><h3>نسخه‌ها</h3><ul class="log" style="margin-top:8px">${vs.map((v) => `<li><b>نسخه ${fa(v.version)}</b> <span class="small muted">${faTime(v.created)}</span><div class="small">مخاطب: ${esc(v.data.audience) || '<span style="color:var(--bad)">تعریف نشده</span>'}</div></li>`).join('')}</ul></div></div>`;
}
function spark(t) {
  const vals = t.rows.map((r) => Object.values(r.values).reduce((a, x) => a + x, 0)); if (vals.length < 2) return '';
  const W = 560, H = 120, pl = 8, pr = 8, pt = 14, pb = 22;
  const mx = Math.max(...vals) * 1.05, mn = Math.min(...vals) * 0.9; const x = (i) => pl + (W - pl - pr) * i / (vals.length - 1); const y = (v) => pt + (H - pt - pb) * (1 - (v - mn) / (mx - mn));
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<div style="overflow-x:auto"><svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px;direction:ltr" role="img" aria-label="فروش کل دوره‌ای"><line x1="${pl}" x2="${W - pr}" y1="${H - pb}" y2="${H - pb}" stroke="var(--line)"/><polygon points="${x(0)},${H - pb} ${pts} ${x(vals.length - 1)},${H - pb}" fill="var(--accent-soft)"/><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2"/><circle cx="${x(vals.length - 1)}" cy="${y(vals[vals.length - 1])}" r="3.5" fill="var(--accent)"/>
   <text x="${pl}" y="${H - 6}" font-size="11">${fa(t.rows[0].period)}</text><text x="${W - pr}" y="${H - 6}" font-size="11" text-anchor="end">${fa(t.rows[t.rows.length - 1].period)}</text><text x="${x(vals.length - 1) - 6}" y="${y(vals[vals.length - 1]) - 8}" font-size="11" text-anchor="end">${num(vals[vals.length - 1])}</text></svg><div class="small muted">جمع همه ستون‌ها در هر دوره، ${esc(t.rows[0].unit)}</div></div>`;
}

function uploadForm(compact) {
  return `<form class="panel stack" id="upform"><div class="panel-h"><h3>افزودن سند</h3><span class="small muted">txt، md، csv، tsv، json، Excel و PDF متنی • چند فایل با هم</span></div>
   <div class="grid g3"><label class="f">فایل‌ها<input type="file" id="up-file" multiple accept=".txt,.csv,.tsv,.md,.json,.pdf,.xlsx"></label><label class="f">منبع<input id="up-src" placeholder="خالی = از سرآیند سند"></label><label class="f">تاریخ سند<input id="up-date" placeholder="خالی = از سرآیند سند"></label></div>
   <div class="row"><button class="btn primary" type="submit">ثبت</button><span class="small muted">متن فایل همیشه داده است؛ دستورهای داخل آن اجرا نمی‌شوند.</span></div>${compact ? '' : `
   <details><summary class="small">قالب جدول عملکرد CSV</summary><div class="d-body"><pre class="excerpt mono" style="direction:ltr">period,unit,golab|کارتن,nana|کارتن
# def:golab=فروش خالص پس از مرجوعی
# reported:golab=11772
2024-01,کارتن,410,170</pre></div></details>`}</form>`;
}
function tEvidence(b) {
  const suf = b.sufficiency, st = { ok: ['کافی', 's-ok'], part: ['ناقص', 's-warn'], miss: ['ناموجود', 's-bad'] };
  const statusPill = (e) => e.status === 'flagged' ? '<span class="pill s-warn">پرچم: دستورالعمل داخل فایل</span>' : e.status === 'needs_text' ? '<span class="pill s-bad">متن استخراج نشد</span>' : '<span class="pill s-ok">پردازش‌شده</span>';
  const unknown = (v) => !v || /نامشخص/.test(v);
  const rows = b.evidence.map((e) => `<tr><td><button class="chip" data-a="ev" data-e="${e.id}">${e.label}</button></td><td>${esc(e.name)}<div class="small muted">${KIND[e.kind] || e.kind}</div></td><td>${unknown(e.source) ? '<span style="color:var(--bad)">نامشخص</span>' : esc(e.source)}</td><td>${unknown(e.date) ? '<span style="color:var(--bad)">بدون تاریخ</span>' : fa(e.date)}</td><td>${statusPill(e)}</td><td>${e.synthetic ? '<span class="small muted">مصنوعی</span>' : '<span class="small">بارگذاری کاربر</span>'}</td></tr>`).join('');
  const tables = b.evidence.filter((e) => e.kind === 'table' && e.data.table);
  const checksOf = (e) => (b.runs.filter((r) => r.agent === 'بررسی عددی' && r.summary.startsWith(e.label)).slice(-1)[0] || { data: {} }).data.checks || [];
  return `<div class="grid split">
   <div class="stack">${dataIssuesPanel(b)}<div class="panel"><div class="panel-h"><h2>کتابخانه شواهد</h2><span class="small muted">فقط اسناد همین پروژه</span></div>${b.evidence.length ? `<div class="tbl-wrap"><table><tr><th>شناسه</th><th>فایل</th><th>منبع</th><th>تاریخ</th><th>وضعیت</th><th></th></tr>${rows}</table></div>` : '<div class="empty">هنوز سندی ثبت نشده است.</div>'}</div>
    ${tables.map((t) => { const ch = checksOf(t); return `<div class="panel"><div class="panel-h"><h3>بررسی عددی ${t.label} • ${esc(t.name)}</h3><span class="pill ${ch.every((c) => c.ok) ? 's-ok' : 's-bad'}">${fa(ch.filter((c) => c.ok).length)} از ${fa(ch.length)}</span></div>${spark(t.data.table)}<ul class="log">${ch.map((c) => `<li><span class="pill ${c.ok ? 's-ok' : 's-bad'}">${c.ok ? 'درست' : 'خطا'}</span> ${esc(c.label)}: <span class="small">${esc(c.detail)}</span></li>`).join('')}</ul></div>`; }).join('')}
    ${uploadForm()}</div>
   <div class="panel"><div class="panel-h"><h2>کفایت</h2>${pill(SUFF, suf.overall)}</div><ul class="log">${suf.items.map((i) => `<li><span class="pill ${st[i.st][1]}">${st[i.st][0]}</span> ${i.label}${i.req ? ' <span class="small muted">(الزامی)</span>' : ''}${i.detail ? `<div class="small muted">${i.detail}</div>` : ''}</li>`).join('')}</ul>
    ${suf.questions.length ? `<h3 style="margin-top:12px">پرسش‌های لازم</h3><ol class="small" style="padding-inline-start:18px">${suf.questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>` : ''}
    ${b.metrics.length ? `<details style="margin-top:12px"><summary class="small">معیارهای محاسبه‌شده با قاعده (${fa(b.metrics.length)})</summary><div class="d-body"><ul class="small" style="padding-inline-start:16px">${b.metrics.map((m) => `<li><span class="mono">${esc(m.id)}</span> = ${esc(m.text)}</li>`).join('')}</ul></div></details>` : ''}</div></div>`;
}
const refChips = (refs) => refs.map((r) => `<button class="chip" data-a="ev" data-e="${r.evidence}" data-q="${esc(r.excerpt)}" title="${esc(r.excerpt)}">${esc(r.label)}</button>`).join(' ');
const CHOICE = { recompute: 'بازسازی از تعداد × قیمت', exclude: 'کنار گذاشتن این ردیف‌ها', as_is: 'نگه داشتن رقم گزارش‌شده' };
function dataIssuesPanel(b) {
  const L = b.dataIssues || []; if (!L.length) return '';
  return L.map((d) => { const c = d.check; const dims = (x) => Object.values(x.dims || {}).join(' • ');
    return `<div class="panel stack" style="${d.resolution ? '' : 'border-color:var(--warn)'}" ${d.resolution ? '' : `data-k="dd-${d.ev}" data-hot`}><div class="panel-h"><div><span class="small muted">${esc(d.label)} • ${esc(d.name)}</span><h3>فروش با «تعداد × قیمت» نمی‌خواند</h3></div>${d.resolution ? '<span class="pill s-ok">تصمیم ثبت شد</span>' : '<span class="pill s-warn">تصمیم انسانی لازم</span>'}</div>
     <p class="small">در ${fa(c.rows - c.bad)} ردیف، فروش گزارش‌شده با «تعداد × قیمت پس از تخفیف» تا ${fa((Math.round(c.maxRounding * 10000) / 100).toString())}٪ می‌خواند (گرد کردن). در ${fa(c.bad)} ردیف نمی‌خواند${c.factor ? `؛ همه حدود <b>${fa(c.factor)} برابر</b>، که معمولاً یعنی واحد اشتباه ثبت شده` : ''}. سیستم این ردیف‌ها را خودش اصلاح نمی‌کند؛ تا تصمیم شما، هیچ عدد ریالی از این جدول ساخته نمی‌شود.</p>
     ${VZ.checkScatter(c)}
     <details><summary class="small">ردیف‌ها (${fa(c.bad)})</summary><div class="d-body tbl-wrap"><table class="small"><tr><th>ردیف</th><th>دوره</th><th>بخش</th><th class="num">گزارش‌شده</th><th class="num">تعداد × قیمت</th><th class="num">نسبت</th></tr>${c.sample.map((x) => `<tr><td class="num">${fa(x.line)}</td><td>${fa(x.period)}</td><td>${esc(dims(x))}</td><td class="num">${num(x.reported)}</td><td class="num">${num(x.computed)}</td><td class="num">${fa(x.ratio)}</td></tr>`).join('')}</table></div></details>
     ${d.resolution ? `<div class="note ok small">${esc(d.resolution.by)}: ${esc(CHOICE[d.resolution.choice])}${d.resolution.note ? ' • ' + esc(d.resolution.note) : ''}</div>` : `<form class="row" id="dd-${d.ev}" data-ev="${d.ev}"><input class="inp" id="dd-who-${d.ev}" placeholder="نام تصمیم‌گیر"><input class="inp" id="dd-note-${d.ev}" placeholder="توضیح (اختیاری)" style="flex:1;min-width:160px">${Object.entries(CHOICE).map(([k, l]) => `<button class="btn sm ${k === 'recompute' ? 'primary' : ''}" type="submit" data-choice="${k}">${l}</button>`).join('')}</form>`}</div>`; }).join('');
}
function changeRequestsPanel(b) {
  const L = b.changeRequests || []; if (!L.length) return '';
  return L.map((c) => `<div class="panel stack"><div class="panel-h"><div><span class="small muted">${esc(c.label)} • ${esc(c.source)} • ${fa(c.date)}</span><h3>درخواست تغییر ${esc(c.id)}</h3></div>${c.applied ? `<span class="pill s-ok">اعمال شد • بریف نسخه ${fa(c.applied.briefVersion)}</span>` : '<span class="pill s-warn">اعمال نشده</span>'}</div>
   <p>${esc(c.text)}</p>${c.note ? `<p class="small muted">${esc(c.note)}</p>` : ''}
   ${c.applied ? `<div class="small muted">توسط ${esc(c.applied.by)}${c.applied.matched ? '' : ' • مقدار فعلی با مقدار «از» نمی‌خواند؛ به‌عنوان تغییر فرض ثبت شد'}</div>` : !b.decision ? '<div class="note small">فقط پس از ثبت تصمیم نسخه اول اعمال می‌شود.</div>' : `<form class="row" id="cr-${c.ev}" data-ev="${c.ev}"><input class="inp" id="cr-who-${c.ev}" placeholder="نام اعمال‌کننده"><button class="btn primary" type="submit">اعمال روی بریف (${esc(FIELD_FA[c.field] || c.field || '')})</button><span class="small muted">خروجی‌های وابسته «نیازمند بازبینی» می‌شوند؛ چیزی خودکار بازنویسی نمی‌شود.</span></form>`}</div>`).join('');
}
function conflictsPanel(b) {
  if (!b.conflicts.length) return '';
  return `<div class="panel"><div class="panel-h"><h3>تعارض‌ها</h3><span class="small muted">سیستم بی‌صدا یکی را انتخاب نمی‌کند</span></div>${b.conflicts.map((c) => `<div class="stack small" style="padding:8px 0"><b>${esc(c.title)} • ${fa(c.period)}</b>
   ${c.values.map((v) => `<div class="row"><button class="chip" data-a="ev" data-e="${v.ev}" data-q="${esc(v.quote || '')}">${v.label}</button> ${num(v.value)}${esc(v.unit)} ${c.resolution && c.resolution.choice === v.ev && (c.resolution.value == null || c.resolution.value === v.value) ? '<span class="pill s-ok">انتخاب کاربر</span>' : ''}</div>`).join('')}
   ${c.resolution ? `<div class="muted">حل‌شده توسط ${esc(c.resolution.by)}: ${esc(c.resolution.note)}</div>` : `<div class="row">${c.values.map((v) => `<button class="btn sm" data-a="resolve" data-k="${esc(c.key)}" data-e="${v.ev}" data-v="${v.value}">معتبر: ${v.label}${c.values.filter((w) => w.label === v.label).length > 1 ? ' • ' + num(v.value) + esc(v.unit) : ''}</button>`).join('')}<button class="btn sm" data-a="resolve" data-k="${esc(c.key)}" data-e="limit">هر دو را محدودیت ذکر کن</button></div>`}</div>`).join('')}</div>`;
}
function tAnalysis(b) {
  if (!b.sufficiency.canAnalyze) return `<div class="empty">هنوز سند خواندنی‌ای نیست. با اولین فایل، تحلیل شروع می‌شود.</div>`;
  if (!b.findings.length) return `<div class="empty">هنوز تحلیلی اجرا نشده است.<div style="margin-top:10px">${runBtn('analyze', 'اجرای تحلیل', true)}</div></div>${conflictsPanel(b)}`;
  const n = b.notes.analysis || {}, F = b.findings, cnt = (c) => F.filter((f) => f.cat === c).length;
  const lastAn = b.runs.filter((r) => r.task === 'analyze').slice(-1)[0]; const rej = lastAn && lastAn.data && lastAn.data.rejected ? lastAn.data.rejected.length : 0;
  const used = {}; F.forEach((f) => f.refs.forEach((r) => { used[r.label] = (used[r.label] || 0) + 1; }));
  const srcs = Object.entries(used).sort((a, z) => z[1] - a[1]).slice(0, 8).map(([label, k]) => { const e = b.evidence.find((x) => x.label === label); return { label: e ? `${label} • ${(KIND[e.kind] || '').slice(0, 16)}` : label, n: k, title: e ? e.name : label }; });
  const crit = b.notes.critique, sev = { high: 0, medium: 0, low: 0 }; ((crit && crit.issues) || []).forEach((i) => { sev[i.severity] = (sev[i.severity] || 0) + 1; });
  const strip = `<div class="vz-strip" data-k="an-strip-${b.project.id}">
    <div class="vz-big"><b data-count="${F.length}">${fa(F.length)}</b><span>یافته پذیرفته‌شده</span></div>
    <div class="vz-cell"><span class="vz-eye">از چه جنسی</span>${VZ.stack([{ n: cnt('fact'), cls: 'k-fact', label: 'واقعیت' }, { n: cnt('insight'), cls: 'k-insight', label: 'بینش' }, { n: cnt('hypothesis'), cls: 'k-hyp', label: 'فرضیه' }])}</div>
    <div class="vz-big ${rej ? 'warn' : 'ok'}"><b data-count="${rej}">${rej ? fa(rej) : '✓'}</b><span>${rej ? 'جمله مدل در راستی‌آزمایی رد شد' : 'همه جمله‌ها از راستی‌آزمایی گذشتند'}</span></div>
    <div class="vz-big"><b>${fa(Object.keys(used).length)}<small> از ${fa(b.evidence.length)}</small></b><span>سند پشتوانه یافته‌هاست</span></div></div>`;
  const card = (f) => { const h = headline(f.text), more = f.text.length > h.length + 2;
    return `<article class="fcard fc-${f.cat}"><div class="fc-top">${basisChips(f.basis)}${f.calc ? '<span class="fc-calc" title="عددهای این یافته را کد حساب کرده، نه مدل">∑ عدد از کد</span>' : ''}${f.limit ? `<span class="fc-lim" title="${esc(f.limit)}">محدودیت دارد</span>` : ''}</div>
      <p class="fc-h">${esc(h)}</p><div class="fc-src">${refChips(f.refs)}</div>
      ${more || f.limit ? `<details><summary class="small">متن کامل${f.limit ? ' و محدودیت' : ''}</summary><div class="small fc-more">${more ? esc(f.text) : ''}${f.limit ? `<div class="muted">محدودیت: ${esc(f.limit)}</div>` : ''}</div></details>` : ''}</article>`; };
  const SUB = { fact: 'آنچه داده مستقیم نشان می‌دهد', insight: 'معنایی که از کنار هم گذاشتن واقعیت‌ها درمی‌آید', hypothesis: 'حدسی که هنوز باید آزموده شود' };
  const lane = (c) => { const L = F.filter((f) => f.cat === c); return `<section class="lane lane-${c}"><h3><i></i>${CAT[c]}‌ها <span class="muted">${fa(L.length)}</span></h3><p class="small muted">${SUB[c]}</p>${L.map(card).join('') || '<p class="small muted">موردی نیست</p>'}</section>`; };
  const tile = (title, arr, cls) => `<details class="vz-tile ${cls || ''}"><summary><b>${fa(arr.length)}</b><span>${title}</span></summary>${arr.length ? `<ul class="small">${arr.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}</details>`;
  return `${basisNote(n, true)}<div class="row" style="justify-content:space-between"><span class="small muted">آخرین تحلیل: ${faTime(n.t)} • ${MODE[(lastAn || {}).mode] || ''}</span><div class="row">${runBtn('analyze', 'اجرای دوباره تحلیل')}${runBtn('critique', 'نقد انسجام')}${liveBtn(b)}</div></div>
   ${conflictsPanel(b)}${strip}
   <div class="lanes">${lane('fact')}<div class="lanes-side">${lane('insight')}${lane('hypothesis')}</div></div>
   <div class="grid g3 an-bottom">
    ${srcs.length ? `<div class="panel viz"><div class="viz-h"><span class="viz-eye">سندهایی که تحلیل روی آن‌ها ایستاده</span></div>${VZ.bars(srcs)}<p class="small muted" style="margin:0">عدد = تعداد یافته‌هایی که به آن سند استناد می‌کنند</p></div>` : ''}
    ${crit ? `<div class="panel viz"><div class="viz-h"><span class="viz-eye">نقد انسجام</span><span class="small muted">${fa((crit.issues || []).length)} مورد</span></div>${VZ.stack([{ n: sev.high, cls: 'k-bad', label: 'جدی' }, { n: sev.medium, cls: 'k-warn', label: 'متوسط' }, { n: sev.low, cls: 'k-mute', label: 'کم' }])}<p class="small">${esc(headline(crit.overall || ''))}</p><details><summary class="small">موارد و پرسش‌ها</summary><ul class="small" style="padding-inline-start:18px">${(crit.issues || []).map((i) => `<li><span class="pill ${i.severity === 'high' ? 's-bad' : i.severity === 'medium' ? 's-warn' : 's-mute'}">${{ high: 'جدی', medium: 'متوسط', low: 'کم' }[i.severity]}</span> ${esc(i.text)}<div class="muted">پرسش: ${esc(i.question)}</div></li>`).join('')}</ul></details></div>` : ''}
    <div class="vz-tiles">${tile('فرضی که تحلیل روی آن بنا شده', n.assumptions || [])}${tile('پرسش باز برای تیم', n.open_questions || [], 'q')}${tile('داده‌ای که نبود', n.unavailable || [], 'miss')}</div>
   </div>`;
}
function tOptions(b) {
  if (!b.options.length) return `<div class="empty">گزینه‌ای ساخته نشده است.${b.findings.length ? `<div style="margin-top:10px">${runBtn('options', 'ساخت گزینه‌ها', true)}</div>` : ' ابتدا تحلیل اجرا شود.'}</div>`;
  const C = b.criteria || { list: [], scores: {} }; const d = b.decision;
  const sc = (o, c) => (C.scores[o.id] || {})[c.id] || 0;
  const score = (o) => C.list.reduce((a, c) => a + c.w * sc(o, c), 0); const maxS = C.list.reduce((a, c) => a + c.w * 5, 0) || 1;
  const anyScore = b.options.some((o) => score(o) > 0);
  const sel = (id, val, attrs) => `<select class="inp" ${attrs} id="${id}">${[0, 1, 2, 3, 4, 5].map((n) => `<option ${n === val ? 'selected' : ''} value="${n}">${n ? fa(n) : '—'}</option>`).join('')}</select>`;
  const matrix = `<details class="panel crit" ${anyScore ? 'open' : ''}><summary><div><h2>امتیاز شما به گزینه‌ها</h2><span class="small muted">وزن و امتیاز، قضاوت انسانی است و ذخیره می‌شود؛ جمع وزنی معیار اعتبار نیست</span></div></summary><div class="tbl-wrap"><table><tr><th>معیار</th><th>وزن</th>${b.options.map((o, i) => `<th>${fa(i + 1)}. ${esc(o.title)}</th>`).join('')}</tr>
   ${C.list.map((c) => `<tr><td>${esc(c.name)}</td><td>${sel('w-' + c.id, c.w, `data-a="w" data-c="${c.id}"`)}</td>${b.options.map((o) => `<td>${sel(`sc-${o.id}-${c.id}`, sc(o, c), `data-a="sc" data-o="${o.id}" data-c="${c.id}"`)}</td>`).join('')}</tr>`).join('')}
   <tr><td><b>جمع وزنی</b></td><td></td>${b.options.map((o) => `<td><div class="vz-score"><i style="--w:${(score(o) / maxS * 100).toFixed(1)}%"></i></div><b>${fa(score(o))}</b> <span class="small muted">از ${fa(maxS)}</span></td>`).join('')}</tr></table></div></details>`;
  const pulse = (o) => { const A = b.pulse && b.pulse.analysis; const po = A && !A.exploratory && A.options.find((x) => x.id === o.id); return po ? `<div class="row small"><span class="muted">نبض مشتری:</span><span>قصد خرید <b>${f2(po.dims.intent.mean)}</b></span><span>باورپذیری <b>${f2(po.dims.believe.mean)}</b></span><span>تمایز <b>${f2(po.dims.unique.mean)}</b></span>${A.lead.intent === o.id ? '<span class="pill s-ok">جلوتر در قصد خرید</span>' : ''}<button class="btn sm" data-a="tab" data-t="pulse">جزئیات</button></div>` : ''; };
  const test = (o) => { const x = ((b.experiments || {}).list || []).filter((e) => e.option === o.id && e.readout && e.readout.status === 'complete').slice(-1)[0]; return x ? `<div class="row small"><span class="muted">آزمون «${esc(x.name)}»:</span><span class="pill ${XV[x.readout.verdict][1]}">${XV[x.readout.verdict][0]} ${sgn(x.readout.primary.lift)}</span><button class="btn sm" data-a="tab" data-t="test">جزئیات</button></div>` : ''; };
  const list = (t, arr) => arr.length ? `<b>${t}</b><ul>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const cards = b.options.map((o, i) => `<div class="panel opt ocard ${d && d.option === o.id ? 'sel' : d ? 'dim' : ''}" id="opt-${o.id}"><div class="oc-h"><span class="oc-n">${fa(i + 1)}</span><h3>${esc(o.title)}</h3>${d && d.option === o.id ? '<span class="pill s-ok">انتخاب‌شده</span>' : ''}</div>
   <p class="oc-why">${esc(headline(o.rationale))}</p>
   ${VZ.optionProfile(b, o)}
   <div class="fc-src small"><span class="muted">مبتنی بر:</span> ${o.refs.map((r) => { const f = b.findings.find((x) => x.id === r); return f ? `<span class="cat cat-${f.cat}" title="${esc(f.text)}">${CAT[f.cat]} ${fa(r.replace('f', ''))}</span>` : ''; }).join(' ')}</div>
   ${pulse(o)}${test(o)}
   <details><summary class="small">جزئیات: مزایا، محدودیت، ریسک، داده لازم</summary><div class="d-body small">${list('مزایا', o.pros)}${list('محدودیت‌ها', o.cons)}${list('ریسک', o.risks)}${list('داده لازم', o.need)}<p class="muted">${esc(o.rationale)}</p></div></details>
   ${o.out.canvas ? `<details><summary class="small">بوم جایگاه‌یابی (دانفورد)</summary><div class="d-body"><dl class="kv small"><dt>جایگزین‌های رقابتی</dt><dd>${esc(o.out.canvas.alternatives)}</dd><dt>ویژگی‌های متمایز</dt><dd>${esc(o.out.canvas.attributes)}</dd><dt>ارزش برای مشتری</dt><dd>${esc(o.out.canvas.value)}</dd><dt>مشتری مناسب</dt><dd>${esc(o.out.canvas.customers)}</dd><dt>دسته بازار</dt><dd>${esc(o.out.canvas.category)}</dd></dl></div></details>` : ''}
   ${(o.rtb || []).length ? `<details><summary class="small">دلایل باورپذیری، آزمون و شاخص پایش</summary><div class="d-body small">${list('دلایل باورپذیری', o.rtb)}${list('آزمون پیش از تعهد', o.validation || [])}${(o.indicators || []).length ? `<b>شاخص‌های پایش پیشنهادی</b><ul>${o.indicators.map((x) => { const m = b.metrics.find((y) => y.id === x.metric); return `<li>${esc(m ? m.label : x.metric)} ${x.direction === 'up' ? '↑' : '↓'}${m ? ' • اکنون ' + esc(m.text) : ''}</li>`; }).join('')}</ul>` : ''}</div></details>` : ''}
   <details><summary class="small">پیش‌نمایش جایگاه‌یابی</summary><div class="d-body small">${esc(o.out.pos)}</div></details>
   ${isMgr() || ME.noAuth ? `<button class="btn ${d && d.option === o.id ? '' : 'primary'}" data-a="pick" data-o="${o.id}">${d && d.option === o.id ? 'تصمیم دوباره' : 'انتخاب این گزینه'}</button>` : '<div class="small muted">انتخاب گزینه و ثبت تصمیم با مدیر برند است.</div>'}</div>`).join('');
  return `<div class="grid opt-top"><div class="panel viz"><div class="viz-h"><span class="viz-eye">نقشه گزینه‌ها</span><span class="small muted">روی هر دایره بزنید</span></div>${VZ.optionMap(b)}</div>
    <div class="panel viz"><div class="viz-h"><span class="viz-eye">در یک نگاه</span></div><ol class="oglance">${b.options.map((o, i) => `<li class="${d && d.option === o.id ? 'sel' : ''}" data-a="optjump" data-o="${o.id}" role="button" tabindex="0"><span class="oc-n">${fa(i + 1)}</span><div><b>${esc(o.title)}</b><span class="small muted">${fa(o.refs.length)} یافته پشتوانه • ${fa(o.risks.length)} ریسک • ${fa(o.need.length)} داده لازم</span>${anyScore ? `<div class="vz-score"><i style="--w:${(score(o) / maxS * 100).toFixed(1)}%"></i></div>` : ''}</div></li>`).join('')}</ol>
    <p class="small muted" style="margin:0">${d ? `تصمیم ثبت شده: «${esc((b.options.find((x) => x.id === d.option) || d).title)}»` : 'انتخاب گزینه با مدیر برند است.'}</p></div></div>
   ${answerPanel(b, 'coverage')}
   <div class="grid g3">${cards}</div>${matrix}`;
}
// the decision at a glance: what was chosen, why, what could go wrong, when it is looked at again
function decisionHero(b, compact) {
  const d = b.decision; if (!d) return '';
  const oo = b.options.find((x) => x.id === d.option) || { title: d.title, refs: [], risks: [], cons: [], out: {} };
  const why = oo.refs.map((r) => b.findings.find((x) => x.id === r)).filter(Boolean);
  const left = d.review_date ? VZ.daysTo(d.review_date) : null;
  const outs = b.outputs, cnt = (s) => outs.filter((x) => x.status === s).length;
  const mon = b.monitor || [], mv = (s) => mon.filter((m) => m.status === s).length;
  return `<section class="panel dhero" data-k="dhero-${b.project.id}">
   <div class="dh-main"><span class="viz-eye">تصمیم ثبت‌شده • ${esc(d.by)} • ${faTime(d.t)}</span><h2>${esc(oo.title)}</h2>
    ${oo.out && oo.out.pos && !compact ? `<p class="dh-pos">${esc(headline(oo.out.pos))}</p>` : ''}
    <div class="dh-cols"><div><span class="vz-eye">چرا</span><ul>${why.slice(0, compact ? 2 : 3).map((f) => `<li><span class="cat cat-${f.cat}">${CAT[f.cat]}</span> ${esc(headline(f.text))}</li>`).join('')}</ul></div>
     <div><span class="vz-eye">مراقب باشید</span><ul>${oo.risks.concat(oo.cons).slice(0, compact ? 2 : 3).map((x) => `<li class="dh-risk">${esc(headline(x))}</li>`).join('')}</ul></div></div></div>
   <div class="dh-stats">
    <div class="dh-clock ${left === null ? '' : left < 0 ? 'late' : left <= 14 ? 'soon' : ''}"><b>${left === null ? '—' : fa(Math.abs(left))}</b><span>${left === null ? 'تاریخ بازبینی ثبت نشده' : left < 0 ? 'روز از تاریخ بازبینی گذشته' : left === 0 ? 'بازبینی امروز است' : 'روز تا بازبینی'}</span>${d.owner ? `<em>مسئول: ${esc(d.owner)}</em>` : ''}</div>
    ${outs.length ? `<div><span class="vz-eye">خروجی‌ها</span>${VZ.stack([{ n: cnt('approved'), cls: 'k-ok', label: 'تأییدشده' }, { n: cnt('in_review'), cls: 'k-info', label: 'در بازبینی' }, { n: cnt('draft') + cnt('rejected'), cls: 'k-mute', label: 'پیش‌نویس یا رد' }, { n: cnt('needs_review'), cls: 'k-bad', label: 'نیازمند بازبینی' }].filter((s) => s.n))}</div>` : ''}
    ${mon.length ? `<div><span class="vz-eye">پایش شاخص‌ها</span>${VZ.stack([{ n: mv('better'), cls: 'k-ok', label: 'بهتر' }, { n: mv('worse'), cls: 'k-bad', label: 'بدتر' }, { n: mv('unchanged'), cls: 'k-mute', label: 'بی‌داده تازه' }, { n: mv('missing'), cls: 'k-warn', label: 'غایب' }].filter((s) => s.n))}</div>` : ''}
   </div></section>`;
}
// «پاسخ دیدراه»: the answer to the brief. Diagnosis, every problem the findings show with an action, whether
// the chosen option covers it, a six-month timeline, the success check and what not to do. A problem that no
// option covers stays on the page as a separate decision; nothing here is new analysis, only verified output.
const SEVF = { high: ['زیاد', 'k-bad'], medium: ['متوسط', 'k-warn'], low: ['کم', 'k-mute'] };
function monthsOf(s) {
  const t = String(s || '').replace(/[۰-۹]/g, (x) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(x)); const W = { اول: 1, دوم: 2, سوم: 3, چهارم: 4, پنجم: 5, ششم: 6 };
  let m = t.match(/ماه\s*(\d+)(?:\s*(?:تا|-|–)\s*(\d+))?/); if (m) return [+m[1], +(m[2] || m[1])];
  m = t.match(/ماه\s*(اول|دوم|سوم|چهارم|پنجم|ششم)/); return m ? [W[m[1]], W[m[1]]] : null;
}
function answerPanel(b, mode) {
  const A = b.notes.answer; if (!A || !(A.problems || []).length) return '';
  const d = b.decision, sel = d && d.option; const T = Object.fromEntries(b.options.map((o) => [o.id, o.title])); const M = Object.fromEntries(b.metrics.map((m) => [m.id, m]));
  const fnum = (id) => fa(String(id).replace('f', ''));
  if (mode === 'coverage') { // options tab: which option answers which problem, before anyone decides
    return `<div class="panel viz ans-cov"><div class="viz-h"><span class="viz-eye">کدام گزینه کدام مسئله را حل می‌کند</span><span class="small muted">از پاسخ دیدراه • ${fa(A.problems.length)} مسئله</span></div>
     <div class="tbl-wrap"><table class="cov"><tr><th>مسئله</th>${b.options.map((o, i) => `<th title="${esc(o.title)}">${fa(i + 1)}. ${esc(o.title)}</th>`).join('')}</tr>
     ${A.problems.map((p) => `<tr><td><i class="sev ${SEVF[p.severity][1]}" title="اهمیت ${SEVF[p.severity][0]}"></i>${esc(headline(p.title))}</td>${b.options.map((o) => `<td>${p.covered_by.includes(o.id) ? '<span class="cv yes" aria-label="حل می‌کند">●</span>' : '<span class="cv no" aria-label="حل نمی‌کند">·</span>'}</td>`).join('')}</tr>`).join('')}
     <tr class="cov-sum"><td><b>پوشش</b></td>${b.options.map((o) => { const n = A.problems.filter((p) => p.covered_by.includes(o.id)).length; return `<td><b>${fa(n)}</b> <span class="small muted">از ${fa(A.problems.length)}</span></td>`; }).join('')}</tr></table></div>
     ${A.problems.some((p) => !p.covered_by.length) ? `<p class="small" style="margin:8px 0 0"><span class="pill s-warn">${fa(A.problems.filter((p) => !p.covered_by.length).length)} مسئله</span> را هیچ گزینه‌ای حل نمی‌کند و هر انتخابی باشد، تصمیم جدا می‌خواهد.</p>` : ''}</div>`;
  }
  const nCov = sel ? A.problems.filter((p) => p.covered_by.includes(sel)).length : 0, nOpen = A.problems.filter((p) => !p.covered_by.length).length;
  const badge = (p) => sel && p.covered_by.includes(sel) ? '<span class="pill s-ok">✓ گزینه منتخب حل می‌کند</span>' : !p.covered_by.length ? '<span class="pill s-warn">هیچ گزینه‌ای؛ تصمیم جدا</span>' : `<span class="pill s-mute">فقط ${p.covered_by.map((x) => '«' + esc(T[x]) + '»').join('، ')}</span>`;
  const kpi = (p) => { const k = M[p.kpi], g = M[p.target_metric]; if (!k) return ''; const per = (m) => esc(String(m.label).split('، ').pop());
    if (!g) return `<div class="ans-kpi"><span class="muted">شاخص:</span> ${esc(String(k.label).split('،')[0])} <b>${esc(k.text)}</b></div>`;
    const lo = Math.min(k.value, g.value), hi = Math.max(k.value, g.value), pad = (hi - lo) * 0.35 || 1, x = (v) => ((v - lo + pad) / (hi - lo + 2 * pad) * 100).toFixed(1);
    return `<div class="ans-kpi"><span class="muted">${esc(String(k.label).split('،')[0])}</span><div class="vz-db flat" role="img" aria-label="اکنون ${esc(k.text)}، هدف ${esc(g.text)}"><span class="vz-db-line" style="--a:${Math.min(x(k.value), x(g.value))}%;--b:${Math.max(x(k.value), x(g.value))}%"></span><i class="now" style="--x:${x(k.value)}%"></i><i class="goal" style="--x:${x(g.value)}%"></i></div>
      <div class="vz-db-l small"><span><i class="now"></i>اکنون <b>${esc(k.text)}</b></span><span><i class="goal"></i>هدف <b>${esc(g.text)}</b> <span class="muted">(سطح ${per(g)})</span></span></div></div>`; };
  const oo = sel && b.options.find((o) => o.id === sel);
  const rows = [...(oo ? (oo.out.plan || []).map((r) => ({ t: r.action, who: r.owner, when: r.when, k: 'plan' })) : []),
    ...A.problems.filter((p) => !sel || !p.covered_by.includes(sel)).map((p) => ({ t: headline(p.action), who: p.owner, when: p.when, k: p.covered_by.length ? 'other' : 'open' }))];
  const tl = rows.map((r) => ({ ...r, m: monthsOf(r.when) })); const on = tl.filter((r) => r.m), off = tl.filter((r) => !r.m);
  const timeline = on.length ? `<div class="tl" role="list">${[1, 2, 3, 4, 5, 6].map((m) => `<span class="tl-m" style="grid-column:${m + 1}">ماه ${fa(m)}</span>`).join('')}
     ${on.map((r, i) => `<div class="tl-r" role="listitem"><span class="tl-t" style="grid-row:${i + 2}">${esc(r.t)}<small>${esc(r.who)}</small></span><span class="tl-b tl-${r.k}" style="grid-row:${i + 2};grid-column:${Math.min(r.m[0], 6) + 1} / ${Math.min(r.m[1], 6) + 2}" title="${esc(r.when)}"></span></div>`).join('')}</div>
     <div class="row small tl-leg"><span><i class="tl-plan"></i>برنامه گزینه منتخب</span><span><i class="tl-open"></i>مسئله بی‌پوشش: تصمیم جدا</span>${tl.some((r) => r.k === 'other') ? '<span><i class="tl-other"></i>از گزینه‌های دیگر</span>' : ''}</div>
     ${off.length ? `<ul class="small">${off.map((r) => `<li>${esc(r.t)} <span class="muted">• ${esc(r.who)} • ${esc(r.when)}</span></li>`).join('')}</ul>` : ''}` : '';
  const last = (b.runs || []).filter((r) => r.task === 'synthesize').slice(-1)[0];
  return `<section class="panel ans" id="answer">
   <div class="ans-h"><span class="viz-eye">پاسخ دیدراه • جمع‌بند${last ? ' • ' + (MODE[last.mode] || '') : ''}</span>
    <h2>${esc(A.diagnosis)}</h2>
    <div class="ans-sum">${VZ.stack([{ n: nCov, cls: 'k-ok', label: 'با گزینه منتخب حل می‌شود' }, { n: A.problems.length - nCov - nOpen, cls: 'k-mute', label: sel ? 'با گزینه‌های دیگر' : 'گزینه‌ها پوشش می‌دهند' }, { n: nOpen, cls: 'k-warn', label: 'هیچ گزینه‌ای؛ تصمیم جدا' }].filter((x) => x.n))}</div>
    ${b.answerStale ? `<div class="note small">یافته‌ها یا گزینه‌ها بعد از این پاسخ عوض شده‌اند. ${runBtn('synthesize', 'ساخت دوباره پاسخ')}</div>` : ''}</div>
   <ol class="ans-list">${A.problems.map((p) => `<li class="ans-p sev-${p.severity}"><div class="ans-l"><i class="sev ${SEVF[p.severity][1]}"></i><span class="small muted">اهمیت ${SEVF[p.severity][0]}</span></div>
     <div class="ans-b"><h4>${esc(p.title)}</h4><p class="ans-do"><b>اقدام:</b> ${esc(p.action)}</p>
      <div class="row small"><span class="muted">مسئول:</span> ${esc(p.owner) || '—'} <span class="muted">• زمان:</span> ${esc(p.when) || '—'} ${badge(p)}</div>
      ${kpi(p)}
      <div class="fc-src small"><span class="muted">مبتنی بر:</span> ${p.refs.map((r) => { const f = b.findings.find((x) => x.id === r); return f ? `<span class="cat cat-${f.cat}" title="${esc(f.text)}">${CAT[f.cat]} ${fnum(r)}</span>` : ''; }).join(' ')}</div></div></li>`).join('')}</ol>
   ${timeline ? `<div class="ans-sec"><h3>شش ماه اول</h3>${timeline}</div>` : ''}
   <div class="grid g2 ans-foot">
    ${(A.avoid || []).length ? `<div class="ans-sec"><h3>چه نکنیم</h3><ul class="ans-avoid">${A.avoid.map((x) => `<li>${esc(x.text)}</li>`).join('')}</ul></div>` : '<div></div>'}
    <div class="ans-sec"><h3>از کجا بفهمیم جواب داد</h3><p class="small">${d && d.review_date ? `در تاریخ بازبینی <b>${fa(d.review_date)}</b> شاخص‌ها با هدف مقایسه می‌شوند.` : 'پس از ثبت تصمیم، تاریخ بازبینی معیار سنجش است.'} ${A.fallback && T[A.fallback] ? `اگر به هدف نرسیدند، گزینه <b>«${esc(T[A.fallback])}»</b> دوباره بررسی شود.` : ''}</p>
     <p class="small muted">پایش است نه اثبات علّی؛ اثر فصل و رقبا کنترل نشده است.</p></div></div>
  </section>`;
}

// one line of each output's own content, so the board shows what is being approved, not only its title
function snipOf(b, x) { const o = b.options.find((y) => y.id === x.option); if (!o || !o.out) return '';
  const v = { positioning: o.out.pos, architecture: o.out.arch, messaging: o.out.msg, visual: o.out.vis, plan: (o.out.plan || []).map((r) => r.action).slice(0, 2).join('؛ ') }[x.key] || '';
  const h = headline(v); return h.length > 150 ? h.slice(0, 148) + '…' : h; }
const LANES = [['draft', 'پیش‌نویس', ['draft', 'rejected']], ['in_review', 'در بازبینی', ['in_review']], ['approved', 'تأییدشده', ['approved']], ['needs_review', 'نیازمند بازبینی', ['needs_review']]];
function outputsBoard(b) {
  const outs = b.outputs; if (!outs.length) return '';
  const act = (x) => `${(x.status === 'draft' || x.status === 'needs_review') && !isMgr() ? `<button class="btn sm" data-a="st" data-id="${x.id}" data-to="in_review">ارسال برای بازبینی</button>` : ''}
    ${x.status === 'in_review' ? (isMgr() || ME.noAuth ? `<button class="btn sm primary" data-a="st" data-id="${x.id}" data-to="approved">تأیید</button><button class="btn sm danger" data-a="st" data-id="${x.id}" data-to="rejected">رد</button>` : '<span class="small muted">منتظر تأیید مدیر برند</span>') : ''}
    ${x.status === 'rejected' ? `<button class="btn sm" data-a="st" data-id="${x.id}" data-to="draft">بازگشت به پیش‌نویس</button>` : ''}`;
  const card = (x) => `<article class="kcard ks-${x.status}"><div class="row" style="justify-content:space-between"><b>${esc(x.title)}</b><span class="small muted num">v${fa(x.version)}</span></div>
    <div class="row small">${pill(APPROVAL, x.status)}${x.basis && x.basis.missing && x.basis.missing.length ? `<span class="muted">بر پایه ${fa(x.basis.completeness)}٪ داده</span>` : ''}</div>
    ${snipOf(b, x) ? `<p class="kc-snip">${esc(snipOf(b, x))}</p>` : ''}
    ${x.status === 'needs_review' ? `<div class="small muted">بریف نسخه ${fa(x.flaggedBy)} آن را تحت تأثیر قرار داد</div>` : ''}
    ${x.approvedBy ? `<div class="small muted">${esc(x.approvedBy)}</div>` : ''}<div class="row">${act(x)}</div></article>`;
  const lanes = LANES.filter(([k]) => k !== 'needs_review' || outs.some((x) => x.status === 'needs_review'));
  return `<div class="panel stack"><div class="panel-h"><div><h3>خروجی‌ها و اقدام بازبین</h3><span class="small muted">هر خروجی فقط با نام یک انسان تأیید می‌شود</span></div><div class="row"><label class="f" style="min-width:200px">نام بازبین (برای تأیید یا رد)<input id="rev-name" value="${esc(ui.reviewer)}" placeholder="مثلاً مدیرعامل"></label><button class="btn" data-a="export">خروجی HTML</button></div></div>
   <div class="kanban n${lanes.length}">${lanes.map(([k, l, ss]) => { const L = outs.filter((x) => ss.includes(x.status)); return `<section class="klane kl-${k}"><h4><i></i>${l} <span class="muted">${fa(L.length)}</span></h4>${L.map(card).join('') || '<p class="small muted kempty">—</p>'}</section>`; }).join('')}</div></div>`;
}
function tReport(b) {
  const d = b.decision;
  if (!d) return `<div class="empty">هنوز تصمیمی ثبت نشده است. گزارش فقط از تصمیم انسانی ثبت‌شده ساخته می‌شود.<div style="margin-top:10px"><button class="btn primary" data-a="tab" data-t="options">رفتن به گزینه‌ها</button></div></div>`;
  const outs = b.outputs; const oo = b.options.find((x) => x.id === (outs[0] || d).option) || b.options.find((x) => x.id === d.option);
  const nr = outs.filter((x) => x.status === 'needs_review'); const used = outs[0] ? outs[0].briefVersion : d.briefVersion;
  return `${nr.length ? `<div class="note bad"><b>${fa(nr.length)} خروجی نیازمند بازبینی است</b> چون بریف از نسخه ${fa(used)} به ${fa(b.brief.version)} تغییر کرد. محتوای قبلی دست‌نخورده نگه داشته شده است. <button class="btn sm" data-a="regen">ساخت پیش‌نویس تازه از بریف نسخه ${fa(b.brief.version)}</button></div>` : ''}
  ${b.sufficiency.openConflicts ? `<div class="note">تعارض باز در شواهد مانع تأیید است. <button class="btn sm" data-a="tab" data-t="analysis">حل تعارض</button></div>` : ''}
  ${decisionHero(b)}
  ${answerPanel(b)}
  ${outputsBoard(b)}
  ${monitorPanel(b)}${changeRequestsPanel(b)}
  <details class="panel"><summary><b>تصمیم کامل: دلایل، ریسک‌ها و رأی انسانی</b> <span class="small muted">نمای مدیرعامل • نسخه ${fa(outs[0] ? outs[0].version : 1)} • از بریف نسخه ${fa(used)}</span></summary><div class="d-body stack">
   <p style="font-size:1.05rem">${esc(oo.out.pos)}</p>
   <div class="grid g3"><div><div class="small muted">چرا</div><ul class="small" style="padding-inline-start:18px">${oo.refs.map((r) => { const f = b.findings.find((x) => x.id === r); return f ? `<li>${esc(f.text)} ${refChips(f.refs)}</li>` : ''; }).join('')}</ul></div>
    <div><div class="small muted">ریسک و محدودیت</div><ul class="small" style="padding-inline-start:18px">${oo.risks.concat(oo.cons).map((x) => `<li>${esc(x)}</li>`).join('')}${b.conflicts.map((c) => `<li>${esc(c.title)} ${fa(c.period)}: ${c.resolution ? (c.resolution.choice === 'limit' ? 'هر دو منبع به‌عنوان محدودیت' : 'منبع منتخب: ' + esc(c.resolution.label)) : '<b style="color:var(--bad)">حل‌نشده</b>'}</li>`).join('')}</ul></div>
    <div><div class="small muted">تصمیم انسانی</div><p class="small">${esc(d.by)} • ${faTime(d.t)}</p><p class="small">«${esc(d.rationale)}»</p>${d.owner ? `<p class="small"><span class="muted">مسئول اجرا:</span> ${esc(d.owner)}</p>` : ''}${d.review_date ? `<p class="small"><span class="muted">بازبینی:</span> ${fa(d.review_date)}</p>` : ''}${d.dissent ? `<p class="small"><span class="muted">نظر مخالف:</span> ${esc(d.dissent)}</p>` : ''}${(d.rejected || []).length ? `<p class="small"><span class="muted">ردشده:</span> ${d.rejected.map((x) => esc(x.title)).join('، ')}</p>` : ''}</div></div></div></details>
  <details id="full"><summary>جزئیات کامل گزارش (۹ بخش)</summary><div class="d-body report-view" id="fullreport"><span class="spin"></span></div></details>
  <div class="panel stack"><div class="panel-h"><h3>نظرهای بازبین</h3><span class="small muted">در پایگاه داده ذخیره می‌شوند</span></div>
   ${b.comments.length ? `<ul class="log">${b.comments.map((c) => `<li><b>${esc(c.author)}</b> <span class="small muted">${faTime(c.t)}</span><br>${esc(c.text)}</li>`).join('')}</ul>` : '<p class="small muted">هنوز نظری ثبت نشده است.</p>'}
   <form id="cmform" class="grid" style="grid-template-columns:minmax(0,1fr) minmax(0,3fr) auto;align-items:end"><label class="f">نام<input id="cm-who" value="${esc(ui.reviewer || 'بازبین')}"></label><label class="f">نظر<input id="cm-text" placeholder="مثلاً ادعای خلوص با گزارش آزمون پشتیبانی شود"></label><button class="btn" type="submit">ثبت نظر</button></form></div>`;
}
function tHistory(b) {
  const nr = b.outputs.filter((o) => o.status === 'needs_review');
  return `<div class="grid g2"><div class="panel"><div class="panel-h"><h2>تغییرات ورودی</h2><span class="small muted">چه، چرا، چه چیزی متأثر شد</span></div>
   ${b.changes.length ? b.changes.slice().reverse().map((c) => `<div class="stack small" style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="row"><b>${c.fields.map((k) => FIELD_FA[k]).join('، ')}</b> <span class="muted">بریف ${fa(c.from)} ← ${fa(c.to)} • ${esc(c.who)} • ${faTime(c.t)}</span></div>${c.fields.map((k) => `<div><span class="muted">قبل:</span> ${esc(c.before[k]) || '—'}</div><div><span class="muted">بعد:</span> ${esc(c.after[k])}</div>`).join('')}<div><span class="muted">دلیل:</span> ${esc(c.reason)}</div><div><span class="muted">خروجی‌های وابسته:</span> ${c.affected.join('، ') || 'هیچ'}</div><div><span class="muted">پرچم‌خورده:</span> ${c.flagged.join('، ') || 'هیچ (خروجی‌ای وجود نداشت)'}</div></div>`).join('') : '<p class="small muted">هنوز تغییری ثبت نشده است. در برگه بریف، مخاطب را تغییر دهید تا اثر آن را ببینید.</p>'}
   ${nr.length ? `<div class="note bad" style="margin-top:10px">نیازمند بازبینی اکنون: ${nr.map((o) => esc(o.title)).join('، ')}</div>` : ''}</div>
   <div class="panel"><h2>دفتر رویدادها</h2><ul class="log" style="margin-top:8px">${b.audit.slice().reverse().map((a) => `<li class="small"><b>${esc(a.who)}</b> <span class="muted">${faTime(a.t)}</span><br>${esc(a.what)}</li>`).join('')}</ul></div></div>`;
}

/* ---------- decision monitor ---------- */
function datePlus(days) { // ISO date, Gregorian; the app also accepts Solar Hijri dates typed by the user
  const d = new Date(Date.now() + days * 864e5); return d.toISOString().slice(0, 10);
}
const MON = { better: ['بهتر شده', 's-ok'], worse: ['بدتر شده', 's-bad'], unchanged: ['هنوز داده جدید نیامده', 's-mute'], missing: ['شاخص در داده فعلی نیست', 's-warn'] };
function monitorPanel(b) {
  if (!b.monitor || !b.monitor.length) return '';
  const d = b.decision; const moved = b.monitor.filter((m) => m.status === 'better' || m.status === 'worse').length;
  return `<div class="panel stack mon"><div class="panel-h"><div><h3>پایش تصمیم</h3><span class="small muted">مقدار شاخص‌ها هنگام تصمیم در برابر آخرین پاسخ‌های عملیاتی${d.review_date ? ' • بازبینی ' + fa(d.review_date) : ''}${d.owner ? ' • مسئول: ' + esc(d.owner) : ''}</span></div><span class="pill ${moved ? 's-info' : 's-mute'}">${moved ? fa(moved) + ' شاخص تغییر کرده' : 'بدون داده جدید'}</span></div>
   <div class="mon-grid">${b.monitor.map((m) => `<div class="mon-i"><div class="row" style="justify-content:space-between"><b class="small">${esc(m.label)}</b>${pill(MON, m.status)}</div><span class="small muted">جهت مطلوب: ${m.direction === 'up' ? '↑ افزایش' : '↓ کاهش'}</span>${VZ.dumbbell(m)}</div>`).join('')}</div>
   <details><summary class="small">جدول عددها</summary><div class="d-body tbl-wrap"><table><tr><th>شاخص</th><th>جهت مطلوب</th><th class="num">هنگام تصمیم</th><th class="num">اکنون</th><th>وضعیت</th></tr>${b.monitor.map((m) => `<tr><td>${esc(m.label)}</td><td>${m.direction === 'up' ? '↑ افزایش' : '↓ کاهش'}</td><td class="num">${esc(m.text)}</td><td class="num">${esc(m.nowText || '—')}</td><td>${pill(MON, m.status)}</td></tr>`).join('')}</table></div></details>
   <p class="small muted">این پایش است، نه اثبات علّی: مقایسه شش‌ماهه اثر فصل، رقبا و تغییر توزیع را کنترل نمی‌کند. با رسیدن فاکتورهای جدید به‌روز می‌شود.</p></div>`;
}

/* ---------- ask the data (named runs) ---------- */
const STAGE_FA = { sources: 'ورودی‌ها', run: 'پرس‌وجو', shape: 'وارسی ساختار', quantify: 'محاسبه اثر', governance: 'مجوز انتشار', scope: 'پرسش‌های تعریف‌شده' };
const CONF = { high: ['اطمینان زیاد', 's-ok'], medium: ['اطمینان متوسط', 's-warn'], low: ['اطمینان کم', 's-bad'] };
const ROUTER = { battery: 'اجرای استاندارد', keyword: 'مسیریاب واژه‌محور', model: 'مسیریاب مدل', 'closed-list': 'انتخاب از فهرست' };
const SKU_FA = { golab: 'گلاب دوآتیشه', nana: 'عرق نعناع', bid: 'عرق بیدمشک', 'black-tea': 'چای سیاه' };
function tAsk(b) {
  const op = b.operational || { skus: [], promos: [] };
  if (!op.skus.length) return `<div class="empty">برای این پروژه داده فاکتور ثبت نشده است. فایل فاکتور (CSV با ستون‌های invoice_id، date، sku، qty و قیمت با واحد پول) را در برگه شواهد بارگذاری کنید.</div>`;
  const fam = b.families || {};
  const param = (id) => id === 'trend' ? `<select class="inp" id="fp-trend"><option value="">همه کالاها</option>${op.skus.map((k) => `<option value="${esc(k)}">${esc(SKU_FA[k] || k)}</option>`).join('')}</select>` : id === 'promo' ? `<select class="inp" id="fp-promo"><option value="">همه پروموشن‌ها</option>${op.promos.map((p) => `<option value="${esc(p.promo_id)}">${esc(p.promo_id)} • ${esc(p.name)}</option>`).join('')}</select>` : '';
  const runs = (b.namedRuns || []);
  return `<div class="panel stack"><div class="panel-h"><div><h2>پرسش از داده</h2><p class="small muted">پنج دسته پرسش تعریف‌شده، هرکدام یک قالب SQL آزموده. هر پاسخ از پنج گام می‌گذرد: ورودی‌ها ← پرس‌وجو ← وارسی ساختار ← محاسبه اثر ← مجوز انتشار. اگر گامی رد شود، پاسخ منتشر نمی‌شود و دلیلش ثبت می‌شود.</p></div></div>
   <div class="grid g3">${Object.entries(fam).map(([id, f]) => `<div class="node stack" style="gap:6px"><b>${esc(f.title)}</b><span class="small muted">${f.examples.map(esc).join(' • ')}</span><div class="row">${param(id)}<button class="btn sm primary" data-a="named" data-f="${id}">اجرا</button></div></div>`).join('')}</div>
   <form id="askform" class="row"><input class="inp" id="ask-q" style="flex:1;min-width:220px" placeholder="پرسش خود را بنویسید؛ مثلاً «کدام پروموشن واقعاً جواب داد؟»"><button class="btn primary" type="submit">بپرس</button></form>
   <span class="small muted">پرسش آزاد به یکی از پنج دسته نگاشت می‌شود (${b.llm.mode === 'anthropic' ? 'با مدل' : 'با قاعده واژه‌محور'}). پرسشی که در این دسته‌ها نیست، پاسخ حدسی نمی‌گیرد.</span></div>
   <div class="stack answers">${runs.map(answerCard).join('') || '<div class="empty">هنوز پرسشی اجرا نشده است.</div>'}</div>`;
}
function answerBody(r, compact) {
  const a = r.data.answer; if (!a) return '';
  const refBtn = (ref) => String(ref || '').split('،').map((x) => x.trim()).filter(Boolean).map((x) => { const e = B.evidence.find((y) => y.label === x); return e ? `<button class="chip" data-a="ev" data-e="${e.id}">${x}</button>` : /^nr_/.test(x) ? '' : `<span class="mono small">${esc(x)}</span>`; }).join(' ');
  return `<p style="font-size:1.08rem;font-weight:700">${esc(a.claim)}</p>
   <div class="grid ${compact ? 'g2' : 'g3'}">
    <div><div class="small muted">شواهد</div><ul class="small" style="padding-inline-start:18px;margin:4px 0">${a.evidence.slice(0, compact ? 4 : 12).map((e) => `<li>${esc(e.label)}: <b>${esc(e.value)}</b> ${refBtn(e.ref)}</li>`).join('')}</ul></div>
    <div class="stack" style="gap:6px"><div><span class="pill ${CONF[a.confidence.level][1]}">${CONF[a.confidence.level][0]}</span></div><ul class="small muted" style="padding-inline-start:18px;margin:0">${a.confidence.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
     <div><div class="small muted">اقدام پیشنهادی</div><p class="small">${esc(a.action)}</p></div></div>
    ${compact ? '' : `<div class="stack" style="gap:6px"><div><div class="small muted">ریسک</div><p class="small">${esc(a.risk)}</p></div><div><div class="small muted">داده ناموجود</div><ul class="small" style="padding-inline-start:18px;margin:0">${a.data_gap.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>`}
   </div>${compact ? '' : chart(r.data.series)}`;
}
function answerCard(r) {
  const d = r.data; const pub = r.status === 'published';
  const stages = (d.stages || []).map((s) => `<li><span class="pill ${s.ok ? 's-ok' : 's-bad'}">${STAGE_FA[s.key] || s.key}</span> <span class="small">${esc(s.detail)}</span>${s.checks ? `<ul class="small muted" style="margin:4px 0;padding-inline-start:18px">${s.checks.map((c) => `<li>${c.ok ? '✓' : '✗'} <span class="mono">${esc(c.id)}</span> ${esc(c.detail)}</li>`).join('')}</ul>` : ''}</li>`).join('');
  const sql = (d.templates || []).map((t) => `<div class="small"><span class="mono">${esc(t.name)}</span> • ${fa(t.rowCount)} ردیف • پارامترها: <span class="mono">${esc(JSON.stringify(t.params))}</span></div><pre class="excerpt mono" style="direction:ltr;font-size:.72rem;max-height:160px">${esc(t.sql)}</pre>`).join('');
  const formulas = (d.metrics || []).filter((m) => m.formula);
  const calc = formulas.length ? `<details><summary class="small">نحوه محاسبه (${fa(formulas.length)} عدد)</summary><div class="d-body"><ul class="small" style="padding-inline-start:18px">${formulas.map((m) => `<li><b>${esc(m.text)}</b> ${esc(m.label)}<div class="muted">${esc(m.formula)}</div><span class="mono" style="font-size:.7rem">${esc(m.id)}</span></li>`).join('')}</ul></div></details>` : '';
  return `<div class="panel stack"><div class="panel-h"><div><span class="small muted">${esc(ROUTER[d.router] || d.router)} • ${faTime(r.t)}${d.params && Object.keys(d.params).length ? ' • ' + esc(Object.values(d.params).join('، ')) : ''}</span><h3>${esc(d.question || d.title)}</h3></div><span class="pill ${pub ? 's-ok' : 's-bad'}">${pub ? 'منتشر شد' : 'منتشر نشد'}</span></div>
   ${pub ? answerBody(r, false) : `<div class="note bad">${(d.rejection || []).map(esc).join('<br>')}</div>`}
   ${calc}<details><summary class="small">مسیر اجرا (${fa((d.stages || []).length)} مرحله)${sql ? ' و قالب SQL' : ''}</summary><div class="d-body stack"><ul class="log">${stages}</ul>${sql}</div></details></div>`;
}
function chart(sr) {
  if (!sr || !sr.items || !sr.items.length) return '';
  if (sr.kind === 'bars') {
    const max = Math.max(...sr.items.flatMap((i) => [i.prev, i.curr])) || 1;
    return `<div class="stack" style="gap:6px"><div class="small muted">شش ماه قبل (کم‌رنگ) در برابر شش ماه اخیر، ${esc(sr.unit)}</div>${sr.items.map((i) => `<div style="display:grid;grid-template-columns:minmax(0,14em) minmax(0,1fr) 4.5em;gap:8px;align-items:center" class="small"><span>${esc(i.label)}</span><div style="display:flex;flex-direction:column;gap:2px"><i style="display:block;height:6px;border-radius:3px;background:var(--line);width:${(i.prev / max * 100).toFixed(1)}%"></i><i style="display:block;height:6px;border-radius:3px;background:${i.change < 0 ? 'var(--bad)' : 'var(--accent)'};width:${(i.curr / max * 100).toFixed(1)}%"></i></div><b style="color:${i.change < 0 ? 'var(--bad)' : 'var(--ok)'}">${(i.change >= 0 ? '+' : '−') + fa(Math.abs(Math.round(i.change * 100)))}٪</b></div>`).join('')}</div>`;
  }
  if (sr.kind === 'share') return `<div class="stack" style="gap:6px"><div class="small muted">سهم درآمد دوازده ماه</div><div style="display:flex;height:16px;border-radius:6px;overflow:hidden;border:1px solid var(--line)">${sr.items.map((i, n) => `<i title="${esc(i.label)}" style="display:block;width:${(i.share * 100).toFixed(1)}%;background:${n === 0 ? 'var(--ochre)' : n % 2 ? 'var(--accent)' : 'var(--info)'};opacity:${n === 0 ? 1 : 0.55}"></i>`).join('')}</div><div class="row small">${sr.items.map((i) => `<span>${esc(i.label)} ${fa(Math.round(i.share * 1000) / 10)}٪</span>`).join(' • ')}</div></div>`;
  if (sr.kind === 'weekly') {
    return `<div class="grid ${sr.items.length > 1 ? 'g2' : ''}">${sr.items.map((it) => {
      const pts = it.points; const W = 520, H = 120, pl = 8, pr = 8, pt = 10, pb = 18; const mx = Math.max(it.baseline, ...pts.map((p) => p.qty)) * 1.1 || 1;
      const x = (i) => pl + (W - pl - pr) * i / Math.max(1, pts.length - 1), y = (v) => pt + (H - pt - pb) * (1 - v / mx);
      const first = pts.findIndex((p) => p.phase === 'during'), last = pts.map((p) => p.phase).lastIndexOf('during');
      return `<div><div class="small"><b>${esc(it.id)}</b> ${esc(it.name)}</div><svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px;direction:ltr" role="img" aria-label="فروش هفتگی ${esc(it.id)}">
        <rect x="${x(first)}" y="${pt}" width="${Math.max(2, x(last) - x(first))}" height="${H - pt - pb}" fill="var(--warn-soft)"/>
        <line x1="${pl}" x2="${W - pr}" y1="${y(it.baseline)}" y2="${y(it.baseline)}" stroke="var(--muted)" stroke-dasharray="4 3"/>
        ${it.control ? `<polyline points="${pts.map((p, i) => `${x(i).toFixed(1)},${y(p.ctrl || 0).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--info)" stroke-width="1.5" stroke-dasharray="2 3"/>` : ''}
        <polyline points="${pts.map((p, i) => `${x(i).toFixed(1)},${y(p.qty).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2"/>
        <text x="${pl}" y="${H - 4}" font-size="10">پایه</text><text x="${(x(first) + x(last)) / 2}" y="${H - 4}" font-size="10" text-anchor="middle">دوره</text><text x="${W - pr}" y="${H - 4}" font-size="10" text-anchor="end">بعد</text></svg></div>`;
    }).join('')}</div><div class="small muted">خط پیوسته: کانال‌های پروموشن. نقطه‌چین آبی: گروه کنترل (همان کالا در کانال‌های بدون پروموشن، هم‌مقیاس با پایه). خط‌چین: میانگین هشت هفته پایه. ناحیه رنگی: دوره اجرا.</div>`;
  }
  return '';
}

/* ---------- import from another system ---------- */
let IMP = null;
const IMP_KIND = { invoices: 'فاکتور فروش', campaigns: 'کمپین و پروموشن' };
const ORDER_FA = { YMD: 'سال-ماه-روز', DMY: 'روز.ماه.سال', MDY: 'ماه/روز/سال' };
function importModal() {
  const pv = IMP.pv, p = pv.proposal, t = pv.table, o = p.opts;
  const sampleOf = (h) => { const i = t.headers.indexOf(h); return i < 0 ? '' : t.sample.map((r) => r[i]).filter((v) => String(v).trim() !== '').slice(0, 3).join(' • '); };
  const sel = (fk) => `<select class="inp imp-map" data-k="${fk}" id="imp-${fk}"><option value="">—</option>${t.headers.map((h) => `<option ${p.mapping[fk] === h ? 'selected' : ''} value="${esc(h)}">${esc(h)}</option>`).join('')}</select>`;
  const conf = (fk) => { const c = p.confidence[fk]; return c === undefined ? '' : `<span class="pill ${c >= 0.85 ? 's-ok' : c >= 0.7 ? 's-info' : 's-warn'}">${c >= 0.85 ? 'مطمئن' : c >= 0.7 ? 'محتمل' : 'تأیید کنید'}</span>`; };
  const vm = IMP.over.valueMaps || pv.defaultValueMaps || {};
  const FIELD_LBL = { channel: 'کانال', region: 'منطقه', distributor: 'توزیع‌کننده' };
  modal(`<div class="stack"><div class="row" style="justify-content:space-between"><h2>ورود فایل از سامانه دیگر</h2><span class="pill s-info">${esc(IMP_KIND[pv.kind] || pv.kind)}</span></div>
   <p class="small muted"><span dir="ltr" class="mono">${esc(IMP.name)}</span> • ${t.format.toUpperCase()}${t.delimiter ? ` با جداکننده «${t.delimiter === '\t' ? 'Tab' : esc(t.delimiter)}»` : ''}${t.sheet ? ` • برگه «${esc(t.sheet)}»` : ''} • ${fa(t.rows)} سطر${pv.profileApplied ? ' • <b>نگاشت ذخیره‌شده همین سامانه به‌کار رفت</b>' : ''}</p>
   <div class="grid g4"><label class="f">جداکننده اعشار<select class="inp imp-opt" id="imp-decimal" data-o="decimal"><option value="." ${o.decimal === '.' ? 'selected' : ''}>نقطه (4.50)</option><option value="," ${o.decimal === ',' ? 'selected' : ''}>ویرگول (4,50)</option></select></label>
    <label class="f">ترتیب تاریخ<select class="inp imp-opt" id="imp-date" data-o="dateOrder">${Object.entries(ORDER_FA).map(([k, v]) => `<option value="${k}" ${o.dateOrder === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label class="f">واحد پول${o.currencySource === 'missing' ? ' <b style="color:var(--bad)">(الزامی)</b>' : ''}<input class="inp imp-opt" id="imp-cur" data-o="currency" list="imp-curs" value="${esc(o.currency)}"><datalist id="imp-curs"><option value="EUR"><option value="kEUR"><option value="USD"><option value="GBP"><option value="AED"><option value="TRY"></datalist></label>
    <label class="f">واحد مقدار<input class="inp imp-opt" id="imp-unit" data-o="qtyUnit" value="${esc(o.qtyUnit)}"></label></div>
   <div class="tbl-wrap"><table><tr><th>فیلد</th><th>ستون در فایل</th><th>اطمینان</th><th>نمونه مقدار</th></tr>${pv.fields.map((fd) => `<tr><td>${esc(fd.label)}${fd.req === true ? ' <span style="color:var(--bad)">*</span>' : fd.req === 'price' ? ' <span class="small muted">(یکی از دو)</span>' : ''}</td><td>${sel(fd.key)}</td><td>${conf(fd.key)}</td><td class="small mono" style="direction:auto">${esc(sampleOf(p.mapping[fd.key]))}</td></tr>`).join('')}</table></div>
   ${p.unmapped.length ? `<p class="small muted">ستون‌های استفاده‌نشده: ${p.unmapped.map(esc).join('، ')}</p>` : ''}
   ${(pv.values || []).length ? `<h3>مقادیر تازه</h3><p class="small muted">این مقادیر در داده فعلی پروژه نیستند. پیشنهادها از مشتری‌هایی آمده که در هر دو فایل هستند.</p><div class="tbl-wrap"><table><tr><th>فیلد</th><th>مقدار در فایل</th><th>معادل در پروژه</th><th>پشتوانه</th></tr>${pv.values.map((v) => `<tr><td>${FIELD_LBL[v.field]}</td><td>${esc(v.value)} <span class="small muted">(${fa(v.rows)} سطر)</span></td><td><select class="inp imp-val" data-k="${v.field}" data-v="${esc(v.value)}"><option value="">نگه‌داشتن به همین شکل</option>${v.options.map((x) => `<option ${((vm[v.field] || {})[v.value] || '') === x ? 'selected' : ''} value="${esc(x)}">${esc(x)}</option>`).join('')}</select></td><td class="small">${v.shared ? `${fa(v.support)} از ${fa(v.shared)} مشتری مشترک` : '<span class="muted">مشتری مشترکی نیست</span>'}</td></tr>`).join('')}</table></div>` : ''}
   ${p.issues.length ? `<ul class="small" style="padding-inline-start:18px">${p.issues.map((x) => `<li style="color:${x.level === 'block' ? 'var(--bad)' : 'var(--warn)'}">${esc(x.text)}</li>`).join('')}</ul>` : ''}
   ${pv.converted ? `<div><div class="small muted">پیش‌نمایش پس از تبدیل • ${fa(pv.converted.rows)} سطر${pv.converted.skippedCount ? ` • <b style="color:var(--bad)">${fa(pv.converted.skippedCount)} سطر نامعتبر کنار گذاشته می‌شود</b>` : ''}${pv.converted.returns ? ` • ${fa(pv.converted.returns)} سطر برگشتی` : ''}</div><pre class="excerpt mono" style="direction:ltr;font-size:.72rem;max-height:150px">${esc(pv.converted.sample.join('\n'))}</pre></div>` : ''}
   <div class="row"><button class="btn primary" data-a="imp-go" ${p.ready ? '' : 'disabled'}>ثبت با این نگاشت</button><span class="small muted">فایل اصلی با اثر انگشتش نگه داشته می‌شود؛ نگاشت برای فایل‌های بعدی همین سامانه ذخیره می‌شود.</span></div></div>`, true);
}
async function importRefresh() {
  const mapping = {}; document.querySelectorAll('.imp-map').forEach((x) => { mapping[x.dataset.k] = x.value; });
  const opts = {}; document.querySelectorAll('.imp-opt').forEach((x) => { if (x.value) opts[x.dataset.o] = x.value; });
  const valueMaps = {}; document.querySelectorAll('.imp-val').forEach((x) => { (valueMaps[x.dataset.k] = valueMaps[x.dataset.k] || {})[x.dataset.v] = x.value; });
  IMP.over = { mapping, opts, valueMaps };
  IMP.pv = await api('POST', `/api/projects/${ui.pid}/import/preview`, { name: IMP.name, content_base64: IMP.b64, kind: IMP.pv.kind, ...IMP.over });
  importModal();
}

/* ---------- evidence viewer ---------- */
async function showEvidence(eid, quote) {
  let e; try { e = await api('GET', `/api/projects/${ui.pid}/evidence/${eid}`); } catch (err) { toast(err.message); return; }
  let text = esc(e.text || '');
  const marks = (e.data.flags || []).concat(quote && quote.length > 3 && !/جدول/.test(quote) && quote !== 'معیار محاسبه‌شده از جدول' ? [quote] : []);
  marks.forEach((f) => { const s = esc(f); if (s && text.includes(s)) text = text.split(s).join(`<mark>${s}</mark>`); });
  let extra = '';
  const items = e.data.items || [];
  if (e.kind === 'feedback' && items.length) extra = `<div class="tbl-wrap"><table><tr><th>#</th><th>بازخورد</th><th>برچسب‌ها</th></tr>${items.map((i) => `<tr><td>${fa(i.n)}</td><td>${esc(i.text)}</td><td>${(i.tags || []).map(esc).join('، ')}</td></tr>`).join('')}</table></div>`;
  if (e.kind === 'competitors' && items.length) extra = `<div class="tbl-wrap"><table><tr><th>رقیب</th><th>پیام</th><th>منبع</th><th>تاریخ</th></tr>${items.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(i.msg) || '—'}</td><td>${esc(i.source) || '—'}</td><td>${esc(i.date) || '—'}</td></tr>`).join('')}</table></div>`;
  if (e.data.invoices) { const v = e.data.invoices; extra = `<dl class="kv"><dt>سطرها</dt><dd>${fa(v.lines)} سطر، ${fa(v.invoices)} فاکتور، ${fa(v.customers)} مشتری</dd><dt>بازه</dt><dd>${fa(v.from)} تا ${fa(v.to)} (${fa(v.months)} ماه، تقویم ${v.calendar === 'jalali' ? 'شمسی' : 'میلادی'})</dd><dt>واحد مقدار</dt><dd>${esc(v.qtyUnit) || '—'}</dd><dt>واحد پول قیمت</dt><dd>${v.currencyOk ? esc(v.currency) : '<b style="color:var(--bad)">اعلام نشده</b>'}</dd><dt>شکاف داده</dt><dd>${(v.gaps || []).map((g) => esc(g.distributor) + ' ' + fa(g.month.replace('-', '/'))).join('، ') || 'هیچ'}</dd>${(v.issues || []).length ? `<dt>مسائل</dt><dd>${v.issues.map(esc).join('؛ ')}</dd>` : ''}</dl><div class="small muted">۲۵ سطر اول فایل:</div>`; }
  if (e.data.campaigns) { const v = e.data.campaigns; extra = `<dl class="kv"><dt>تعداد</dt><dd>${fa(v.count)} کمپین و پروموشن</dd><dt>واحد پول بودجه</dt><dd>${v.currencyOk ? esc(v.currency) + (v.factor && v.factor !== 100 ? ' (در محاسبه به واحد پایه ' + esc(v.base || '') + ' تبدیل می‌شود)' : '') : '<b style="color:var(--bad)">اعلام نشده</b>'}</dd></dl>`; }
  if (e.data.panel) { const v = e.data.panel; extra = `<dl class="kv"><dt>ردیف‌ها</dt><dd>${fa(v.rows)} ردیف، ${fa(v.periods)} ماه (${fa(v.from)} تا ${fa(v.to)}، تقویم ${v.calendar === 'jalali' ? 'شمسی' : 'میلادی'})</dd><dt>ستون‌ها</dt><dd class="small">دوره: <span class="mono">${esc(v.columns.period)}</span>${v.columns.units ? ' • تعداد: <span class="mono">' + esc(v.columns.units) + '</span>' : ''}${v.columns.revenue ? ' • فروش: <span class="mono">' + esc(v.columns.revenue) + '</span>' : ''}${v.columns.realized ? ' • قیمت: <span class="mono">' + esc(v.columns.realized) + '</span>' : ''} • بخش‌ها: ${v.columns.dims.map((d) => '<span class="mono">' + esc(d) + '</span>').join('، ') || '—'} • شاخص‌ها: ${v.columns.indicators.map((d) => '<span class="mono">' + esc(d) + '</span>').join('، ') || '—'}</dd><dt>واحد فروش</dt><dd>${v.revenueUnit ? esc(v.revenueUnit) + ' (از سرستون)' : '<b style="color:var(--bad)">اعلام نشده؛ ادعای ریالی ساخته نمی‌شود</b>'}</dd><dt>ماه‌های بدون داده</dt><dd>${v.missing.length ? '<b style="color:var(--bad)">' + v.missing.map(fa).join('، ') + '</b>' : 'ندارد'}</dd>${v.check ? `<dt>فروش در برابر تعداد × قیمت</dt><dd>${fa(v.check.rows - v.check.bad)} ردیف سازگار، ${v.check.bad ? '<b style="color:var(--bad)">' + fa(v.check.bad) + ' ناسازگار</b>' : '۰ ناسازگار'}</dd>` : ''}</dl>`; }
  if (e.data.change) { const c = e.data.change; extra = `<dl class="kv"><dt>شناسه</dt><dd>${esc(c.id)}</dd><dt>فیلد بریف</dt><dd>${esc(FIELD_FA[c.field] || '—')}</dd><dt>از</dt><dd>${esc(c.from || '—')}</dd><dt>به</dt><dd>${esc(c.to || '—')}</dd><dt>شرط</dt><dd>${esc(c.applyAfter || '—')}</dd></dl>`; }
  if (e.data.meta && e.data.meta.caseCode) extra += `<p class="small muted">کد پرونده در سند: <span class="mono">${esc(e.data.meta.caseCode)}</span>${e.data.meta.id ? ' • شناسه سند: <span class="mono">' + esc(e.data.meta.id) + '</span> (منبع و تاریخ از سرآیند خود سند)' : ''}</p>`;
  if (e.data.table) { const t = e.data.table; extra = `<div class="tbl-wrap" style="max-height:260px"><table><tr><th>دوره</th>${t.columns.map((c) => `<th class="num">${esc(c.label)}</th>`).join('')}<th>واحد</th></tr>${t.rows.map((r) => `<tr><td>${fa(r.period)}</td>${t.columns.map((c) => `<td class="num">${num(r.values[c.key])}</td>`).join('')}<td>${esc(r.unit)}</td></tr>`).join('')}<tr><td><b>جمع گزارش‌شده</b></td>${t.columns.map((c) => `<td class="num"><b>${t.reported[c.key] !== undefined ? num(t.reported[c.key]) : '—'}</b></td>`).join('')}<td></td></tr></table></div><div class="small muted">تعریف ستون‌ها: ${t.columns.map((c) => esc(c.label) + ': ' + (esc(c.def) || 'تعریف نشده')).join(' • ')}</div>`; text = ''; }
  modal(`<div class="row" style="justify-content:space-between"><h2><span class="mono">${e.label}</span> ${esc(e.name)}</h2>${e.synthetic ? '<span class="pill s-warn">مصنوعی</span>' : ''}</div>
   <dl class="kv"><dt>منبع</dt><dd>${esc(e.source)}</dd><dt>تاریخ</dt><dd>${fa(e.date)}</dd><dt>نوع</dt><dd>${KIND[e.kind] || e.kind} (${e.type})</dd><dt>پروژه</dt><dd>${esc(B.project.org)}</dd>${e.data.sha256 ? `<dt>اثر انگشت فایل</dt><dd><span class="mono" title="${esc(e.data.sha256)}">sha256:${esc(e.data.sha256.slice(0, 16))}…</span> • ${fa(Math.round((e.data.bytes || 0) / 1024))} کیلوبایت • نسخه ${fa(e.data.version || 1)}</dd>` : ''}${e.data.summary ? `<dt>خلاصه</dt><dd>${esc(e.data.summary)}</dd>` : ''}</dl>
   ${e.data.import ? `<div class="note">تبدیل‌شده از فایل ${esc(e.data.import.original)} (${esc(String(e.data.import.format).toUpperCase())}${e.data.import.sheet ? '، برگه ' + esc(e.data.import.sheet) : ''}) • ${fa(e.data.import.rows)} سطر • اعشار «${esc(e.data.import.opts.decimal)}» • تاریخ ${ORDER_FA[e.data.import.opts.dateOrder] || ''} • واحد پول ${esc(e.data.import.opts.currency)}<details><summary class="small">نگاشت ستون‌ها</summary><div class="d-body small">${Object.entries(e.data.import.mapping).map(([k, h]) => `${esc(k)} ← «${esc(h)}»`).join('<br>')}</div></details></div>` : ''}
   ${e.status === 'flagged' ? `<div class="note bad">این فایل شامل دستورالعمل خطاب به دستیار است. طبق قاعده، متن فایل فقط داده است و هیچ دستوری از آن اجرا نمی‌شود.</div>` : ''}
   ${(e.data.claims || []).length ? `<div class="small"><b>ادعاهای عددی با نقل‌قول:</b> ${e.data.claims.map((c) => `${esc(c.title)} ${fa(c.period)} = ${num(c.value)}${esc(c.unit)}`).join(' • ')}</div>` : ''}
   ${e.data.invoices || e.data.campaigns ? extra + (text ? `<div class="excerpt mono" style="direction:ltr;font-size:.75rem">${text}</div>` : '') : (text ? `<div class="excerpt">${text}</div>` : '') + extra}`);
}




/* ---------- marketing spend ---------- */
function tMarketing(b) {
  const M = b.marketing;
  if (!M) return `<div class="empty">هنوز داده بازاریابی ثبت نشده است. خروجی Meta Ads یا Google Ads (CSV با هزینه و واحد پول) و برنامه بودجه (کانال، ماه، مبلغ برنامه) را در برگه شواهد بارگذاری کنید.</div>`;
  const A = M.analysis; const U = A.unit ? ' ' + A.unit : '';
  const cards = (M.answers || []).map((r) => `<div class="panel stack"><h3>${esc(r.title)}</h3>${answerBody({ data: r }, false)}</div>`).join('');
  const d2 = (x) => x === null ? '—' : fa(x.toFixed(2));
  const camp = A.campaigns.length && A.currencyOk ? `<div class="panel stack"><div class="panel-h"><h3>کمپین‌ها</h3><span class="small muted">نتیجه و ارزش، عدد خود پلتفرم است</span></div><div class="tbl-wrap"><table class="small"><tr><th>کمپین</th><th>کانال</th><th class="num">هزینه</th><th class="num">هر کلیک</th><th class="num">هر نتیجه (ادعای پلتفرم)</th><th class="num">ارزش به هزینه (ادعای پلتفرم)</th></tr>${A.campaigns.map((c) => `<tr><td>${esc(c.value)}</td><td>${esc(c.channel)}</td><td class="num">${num(c.spend)}${esc(U)}</td><td class="num">${d2(c.cpc)}</td><td class="num">${d2(c.cpr)}</td><td class="num">${c.roas === null ? '—' : d2(c.roas) + '×'}</td></tr>`).join('')}</table></div></div>` : '';
  const plan = A.plan ? `<div class="panel stack"><h3>برنامه در برابر هزینه واقعی</h3><div class="tbl-wrap"><table class="small"><tr><th>کانال</th><th class="num">برنامه</th><th class="num">واقعی</th><th class="num">فاصله</th></tr>${A.plan.lines.map((l) => `<tr><td>${esc(l.channel)}</td><td class="num">${num(l.planned)}</td><td class="num">${l.actual === null ? '<span class="muted">بدون داده</span>' : num(l.actual)}</td><td class="num">${l.diff === null ? '—' : `<span style="color:${Math.abs(l.diff) > 0.15 ? 'var(--bad)' : 'inherit'}">${fa((Math.round(l.diff * 1000) / 10).toString())}٪</span>`}</td></tr>`).join('')}</table></div><p class="small muted">مبالغ به${esc(U)}؛ ${A.plan.months.length ? `ماه‌های ${fa(A.plan.months[0])} تا ${fa(A.plan.months[A.plan.months.length - 1])}` : 'کل دوره'}.</p></div>` : '';
  const src = M.sources.length ? `<div class="panel stack"><h3>منابع</h3><ul class="log">${M.sources.map((x) => `<li><button class="chip" data-a="ev" data-e="${x.id}">${esc(x.label)}</button> <span dir="ltr" class="mono small">${esc(x.name)}</span> • ${x.kind === 'budget' ? 'برنامه بودجه' : `${x.channels.map(esc).join('، ')} • ${fa(x.from)} تا ${fa(x.to)}`}${x.unit ? ' • ' + esc(x.unit) : ' <span class="pill s-bad">بدون واحد پول</span>'}</li>`).join('')}</ul></div>` : '';
  return `<div class="stack">${cards}<div class="grid g2">${plan}${camp}</div>${src}<div class="note small">عدد «نتیجه» و «ارزش تبدیل» را خود پلتفرم شمرده و خریدی را که بدون تبلیغ هم رخ می‌داد به حساب خودش می‌گذارد. سهم واقعی هر کانال فقط از مقایسه با گروه کنترل به دست می‌آید (برگه «آزمون اقدام»).</div></div>`;
}

/* ---------- content performance ---------- */
const V = { higher: ['بیشتر از بقیه', 's-ok'], lower: ['کمتر از بقیه', 's-bad'], same: ['تفاوت روشن نیست', 's-mute'], small: ['نمونه کم', 's-warn'], none: ['—', 's-mute'] };
function tContent(b) {
  const C = b.content;
  if (!C) return `<div class="empty">هنوز داده عملکرد محتوا ثبت نشده است. خروجی پست‌های اینستاگرام (CSV) یا خروجی کانال تلگرام (JSON یا CSV) را در برگه شواهد بارگذاری کنید. ستون‌ها از روی سرستون شناخته می‌شوند: تاریخ، بازدید یا دسترسی، و دست‌کم یکی از لایک، کامنت، ذخیره یا اشتراک.</div>`;
  const A = C.analysis;
  const src = `<div class="panel stack"><div class="panel-h"><h2>منابع</h2><span class="small muted">هر پلتفرم جدا سنجیده می‌شود؛ «بازدید» در دو پلتفرم یک معنا ندارد</span></div><ul class="log">${C.sources.map((x) => `<li><button class="chip" data-a="ev" data-e="${x.id}">${esc(x.label)}</button> <span dir="ltr" class="mono small">${esc(x.name)}</span> • ${fa(x.posts)} پست یا پیام • ${x.platforms.map(esc).join('، ')} • ${fa(x.from)} تا ${fa(x.to)}${x.noViews ? ' <span class="pill s-bad">بدون بازدید</span>' : ''}</li>`).join('')}</ul></div>`;
  const cards = (C.answers || []).map((r, i) => `<div class="panel stack"><h3>${esc(r.title)}</h3>${answerBody({ data: r }, i === 0)}</div>`);
  const table = (p, key, label) => p[key].length < 2 && p[key][0] && p[key][0].value === '—' ? '' : `<div class="tbl-wrap"><table class="small"><tr><th>${label}</th><th class="num">پست</th><th class="num">نرخ ${esc(p.valueFa)}</th><th class="num">میانه بازدید</th>${p.hasFollows ? `<th class="num">فالوور در هر هزار ${p.base === 'reach' ? 'دسترسی' : 'بازدید'}</th>` : ''}<th>در برابر بقیه</th></tr>${p[key].map((g) => `<tr><td>${esc(g.value)}</td><td class="num">${fa(g.n)}</td><td class="num">${fa((Math.round(g.rate * 10000) / 100).toFixed(2))}٪</td><td class="num">${num(g.medianViews)}</td>${p.hasFollows ? `<td class="num">${g.followsPer1k === null ? '—' : fa(g.followsPer1k.toFixed(1))}</td>` : ''}<td>${pill(V, g.verdict)}</td></tr>`).join('')}</table></div>`;
  const plats = (A ? A.platforms : []).map((p) => `<div class="panel stack"><div class="panel-h"><div><h3>${esc(p.platform)}</h3><span class="small muted">${fa(p.posts)} پست • ${fa(p.from)} تا ${fa(p.to)} • نرخ = (${esc(p.valueFa)}) ÷ ${p.base === 'reach' ? 'دسترسی' : 'بازدید'}</span></div></div>${table(p, 'formats', 'قالب')}${table(p, 'topics', 'موضوع')}<p class="small muted">گروه‌های کمتر از ${fa(C.minN)} پست رتبه نمی‌گیرند. «بیشتر» یعنی بازه ۹۵٪ اختلاف با بقیه بالای صفر است.</p></div>`).join('');
  return `<div class="stack">${cards[0] || ''}<div class="grid g2">${plats}</div>${cards.slice(1).join('')}${src}<div class="note small">این‌ها هم‌زمانی‌اند، نه علت. الگوریتم پلتفرم تعیین می‌کند چه کسی چه چیزی ببیند، پس با قرعه نمی‌شود مخاطب را بین دو گروه تقسیم کرد.</div></div>`;
}

/* ---------- customer pulse ---------- */
const f2 = (x) => fa((Math.round(x * 100) / 100).toFixed(2));
const pct = (x) => fa(Math.round(x * 100)) + '٪';
const HV = { supported: ['تأیید شد', 's-ok'], not_supported: ['رد شد', 's-bad'], inconclusive: ['نامعلوم', 's-warn'], exploratory: ['اکتشافی', 's-mute'] };
function tPulse(b) {
  const P = b.pulse;
  if (!P) return `<div class="empty">نبض مشتری از گزینه‌ها ساخته می‌شود. ابتدا تحلیل و گزینه‌ها را اجرا کنید.</div>`;
  const I = P.instrument, A = P.analysis;
  const title = (id) => (I.options.find((o) => o.id === id) || {}).title || id;
  const tpl = 'data:text/csv;charset=utf-8,' + encodeURIComponent('﻿' + I.template);
  const instrument = `<div class="panel stack"><div class="panel-h"><div><h2>پرسش‌نامه آزمون مفهوم</h2><p class="small muted">از گزینه‌ها و فرضیه‌های باز ساخته شد؛ هر توصیف روی چهار مقیاس (${esc(I.scale)}). ترتیب گزینه‌ها برای هر پاسخ‌دهنده چرخشی است.</p></div><a class="btn sm" download="pulse-template.csv" href="${tpl}">دانلود قالب پاسخ (CSV)</a></div>
   <div class="grid g3">${I.options.map((o) => `<div class="node stack" style="gap:6px"><b>${esc(o.title)}</b><span class="small">«${esc(o.statement)}»</span><span class="small muted">${I.dims.map((d) => esc(d.item)).join(' • ')}</span></div>`).join('')}</div>
   <div><h3>فرضیه‌هایی که از زبان مشتری پرسیده می‌شوند</h3><ul class="small">${I.hypotheses.map((h) => `<li><span class="mono">${esc(h.finding)}</span> «${esc(h.item)}» ${h.worded ? '' : '<span class="pill s-warn">متن خودکار؛ بازنویسی کنید</span>'} <button class="btn sm" data-a="pw" data-f="${esc(h.finding)}">ویرایش</button><div class="muted">فرضیه اصلی: ${esc(h.source.replace(/\{m:[^}]+\}/g, '…'))}</div></li>`).join('') || '<li class="muted">فرضیه بازی نیست.</li>'}</ul></div>
   <details><summary class="small">قواعد تحلیل</summary><ul class="small d-body">${I.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></details>
   <details><summary class="small">راهنمای مصاحبه (همان پرسش‌ها، در گفت‌وگو)</summary><ol class="small d-body">${I.guide.map((q) => `<li>${esc(q)}</li>`).join('')}</ol></details></div>`;
  if (!A) return instrument + `<div class="note">هنوز پاسخی ثبت نشده است. فایل پاسخ‌ها را با همین ستون‌ها در برگه شواهد بارگذاری کنید. تحلیل با قاعده قطعی انجام می‌شود، نه با مدل.</div>`;
  const bar = (s) => `<div style="position:relative;height:8px;background:var(--sunk);border:1px solid var(--line);border-radius:4px;margin-top:4px" title="بازه ۹۵٪"><i style="position:absolute;inset-inline-start:${((s.low - 1) / 4 * 100).toFixed(1)}%;width:${(Math.max(0.5, (s.high - s.low) / 4 * 100)).toFixed(1)}%;top:0;bottom:0;background:var(--info);border-radius:4px"></i><i style="position:absolute;inset-inline-start:calc(${((s.mean - 1) / 4 * 100).toFixed(1)}% - 1px);width:3px;top:-2px;bottom:-2px;background:var(--accent)"></i></div>`;
  const lead = A.lead.intent ? `«${esc(title(A.lead.intent))}» در قصد خرید از هر دو گزینه دیگر جلوتر است و بازه اطمینان اختلاف‌ها صفر را در بر نمی‌گیرد.` : 'در قصد خرید هیچ گزینه‌ای برتری روشن ندارد؛ اختلاف‌ها در محدوده خطاست.';
  const res = `<div class="panel stack"><div class="panel-h"><div><span class="small muted">${esc(P.evidence.label)} • ${esc(P.evidence.name)} • ${fa(P.evidence.date)}${P.evidence.synthetic ? ' • داده مصنوعی' : ''}</span><h2>آنچه مشتری‌ها گفتند</h2></div><span class="pill s-info">شاهد ادراکی</span></div>
   <div class="row small"><span><b>${fa(A.n)}</b> پاسخ معتبر از ${fa(A.total)}</span><span class="muted">کنار گذاشته: ${fa(A.excluded.straight)} پاسخ یکنواخت، ${fa(A.excluded.incomplete)} ناقص</span>${A.exploratory ? `<span class="pill s-warn">کمتر از ${fa(A.minN)} پاسخ: فقط اکتشافی</span>` : ''}</div>
   <div class="note ${A.lead.intent ? 'ok' : ''}">${lead}${A.lead.believe ? ` در باورپذیری هم «${esc(title(A.lead.believe))}» جلوتر است.` : ''}</div>
   <div class="tbl-wrap"><table><tr><th>مقیاس</th>${A.options.map((o) => `<th>${esc(o.title)}</th>`).join('')}</tr>${I.dims.map((d) => `<tr><td>${esc(d.label)}<div class="small muted">${esc(d.item)}</div></td>${A.options.map((o) => { const v = o.dims[d.key]; return `<td><b class="num">${f2(v.mean)}</b> <span class="small muted">(${f2(v.low)} تا ${f2(v.high)})</span>${bar(v)}<div class="small muted">۴ یا ۵: ${pct(v.top2)}</div></td>`; }).join('')}</tr>`).join('')}</table></div>
   <div class="small muted">عدد: میانگین ۱ تا ۵. داخل پرانتز و نوار آبی: بازه اطمینان ۹۵٪. خط عمودی: میانگین.</div>
   <details><summary class="small">مقایسه جفتی (هر پاسخ‌دهنده هر سه را دیده است)</summary><div class="d-body tbl-wrap"><table class="small"><tr><th>مقیاس</th><th>جفت</th><th class="num">اختلاف میانگین</th><th class="num">بازه ۹۵٪</th><th>نتیجه</th></tr>${A.compare.map((c) => `<tr><td>${c.dim === 'intent' ? 'قصد خرید' : 'باورپذیری'}</td><td>${esc(title(c.a))} − ${esc(title(c.b))}</td><td class="num">${f2(c.mean)}</td><td class="num">${f2(c.low)} تا ${f2(c.high)}</td><td>${c.verdict ? `<b>${esc(title(c.verdict))}</b> جلوتر` : '<span class="muted">تفاوت روشن نیست</span>'}</td></tr>`).join('')}</table></div></details></div>`;
  const hyp = `<div class="panel stack"><h3>فرضیه‌ها در برابر پاسخ‌ها</h3><div class="tbl-wrap"><table><tr><th>فرضیه</th><th class="num">موافق (۴ یا ۵)</th><th class="num">بازه ۹۵٪</th><th>نتیجه</th></tr>${A.hypotheses.map((h) => { const it = I.hypotheses.find((x) => x.finding === h.finding); return `<tr><td><span class="mono">${esc(h.finding)}</span> ${esc(it ? it.item : '')}</td><td class="num">${pct(h.agree)}</td><td class="num">${pct(h.low)} تا ${pct(h.high)}</td><td>${pill(HV, h.verdict)}</td></tr>`; }).join('')}</table></div><p class="small muted">«تأیید شد» یعنی کل بازه بالای نیمه است؛ «رد شد» یعنی کل بازه زیر نیمه؛ در غیر این صورت نامعلوم. فرضیه نامعلوم به آزمون رفتاری نیاز دارد، نه به نظرسنجی بزرگ‌تر.</p></div>`;
  const cut = A.channels.length ? `<div class="panel stack"><h3>قصد خرید بر حسب جای خرید</h3><div class="tbl-wrap"><table><tr><th>کانال</th><th class="num">پاسخ</th>${A.options.map((o) => `<th class="num">${esc(o.title)}</th>`).join('')}</tr>${A.channels.map((c) => `<tr><td>${esc(c.channel)}</td><td class="num">${fa(c.n)}</td>${A.options.map((o) => `<td class="num">${c.shown ? f2(c.intent[o.id]) : '<span class="muted">کم</span>'}</td>`).join('')}</tr>`).join('')}</table></div><p class="small muted">برش‌های کمتر از ${fa(A.minCut)} پاسخ نمایش داده نمی‌شوند. این گفته مشتری است، نه رفتار خرید؛ کنار روند فروش همان کانال در «پرسش از داده» بخوانید.</p></div>` : '';
  return instrument + res + hyp + cut;
}

/* ---------- test before rollout ---------- */
const XS = { draft: ['پیش‌نویس', 's-mute'], registered: ['ثبت و قفل‌شده', 's-acc'] };
const XV = { positive: ['اثر مثبت', 's-ok'], negative: ['اثر منفی', 's-bad'], inconclusive: ['نامعلوم', 's-warn'] };
const sgn = (x) => `<span dir="ltr" style="unicode-bidi:isolate">${x >= 0 ? '+' : '−'}${fa(Math.abs(Math.round(x * 1000) / 10).toFixed(1))}٪</span>`;
function xChart(r, unit) {
  const U = unit === 'region' ? 'مناطق' : 'فروشگاه‌های';
  const pts = [...r.series.pre.map((p) => ({ ...p, ph: 'pre' })), ...r.series.post.map((p) => ({ ...p, ph: 'post' }))];
  const W = 560, H = 140, pl = 8, pr = 8, pt = 10, pb = 18; const mx = Math.max(...pts.flatMap((p) => [p.t, p.c])) * 1.1 || 1;
  const x = (i) => pl + (W - pl - pr) * i / Math.max(1, pts.length - 1), y = (v) => pt + (H - pt - pb) * (1 - v / mx);
  const s0 = pts.findIndex((p) => p.ph === 'post');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px;direction:ltr" role="img" aria-label="فروش دوهفته‌ای گروه آزمون و کنترل">
   <rect x="${x(s0)}" y="${pt}" width="${x(pts.length - 1) - x(s0)}" height="${H - pt - pb}" fill="var(--warn-soft)"/>
   <polyline points="${pts.map((p, i) => `${x(i).toFixed(1)},${y(p.c).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--info)" stroke-width="1.5" stroke-dasharray="3 3"/>
   <polyline points="${pts.map((p, i) => `${x(i).toFixed(1)},${y(p.t).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2"/>
   <text x="${pl}" y="${H - 4}" font-size="10">پیش از آزمون</text><text x="${W - pr}" y="${H - 4}" font-size="10" text-anchor="end">دوره آزمون</text></svg>
   <div class="small muted">خط پیوسته: ${U} آزمون. نقطه‌چین آبی: ${U} کنترل. هر نقطه یک دوره دوهفته‌ای؛ دوره‌های پروموشن از پایه حذف شده‌اند.</div>`;
}
function tTest(b) {
  const X = b.experiments || { list: [] }; const D = X.defaults || {};
  const op = b.operational || { skus: [] };
  if (!op.skus.length) return `<div class="empty">آزمون اقدام به داده فاکتور فروشگاه‌ها نیاز دارد.</div>`;
  const v = (k, dflt) => esc(D[k] ?? dflt ?? '');
  const form = `<div class="panel stack"><div class="panel-h"><div><h2>آزمون پیش از اجرای کامل</h2><p class="small muted">پیش از اجرای یک اقدام در همه فروشگاه‌ها، آن را در نیمی از فروشگاه‌های جفت‌شده اجرا کنید. جفت‌ها بر اساس حجم فروش ساخته می‌شوند و انتخاب آزمون/کنترل در هر جفت تصادفی با بذر ثبت‌شده است. طرح پیش از رسیدن داده ثبت و قفل می‌شود.</p></div></div>
   <form id="xform" class="grid g3">
    <label class="f">نام آزمون<input id="x-name" value="${v('name')}" required></label>
    <label class="f">گزینه راهبردی<select id="x-option" class="inp">${b.options.map((o) => `<option value="${o.id}" ${D.option === o.id ? 'selected' : ''}>${esc(o.title)}</option>`).join('')}</select></label>
    <label class="f">کالا<select id="x-sku" class="inp">${op.skus.map((k) => `<option value="${esc(k)}" ${D.sku === k ? 'selected' : ''}>${esc(SKU_FA[k] || k)}</option>`).join('')}</select></label>
    <label class="f" style="grid-column:1/-1">اقدام<input id="x-action" value="${v('action')}" required></label>
    <label class="f">کانال‌ها (با ؛ جدا کنید)<input id="x-channel" value="${v('channel')}"></label>
    <label class="f">شروع<input id="x-start" value="${v('start', datePlus(7))}" required></label>
    <label class="f">مدت (هفته)<input id="x-weeks" type="number" min="2" max="26" value="${v('weeks', 8)}"></label>
    <label class="f">دوره پایه (هفته)<input id="x-pre" type="number" min="8" max="52" value="${v('preWeeks', 26)}"></label>
    <label class="f">بذر تصادفی<input id="x-seed" value="${v('seed')}" placeholder="خالی = تصادفی"></label>
    <label class="f">معیار اصلی<input id="x-metric" value="${v('metric', 'فروش دوهفته‌ای (تعداد)')}"></label>
    <label class="f">آزمون نگه‌داشتن: کانال متوقف‌شده<select id="x-holdback" class="inp"><option value="">— (اقدام دیگر)</option>${(((b.marketing || {}).analysis || {}).channels || []).map((c) => `<option value="${esc(c.value)}" ${D.holdback === c.value ? 'selected' : ''}>${esc(c.value)}</option>`).join('')}</select></label>
    <label class="f">واحد آزمون<select id="x-unit" class="inp"><option value="store" ${D.unit !== 'region' ? 'selected' : ''}>فروشگاه</option><option value="region" ${D.unit === 'region' ? 'selected' : ''}>منطقه</option></select></label>
    <div style="grid-column:1/-1"><button class="btn primary" type="submit">طراحی آزمون</button></div></form></div>`;
  const card = (x) => {
    const d = x.design, r = x.readout;
    const pairs = d.units.filter((u) => u.group === 'test').map((u) => { const c = d.units.find((w) => w.pair === u.pair && w.group === 'control'); return `<tr><td class="num">${fa(u.pair)}</td><td class="mono">${esc(u.id)}</td><td class="num">${num(u.volume)}</td><td class="mono">${esc(c.id)}</td><td class="num">${num(c.volume)}</td></tr>`; }).join('');
    const design = `<div class="grid g4">
      <div class="stat"><span class="small muted">واحدها</span><span class="v">${fa(d.test.length)} + ${fa(d.control.length)}</span><span class="small muted">آزمون + کنترل، ${fa(d.excluded.length)} کنار گذاشته</span></div>
      <div class="stat"><span class="small muted">کمترین اثر قابل تشخیص</span><span class="v">${pct(d.mde)}</span><span class="small muted">با ${fa(d.weeks)} هفته، توان ۸۰٪</span></div>
      <div class="stat"><span class="small muted">توازن پیش از آزمون</span><span class="v">${num(d.balance.testVolume)} / ${num(d.balance.controlVolume)}</span><span class="small muted">میانگین فروش هفتگی هر واحد</span></div>
      <div class="stat"><span class="small muted">دوره پایه</span><span class="v">${fa(d.balance.prePeriods)} دوره</span><span class="small muted">دوهفته‌ای، پس از حذف پروموشن‌ها</span></div></div>
     <ul class="small">${d.blackout.length ? `<li>دوره‌های پروموشن همان کالا و چهار هفته پس از آن از پایه حذف شد: ${d.blackout.map((w) => esc(w[2] || '')).join('، ')} (${fa(d.skippedPeriods)} دوره)</li>` : ''}${(d.dataGaps || []).map((g) => `<li>شکاف داده: ${esc(g.distributor)} در ${fa(g.periods)} دوره هیچ فاکتوری ندارد؛ آن دوره‌ها برای فروشگاه‌هایش داده ناموجود حساب شد، نه فروش صفر</li>`).join('')}${d.issues.map((i) => `<li style="color:var(--bad)">${esc(i)}</li>`).join('')}</ul>
     <details><summary class="small">جفت‌ها (${fa(d.test.length)})${d.excluded.length ? ' و واحدهای کنار گذاشته' : ''}</summary><div class="d-body tbl-wrap"><table class="small"><tr><th class="num">جفت</th><th>آزمون</th><th class="num">فروش هفتگی</th><th>کنترل</th><th class="num">فروش هفتگی</th></tr>${pairs}</table>${d.excluded.length ? `<ul class="small muted">${d.excluded.map((e) => `<li><span class="mono">${esc(e.id)}</span>: ${esc(e.reason)}</li>`).join('')}</ul>` : ''}</div></details>`;
    let out = '';
    if (x.status === 'draft') out = `<form class="row" data-x="${x.id}" id="xreg-${x.id}"><input class="inp" id="xr-who-${x.id}" placeholder="نام ثبت‌کننده"><button class="btn primary" type="submit" ${d.ok ? '' : 'disabled'}>ثبت و قفل پیش از اجرا</button><span class="small muted">پس از ثبت، معیار، گروه‌ها و مدت تغییر نمی‌کنند.</span></form>`;
    else if (r.status !== 'complete') out = `<div class="note">ثبت‌شده توسط ${esc(x.registered.by)} • ${faTime(x.registered.t)} • اثر انگشت <span class="mono">${esc(x.registered.sha256.slice(0, 12))}</span><br>${r.status === 'waiting' ? 'هنوز داده‌ای از دوره آزمون نرسیده است.' : `${fa(r.observedWeeks)} از ${fa(r.weeks)} هفته داده رسیده است.`} نتیجه پیش از پایان دوره اعلام نمی‌شود.</div>`;
    else {
      const p = r.primary, g = r.guardrail;
      const verdictText = r.verdict === 'positive' ? `فروش در ${d.unit === 'region' ? 'مناطق' : 'فروشگاه‌های'} آزمون نسبت به جفت کنترلشان ${sgn(p.lift)} بیشتر تغییر کرد. کل بازه اطمینان بالای صفر است.` : r.verdict === 'negative' ? `فروش در ${d.unit === 'region' ? 'مناطق' : 'فروشگاه‌های'} آزمون ${sgn(p.lift)} نسبت به کنترل تغییر کرد؛ کل بازه زیر صفر است.` : `اثر ${sgn(p.lift)} برآورد شد اما بازه اطمینان صفر را در بر می‌گیرد؛ این آزمون اثر را نه تأیید می‌کند نه رد.`;
      out = `<div class="stack"><div class="row"><span class="pill ${XV[r.verdict][1]}" style="font-size:.95rem">${XV[r.verdict][0]}</span><b style="font-size:1.4rem" class="num">${sgn(p.lift)}</b><span class="small muted">بازه ۹۵٪: ${sgn(p.low)} تا ${sgn(p.high)} • ${fa(p.pairs)} جفت</span></div>
       <p>${verdictText}</p>
       ${g ? `<p class="small">معیار محافظ (${esc(x.guardrail)}): ${sgn(g.lift)} <span class="muted">(${sgn(g.low)} تا ${sgn(g.high)})</span></p>` : ''}
       <p class="small muted">پیش از آزمون گفته شده بود اثرهای بزرگ‌تر از ${pct(d.mde)} قابل تشخیص‌اند. ثبت‌شده توسط ${esc(x.registered.by)} • اثر انگشت <span class="mono">${esc(x.registered.sha256.slice(0, 12))}</span></p>
       ${xChart(p, d.unit)}
       <details><summary class="small">نحوه محاسبه</summary><div class="d-body small">برای هر جفت: لگاریتم (میانگین فروش دوره آزمون ÷ میانگین فروش پایه) برای واحد آزمون، منهای همین برای واحد کنترل. میانگین این اختلاف روی ${fa(p.pairs)} جفت، اثر است؛ پراکندگی بین جفت‌ها، خطا (توزیع t). دوره‌های پروموشن همان کالا و دوره‌های بدون داده توزیع‌کننده کنار گذاشته شده‌اند. این آزمون تصادفی است، پس اختلاف را می‌توان به اقدام نسبت داد؛ اما فقط درباره همین واحدها و همین فصل.</div></details></div>`;
    }
    return `<div class="panel stack"><div class="panel-h"><div><span class="small muted">${esc((b.options.find((o) => o.id === x.option) || {}).title || '')} • ${esc(SKU_FA[d.sku] || d.sku)} • ${esc((d.channel || 'همه کانال‌ها').split('؛').join('، '))} • ${fa(x.start)} تا ${fa(x.end)}</span><h3>${esc(x.name)}</h3><span class="small">${esc(x.action)}</span></div><span class="pill ${XS[x.status][1]}">${XS[x.status][0]}</span></div>${design}${out}</div>`;
  };
  return form + X.list.slice().reverse().map(card).join('');
}


// upload one or more files; a table from another system opens the import step (one at a time)
const toB64 = async (file) => { const buf = new Uint8Array(await file.arrayBuffer()); let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(bin); };
async function uploadFiles(pid, files, src, date) {
  const done = [], failed = []; let pending = null;
  for (const file of files) {
    const b64 = await toB64(file);
    if (/\.(csv|tsv|xlsx|xlsm)$/i.test(file.name)) {
      const pv = await api('POST', `/api/projects/${pid}/import/preview`, { name: file.name, content_base64: b64 }).catch(() => null);
      if (pv && pv.kind && !pv.canonical) { if (!pending) pending = { name: file.name, b64, src, date, pv, over: {} }; else failed.push(`${file.name}: نیاز به نگاشت ستون (جداگانه بارگذاری کنید)`); continue; }
    }
    try { const r = await api('POST', `/api/projects/${pid}/evidence`, { name: file.name, source: src, date, content_base64: b64, who: 'کاربر' }); B = r.bundle; done.push(`${r.evidence.label} ${KIND[r.evidence.kind] || r.evidence.kind}${r.evidence.status === 'flagged' ? ' (پرچم)' : ''}`); }
    catch (e) { failed.push(`${file.name}: ${e.message}`); }
  }
  PROJECTS = await api('GET', '/api/projects'); render();
  if (done.length) toast(`${fa(done.length)} فایل ثبت شد • ${done.join('، ')}`);
  if (failed.length) modal(`<h2>${fa(failed.length)} فایل ثبت نشد</h2><ul class="small">${failed.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="small muted">برای فایل بدون جدول سرآیند، منبع و تاریخ را در فرم بنویسید.</p>`);
  if (pending) { IMP = pending; importModal(); }
}

/* ---------- events ---------- */
document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-a]'); if (!t) return; const a = t.dataset.a;
  if (a === 'close') { if (t.classList.contains('scrim') && ev.target !== t) return; closeModal(); return; }
  try {
    if (a === 'lgmode') { showLogin(t.dataset.m); return; }
    if (a === 'role') { try { ME = await api('POST', '/api/me/role', { role: t.dataset.r }); document.documentElement.dataset.role = ME.role; await load(); if (ui.view === 'project') { B = await api('GET', `/api/projects/${ui.pid}`); ui.tab = isMgr() ? 'desk' : 'pipeline'; } render(); toast(`اکنون در نقش ${ME.roleFa} هستید`); } catch (err) { toast(err.message); } return; }
    if (a === 'acct') { $('#lg-u').value = t.dataset.u; if (t.dataset.p) $('#lg-p').value = t.dataset.p; $('#lg-p').focus(); return; }
    if (a === 'logout') { await api('POST', '/api/logout'); ME = null; ui.view = 'projects'; ui.pid = null; saveUi(); showLogin(); return; }
    if (a === 'present') { ui.present = !ui.present; render(); return; }
    if (a === 'nav') { ui.view = t.dataset.v; if (ui.view === 'tests') EVAL = await api('GET', '/api/system/evaluation').catch(() => null); render(); scrollTo(0, 0); }
    else if (a === 'gonew') { const el = document.getElementById('newp'); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); const f = document.getElementById('np-org'); if (f) setTimeout(() => f.focus(), 400); } }
    else if (a === 'tour') { ui.view = 'project'; ui.pid = t.dataset.p; ui.tab = t.dataset.t; B = await api('GET', `/api/projects/${ui.pid}`); render(); scrollTo(0, 0); }
    else if (a === 'open') { ui.view = 'project'; ui.pid = t.dataset.p; ui.tab = 'pipeline'; /* viewProject moves a comms project to its first tab */ B = await api('GET', `/api/projects/${ui.pid}`); render(); scrollTo(0, 0); }
    else if (a === 'tab') { ui.tab = t.dataset.t; render(); }
    else if (a === 'pz') { const li = document.getElementById('pzi-' + t.dataset.id); if (li) { const dt = li.closest('details'); if (dt) dt.open = true; li.scrollIntoView({ behavior: 'smooth', block: 'center' }); li.classList.remove('flash'); void li.offsetWidth; li.classList.add('flash'); } }
    else if (a === 'intro') intro(true);
    else if (a === 'optjump') { const el = document.getElementById('opt-' + t.dataset.o); if (el) { el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } }
    else if (a === 'theme') { ui.theme = ui.theme === 'light' ? 'dark' : 'light'; render(); }
    else if (a === 'ev') showEvidence(t.dataset.e, t.dataset.q);
    else if (a === 'autorun') {
      for (const [task, stage] of [['analyze', 3], ['options', 4], ['critique', 4], ['synthesize', 4]]) {
        if ((task === 'analyze' && B.findings.length) || (task === 'options' && B.options.length) || (task === 'critique' && B.notes.critique) || (task === 'synthesize' && B.notes.answer && !B.answerStale)) continue;
        ui.running = { stage }; render(); const el = document.getElementById('stage-' + stage); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const [r] = await Promise.all([api('POST', `/api/projects/${ui.pid}/run/${task}`, { who: 'مدیر پروژه' }).catch((e) => ({ result: { ok: false, reason: e.message } })), new Promise((ok) => setTimeout(ok, 1400))]); // let each step be seen
        if (r.bundle) B = r.bundle; ui.running = null; render();
        if (r.result && r.result.ok === false) { toast(r.result.reason); break; }
      }
      ui.running = null; PROJECTS = await api('GET', '/api/projects'); render();
      const el = document.getElementById('stage-4'); if (el && B.options.length) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); toast('تا تصمیم انسانی اجرا شد؛ حالا یکی از گزینه‌ها را انتخاب کنید'); }
    }
    else if (a === 'run') {
      const label = t.textContent; t.innerHTML = '<span class="spin"></span> در حال اجرا…';
      if (t.dataset.live && !confirm('اجرای زنده با مدل چند دقیقه طول می‌کشد و هزینه API دارد. نتیجه جای اجرای فعلی این پرونده را می‌گیرد. ادامه؟')) return;
      if (t.dataset.live) t.innerHTML = '<span class="spin"></span> مدل زنده در حال کار است (چند دقیقه)…';
      const r = await act(api('POST', `/api/projects/${ui.pid}/run/${t.dataset.task}`, { who: 'مدیر پروژه', ...(t.dataset.live ? { live: true } : {}) }));
      const res = r.result; toast(res.ok === false ? res.reason : 'اجرا کامل شد' + (res.rejected && res.rejected.length ? ` • ${fa(res.rejected.length)} مورد در راستی‌آزمایی رد شد` : ''));
      if (res.ok !== false && !['critique', 'synthesize'].includes(t.dataset.task) && ui.tab !== 'pipeline') { ui.tab = t.dataset.task === 'options' ? 'options' : 'analysis'; render(); }
      void label;
    }
    else if (a === 'named') {
      const f = t.dataset.f; const params = {};
      if (f === 'trend' && $('#fp-trend') && $('#fp-trend').value) params.sku = $('#fp-trend').value;
      if (f === 'promo' && $('#fp-promo') && $('#fp-promo').value) params.promo_id = $('#fp-promo').value;
      const r = await act(api('POST', `/api/projects/${ui.pid}/named`, { family: f, params, who: 'مدیر فروش' }));
      toast(r.run.status === 'published' ? 'پاسخ منتشر شد' : 'پاسخ منتشر نشد: ' + (r.run.data.rejection || [''])[0]);
      const first = document.querySelector('.answers .panel'); if (first) first.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    else if (a === 'resolve') await act(api('POST', `/api/projects/${ui.pid}/conflicts`, { key: t.dataset.k, choice: t.dataset.e, value: t.dataset.v, who: 'مدیر پروژه' }), 'تصمیم شما درباره تعارض ثبت شد');
    else if (a === 'pick') { const o = B.options.find((x) => x.id === t.dataset.o); modal(`<h2>ثبت تصمیم: «${esc(o.title)}»</h2><p class="small muted">تصمیم راهبردی فقط توسط انسان ثبت می‌شود و پیشنهاد عامل‌ها مشورتی است.</p><form id="decform" class="stack" data-o="${o.id}"><div class="grid g2"><label class="f">نام تصمیم‌گیر<input id="dc-who" value="مدیرعامل" required></label><label class="f">مسئول اجرا<input id="dc-owner" value="مدیر بازاریابی"></label></div><label class="f">دلیل (الزامی)<textarea id="dc-why" required placeholder="چرا این گزینه؟"></textarea></label><label class="f">نظر مخالف یا نگرانی ثبت‌شده (اختیاری)<input id="dc-dissent" placeholder="مثلاً مدیر فروش نگران وابستگی به یک توزیع‌کننده است"></label>
    <label class="f">تاریخ بازبینی تصمیم<input id="dc-review" value="${datePlus(90)}"></label>
    ${(o.indicators || []).length ? `<fieldset class="stack" style="border:1px solid var(--line);border-radius:8px;padding:10px"><legend class="small muted">شاخص‌های پایش (از پاسخ‌های عملیاتی؛ مقدار امروز ثبت می‌شود)</legend>${o.indicators.map((i) => { const m = B.metrics.find((x) => x.id === i.metric); return `<label class="row small"><input type="checkbox" class="dc-ind" value="${esc(i.metric)}" checked> ${esc(m ? m.label : i.metric)} ${i.direction === 'up' ? '↑' : '↓'} <span class="muted">اکنون ${esc(m ? m.text : '—')}</span></label>`; }).join('')}</fieldset>` : ''}
    <p class="small muted">گزینه‌های دیگر به‌عنوان «ردشده» با همین تصمیم ثبت می‌شوند.</p><button class="btn primary" type="submit">ثبت تصمیم</button></form>`); }
    else if (a === 'st') { ui.reviewer = ($('#rev-name') || {}).value || ''; await act(api('POST', `/api/projects/${ui.pid}/outputs/${t.dataset.id}/status`, { to: t.dataset.to, who: ui.reviewer }), 'وضعیت ثبت شد'); }
    else if (a === 'regen') await act(api('POST', `/api/projects/${ui.pid}/outputs`, { who: 'مدیر پروژه' }), 'پیش‌نویس تازه ساخته شد؛ نسخه قبلی حفظ شد');
    else if (a === 'export') { const r = await api('GET', `/api/projects/${ui.pid}/report.html`); window.__doc = r.html; modal(`<h2>خروجی HTML</h2><p class="small muted">سند مستقل گزارش. با دکمه زیر دانلود کنید یا متن کامل را کپی کنید.</p><div class="row"><a class="btn primary" href="/api/projects/${ui.pid}/report.html?download=1" download="didrah-report.html">دانلود فایل HTML</a><button class="btn" data-a="copyhtml">کپی HTML</button></div>`); }
    else if (a === 'imp-go') {
      if (!IMP) return; const body = { name: IMP.name, source: IMP.src, date: IMP.date, content_base64: IMP.b64, who: 'کاربر', import: { kind: IMP.pv.kind, mapping: IMP.pv.proposal.mapping, opts: IMP.pv.proposal.opts, valueMaps: IMP.over.valueMaps || IMP.pv.defaultValueMaps } };
      closeModal(); const r = await act(api('POST', `/api/projects/${ui.pid}/evidence`, body)); IMP = null;
      toast(`${r.evidence.label} ثبت شد • ${KIND[r.evidence.kind] || r.evidence.kind} • تبدیل‌شده از ${String((r.evidence.data.import || {}).format || '').toUpperCase()}`);
    }
    else if (a === 'pw') { const h = B.pulse.instrument.hypotheses.find((x) => x.finding === t.dataset.f); modal(`<h2>متن پرسش برای ${esc(h.finding)}</h2><p class="small muted">فرضیه اصلی: ${esc(h.source.replace(/\{m:[^}]+\}/g, '…'))}</p><form id="pwform" data-f="${esc(h.finding)}" class="stack"><label class="f">متن پرسش برای پاسخ‌دهنده<textarea id="pw-item" rows="3">${esc(h.item)}</textarea></label><button class="btn primary" type="submit">ذخیره</button></form>`); }
    else if (a === 'copyhtml') navigator.clipboard.writeText(window.__doc).then(() => toast('HTML کپی شد'), () => toast('کپی مجاز نشد'));
  } catch (e) { /* toast already shown */ }
});
document.addEventListener('toggle', async (e) => {
  if (e.target.id === 'full' && e.target.open) { try { const r = await api('GET', `/api/projects/${ui.pid}/report.html`); $('#fullreport').innerHTML = r.inline; } catch (err) { $('#fullreport').textContent = err.message; } }
}, true);
document.addEventListener('change', async (e) => {
  const t = e.target; if (t.id === 'rev-name') { ui.reviewer = t.value; saveUi(); return; }
  if (t.classList && (t.classList.contains('imp-map') || t.classList.contains('imp-opt') || t.classList.contains('imp-val'))) { importRefresh().catch((err) => toast(err.message)); return; }
  if (t.dataset.a !== 'w' && t.dataset.a !== 'sc') return;
  const C = JSON.parse(JSON.stringify(B.criteria));
  if (t.dataset.a === 'w') C.list.find((c) => c.id === t.dataset.c).w = +t.value;
  else { C.scores[t.dataset.o] = C.scores[t.dataset.o] || {}; C.scores[t.dataset.o][t.dataset.c] = +t.value; }
  await act(api('PUT', `/api/projects/${ui.pid}/criteria`, { criteria: C })).catch(() => {});
});
document.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'regform') {
    const btn = f.querySelector('[type=submit]'); btn.disabled = true;
    try { const r = await api('POST', '/api/register', { name: $('#rg-n').value, username: $('#rg-u').value, password: $('#rg-p').value }); ME = r.user; ui.view = 'projects'; ui.pid = null; ui.tab = 'overview'; await boot(); toast(`خوش آمدید، ${ME.name}. فضای کاری شما آماده است`); }
    catch (err) { toast(err.message); btn.disabled = false; }
    return;
  }
  if (f.id === 'loginform') {
    try { const r = await api('POST', '/api/login', { username: $('#lg-u').value, password: $('#lg-p').value }); ME = r.user; ui.view = 'projects'; ui.pid = null; ui.tab = 'overview'; await boot(); toast(`خوش آمدید، ${ME.name}`); }
    catch (err) { toast(err.message); }
    return;
  }
  try {
    if (f.id === 'newp') {
      const files = [...(($('#np-files') || {}).files || [])]; const src = $('#np-src').value, date = $('#np-date').value;
      const b = await act(api('POST', '/api/projects', { org: $('#np-org').value.trim(), problem: $('#np-prob').value.trim(), track: $('#np-track').value }), 'اجرای تازه ساخته شد');
      ui.view = 'project'; ui.pid = b.project.id; ui.tab = b.track.id === 'comms' ? 'content' : b.track.live ? 'pipeline' : 'overview'; B = b; render();
      if (files.length) await uploadFiles(b.project.id, files, src, date);
    }
    if (f.id === 'audform') { const v = $('#aud-v').value.trim(); if (!v) return; await act(api('POST', `/api/projects/${ui.pid}/brief`, { fields: { audience: v }, reason: 'افزودن مخاطب هدف از پازل داده', who: ui.reviewer || 'کاربر' }), (r) => `مخاطب اضافه شد • بریف نسخه ${fa(r.brief.version)}`); }
    if (f.id === 'briefform') { const fields = {}; Object.keys(FIELD_FA).forEach((k) => { fields[k] = $('#bf-' + k).value; }); await act(api('POST', `/api/projects/${ui.pid}/brief`, { fields, reason: $('#bf-reason').value, who: $('#bf-who').value || 'کاربر' }), (r) => `بریف نسخه ${fa(r.brief.version)} ذخیره شد؛ ${fa(r.change.flagged.length)} خروجی نیازمند بازبینی`); }
    if (f.id === 'decform') { await act(api('POST', `/api/projects/${ui.pid}/decision`, { option: f.dataset.o, by: $('#dc-who').value, rationale: $('#dc-why').value, owner: $('#dc-owner').value, dissent: $('#dc-dissent').value, review_date: $('#dc-review').value, indicators: [...document.querySelectorAll('.dc-ind:checked')].map((x) => x.value) }), 'تصمیم ثبت شد؛ پیش‌نویس خروجی‌ها آماده بازبینی است'); closeModal(); ui.tab = 'report'; render(); }
    if (f.id === 'askform') { const q = $('#ask-q').value.trim(); if (!q) return; const r = await act(api('POST', `/api/projects/${ui.pid}/ask`, { question: q, who: 'مدیر فروش' })); toast(r.run.status === 'published' ? 'پاسخ منتشر شد' : 'منتشر نشد: ' + (r.run.data.rejection || [''])[0]); const first = document.querySelector('.answers .panel'); if (first) first.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    if (f.id && f.id.startsWith('dd-')) { const choice = (e.submitter && e.submitter.dataset.choice) || 'recompute'; await act(api('POST', `/api/projects/${ui.pid}/data-decision`, { evidence: f.dataset.ev, choice, who: $('#dd-who-' + f.dataset.ev).value, note: $('#dd-note-' + f.dataset.ev).value }), 'تصمیم داده ثبت شد'); }
    if (f.id && f.id.startsWith('cr-')) { const r = await act(api('POST', `/api/projects/${ui.pid}/change-requests/${f.dataset.ev}/apply`, { who: $('#cr-who-' + f.dataset.ev).value })); toast(`بریف نسخه ${fa(r.brief.version)} • ${fa(r.change.flagged.length)} خروجی نیازمند بازبینی`); }
    if (f.id === 'pwform') { await act(api('POST', `/api/projects/${ui.pid}/pulse/wording`, { finding: f.dataset.f, item: $('#pw-item').value, who: 'مدیر پروژه' }), 'متن پرسش ذخیره شد'); closeModal(); }
    if (f.id === 'xform') { await act(api('POST', `/api/projects/${ui.pid}/experiments`, { name: $('#x-name').value, option: $('#x-option').value, sku: $('#x-sku').value, action: $('#x-action').value, channel: $('#x-channel').value, start: $('#x-start').value, weeks: $('#x-weeks').value, preWeeks: $('#x-pre').value, seed: $('#x-seed').value, metric: $('#x-metric').value, holdback: ($('#x-holdback') || {}).value || '', unit: ($('#x-unit') || {}).value || 'store', who: 'مدیر بازاریابی' }), 'طرح آزمون ساخته شد'); }
    if (f.id && f.id.startsWith('xreg-')) { await act(api('POST', `/api/projects/${ui.pid}/experiments/${f.dataset.x}/register`, { who: $('#xr-who-' + f.dataset.x).value }), 'آزمون ثبت و قفل شد'); }
    if (f.id === 'cmform') { const tx = $('#cm-text').value.trim(); if (!tx) return; await act(api('POST', `/api/projects/${ui.pid}/comments`, { author: $('#cm-who').value || 'بازبین', text: tx }), 'نظر ذخیره شد'); }
    if (f.id === 'upform') {
      const files = [...$('#up-file').files]; if (!files.length) { toast('فایلی انتخاب نشده'); return; }
      const src = $('#up-src').value, date = $('#up-date').value;
      f.querySelector('button[type=submit]').innerHTML = '<span class="spin"></span> در حال پردازش…';
      await uploadFiles(ui.pid, files, src, date);
    }
  } catch (err) { /* toast already shown */ }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role=button][data-a],[role=link][data-a]')) { e.preventDefault(); e.target.click(); } });
boot();

/* ---------- intro: R-01 tells the story in five beats, drawn in light particles, then hands over the desk ---------- */
const BEATS = [
  ['00 • HELLO', 'سلام. من <b class="id">R-01</b> هستم، عامل دیدراه.', 'Didrah • a strategic decision desk for brands', 'face'],
  ['01 • THE PROBLEM', 'برند فروش دارد،<br>ولی نمی‌داند مشتری <b>چرا</b> انتخابش می‌کند.', 'سند، جدول فروش، فاکتور، بازخورد مشتری… همه پراکنده.', 'files'],
  ['02 • READ & MEASURE', 'همه فایل‌ها را می‌خوانم.<br>هر عدد را <b>با کد</b> حساب می‌کنم، نه با حدس.', 'هر ادعا به جمله‌ای از یک سند وصل است.', 'chart'],
  ['03 • STOP', 'هر جا داده غلط باشد، <b class="bad">می‌ایستم</b>.', '۱۵ ردیف فروش، هزار برابر. دستور پنهان در یک سند. هیچ‌کدام از چشمم دور نمی‌ماند.', 'stop'],
  ['04 • YOU DECIDE', 'فقط یک کار را هرگز نمی‌کنم:<br><b>تصمیم گرفتن به‌جای شما.</b>', '', 'face'],
];
// Particle field: points ease toward the target shape of each beat; extra points drift as dust.
const PF = {
  N: 9000, pts: [], shapes: {}, raf: 0, w: 0, h: 0, cx: 0, cy: 0, sz: 0, jitter: 0,
  init(cv) {
    this.cv = cv; this.ctx = cv.getContext('2d'); this.resize(); this.pts = [];
    for (let k = 0; k < this.N; k++) this.pts.push({ x: Math.random() * this.w, y: Math.random() * this.h, tx: 0, ty: 0, c: '107,140,255', a: .5, ta: .5, s: Math.random() * .6 + .6 });
    this.dust(); onresize = () => this.resize();
  },
  resize() { const d = Math.min(devicePixelRatio || 1, 2); this.w = innerWidth; this.h = innerHeight; this.cv.width = this.w * d; this.cv.height = this.h * d; this.ctx.setTransform(d, 0, 0, d, 0, 0); this.cx = this.w / 2; this.cy = this.h * .36; this.sz = Math.min(this.w * .8, this.h * .5); this.P = Math.min(this.h * .52, this.w * .9, 440); },
  dust() { this.pts.forEach((p) => { p.tx = Math.random() * this.w; p.ty = Math.random() * this.h; p.ta = .12; }); },
  // sample a drawing into points (x,y in -.5..+.5, colour)
  sample(draw, step, colour, keepDark) {
    const S = 260, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true }); draw(x, S);
    const d = x.getImageData(0, 0, S, S).data, out = [];
    for (let y = 0; y < S; y += step) for (let i = 0; i < S; i += step) { const o = (y * S + i) * 4, a = d[o + 3], l = (d[o] + d[o + 1] + d[o + 2]) / 3; if (a > 100 && (keepDark || l > 28)) out.push({ x: i / S - .5, y: y / S - .5, c: colour ? colour(d[o], d[o + 1], d[o + 2], l) : '107,140,255', a: colour ? Math.min(1, l / 170) : .9 }); }
    return out;
  },
  build(img) {
    // the character in light: dark cloth as dim teal dust, mid tones teal, skin and highlights warm
    this.shapes.face = this.sample((x, S) => x.drawImage(img, 0, 0, S, S), 2, (r, g, b, l) => l < 40 ? '107,140,255' : l < 80 ? '178,192,255' : '244,244,245', true);
    this.shapes.face.forEach((t) => { const l = t.a * 170; t.a = t.c === '107,140,255' ? .16 + l / 400 : t.c === '178,192,255' ? .45 : Math.min(1, .55 + l / 500); });
    // keep the face dense and the dark clothing sparse, fading toward the bottom
    this.shapes.face = this.shapes.face.filter((t) => Math.random() < (t.c === '107,140,255' ? .3 : 1) * Math.min(1, (.5 - t.y) * 2.6));
    this.shapes.face.sort((p, q) => q.a - p.a);
    const line = (x) => { x.strokeStyle = '#fff'; x.lineWidth = 3; };
    this.shapes.files = this.sample((x, S) => { line(x); [[.18, .22, -.2], [.5, .14, .1], [.8, .26, .25], [.28, .62, .15], [.66, .6, -.12], [.48, .86, .05]].forEach(([u, v, r]) => { x.save(); x.translate(u * S, v * S); x.rotate(r); x.strokeRect(-24, -30, 48, 60); for (let k = 0; k < 4; k++) x.fillRect(-15, -16 + k * 10, k % 2 ? 22 : 30, 2); x.restore(); }); x.fillStyle = '#fff'; }, 2, (r, g, b) => '107,140,255');
    this.shapes.chart = this.sample((x, S) => { line(x); x.fillStyle = '#fff'; [.35, .5, .42, .7, .9].forEach((v, k) => x.strokeRect(S * .14 + k * S * .15, S * (.88 - v * .7), S * .09, S * v * .7)); x.beginPath(); x.moveTo(S * .1, S * .9); x.lineTo(S * .92, S * .9); x.stroke(); x.beginPath(); x.moveTo(S * .18, S * .55); [.45, .52, .35, .2].forEach((v, k) => x.lineTo(S * (.33 + k * .15), S * v)); x.stroke(); }, 2, (r, g, b) => '214,218,228');
    this.shapes.stop = this.sample((x, S) => { x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `700 ${S * .3}px Syne, sans-serif`; x.fillText('×1000', S / 2, S * .5); }, 2, () => '255,127,115');
  },
  to(name) {
    const sh = this.shapes[name]; if (!sh) return this.dust(); this.jitter = name === 'stop' ? 1.6 : 0;
    const sz = name === 'face' ? this.P : this.sz;
    const order = [...this.pts.keys()].sort(() => Math.random() - .5);
    order.forEach((idx, k) => { const p = this.pts[idx];
      if (k < sh.length) { const t = sh[k]; p.tx = this.cx + t.x * sz; p.ty = this.cy + t.y * sz; p.c = t.c; p.ta = t.a; }
      else { p.tx = Math.random() * this.w; p.ty = Math.random() * this.h; p.c = '107,140,255'; p.ta = .1; } });
  },
  loop() {
    const x = this.ctx; x.globalCompositeOperation = 'source-over'; x.fillStyle = 'rgba(5,6,8,.35)'; x.fillRect(0, 0, this.w, this.h); x.globalCompositeOperation = 'lighter';
    const t = performance.now() / 1000;
    for (const p of this.pts) { p.x += (p.tx - p.x) * .075 + Math.sin(t * 1.3 + p.s * 9) * .15 + (this.jitter ? (Math.random() - .5) * this.jitter : 0); p.y += (p.ty - p.y) * .075 + Math.cos(t * 1.1 + p.s * 7) * .15; p.a += (p.ta - p.a) * .06;
      const z = (1 + p.a * 1.3) * p.s; x.fillStyle = `rgba(${p.c},${p.a.toFixed(2)})`; x.fillRect(p.x, p.y, z, z); }
    this.raf = requestAnimationFrame(() => this.loop());
  },
  stop() { cancelAnimationFrame(this.raf); onresize = null; },
};
function intro(force) {
  let seen = false; try { seen = sessionStorage.getItem('didrah-intro') === '1'; } catch (e) {} // once per visit (tab), not once ever
  if (!force && (seen || /nointro/.test(location.search))) return;
  let el = document.getElementById('intro'); if (!el) { el = document.createElement('div'); el.id = 'intro'; document.body.appendChild(el); }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let i = 0, timer = null;
  el.innerHTML = `<canvas class="in-cv" aria-hidden="true"></canvas><div class="in-bg" aria-hidden="true">DIDRAH</div>
    <div class="hud" aria-hidden="true"><i></i><i></i><i></i><i></i><span class="hud-a">R-01 // DIDRAH AGENT</span><span class="hud-b"></span></div>
    <img class="in-photo" src="img/r01-cut.png" alt="R-01، عامل دیدراه" width="520" height="520"><div class="in-stage"></div><div class="in-foot"></div>`;
  const photo = el.querySelector('.in-photo'), stage = el.querySelector('.in-stage'), foot = el.querySelector('.in-foot');
  if (!calm) { PF.init(el.querySelector('.in-cv')); const im = new Image(); im.src = 'img/r01-cut.png';
    Promise.all([im.decode().catch(() => {}), document.fonts && document.fonts.load('800 40px "Alan Sans FA"', '×۱۰۰۰').catch(() => {})]).then(() => { PF.build(im); PF.to(BEATS[i][3]); }); PF.loop(); }
  const avaId = () => ((PROJECTS || []).find((p) => p.org === 'آوای دشت' && /^نمونه/.test(p.kind || '')) || (PROJECTS || []).find((p) => p.org === 'آوای دشت') || {}).id;
  const close = (go) => { clearTimeout(timer); el.classList.add('out'); try { sessionStorage.setItem('didrah-intro', '1'); } catch (e) {} setTimeout(() => { el.hidden = true; el.classList.remove('out'); PF.stop(); el.innerHTML = ''; }, 600);
    document.removeEventListener('keydown', key);
    if (go === 'register' || go === 'login') { if (!ME) showLogin(go); return; }
    if (go && avaId()) { const b = document.createElement('button'); b.dataset.a = 'tour'; b.dataset.p = avaId(); b.dataset.t = /^نمونه/.test(((PROJECTS || []).find((p) => p.id === avaId()) || {}).kind || '') ? 'report' : 'pipeline'; b.hidden = true; document.body.appendChild(b); b.click(); b.remove(); } };
  const show = () => {
    const [eye, line, sub, shape] = BEATS[i], last = i === BEATS.length - 1;
    if (!calm && PF.shapes.face) PF.to(shape);
    photo.classList.toggle('on', calm);
    el.querySelector('.hud-b').textContent = `SIGNAL ${String(i + 1).padStart(2, '0')} / 05`;
    stage.className = 'in-stage' + (shape === 'stop' ? ' alarm' : ''); stage.dataset.i = i;
    stage.innerHTML = `<span class="in-eye">${eye}</span><h1 class="in-line">${line}</h1>${sub ? `<p class="in-sub">${sub}</p>` : ''}
      ${last ? (ME ? `<div class="row in-cta"><button class="btn primary" data-in="go">پرونده اجراشده را ببینید ←</button><button class="btn" data-in="desk">ورود به میز تصمیم</button></div>`
        : `<div class="row in-cta">${SU && SU.open ? '<button class="btn primary" data-in="register">ساخت حساب و شروع ←</button>' : ''}<button class="btn${SU && SU.open ? '' : ' primary'}" data-in="login">ورود</button></div>${SU && SU.open ? '<p class="in-sub small">رایگان و بدون ایمیل؛ با رونوشت خصوصی دو پرونده رسمی.</p>' : ''}`) : ''}`;
    foot.innerHTML = `<div class="in-dots">${BEATS.map((_, k) => `<button data-in="${k}" aria-label="بخش ${k + 1}" class="${k === i ? 'on' : k < i ? 'done' : ''}"></button>`).join('')}</div>
      <span class="small muted">${last ? '' : 'کلیک یا ← برای ادامه'}</span><button class="btn sm" data-in="skip">رد کردن</button>`;
    clearTimeout(timer); if (!last) timer = setTimeout(next, i === 0 ? 5200 : 4800);
  };
  const next = () => { if (i < BEATS.length - 1) { i++; show(); } };
  const key = (e) => { if (['ArrowLeft', ' ', 'Enter', 'PageDown'].includes(e.key)) { e.preventDefault(); next(); } else if (e.key === 'ArrowRight' && i) { i--; show(); } else if (e.key === 'Escape') close(); };
  el.onclick = (e) => { const t = e.target.closest('[data-in]'); if (!t) return next(); const v = t.dataset.in;
    if (v === 'skip' || v === 'desk') close(); else if (v === 'go') close(true); else if (v === 'register' || v === 'login') close(v); else { i = Number(v); show(); } };
  document.addEventListener('keydown', key);
  el.hidden = false; show();
}
setTimeout(() => intro(false), 0);
