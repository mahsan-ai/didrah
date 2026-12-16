'use strict';
// View-only website copy: answers the app's /api calls from pre-built JSON (scripts/build-static.js).
// Only loaded by the static build; the real app talks to the Node server.
(() => {
  const RO = 'این نسخه آنلاین فقط برای دیدن است و چیزی ثبت نمی‌کند. اجرای کامل: نسخه محلی با npm run demo.';
  const get = (f) => fetch('data/' + f).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
  const res = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const ro = () => res({ error: RO }, 403);
  const cur = {}; // project id -> { state, bundle }
  let manifest = null;
  const real = window.fetch.bind(window);
  const APPROVAL_NEXT = { draft: ['in_review'], in_review: ['approved', 'rejected', 'draft'], approved: ['needs_review'], rejected: ['draft'], needs_review: ['in_review', 'draft'], superseded: [] };
  async function bundleOf(pid) {
    if (!cur[pid]) cur[pid] = { state: 's0', bundle: (await get(`p/${pid}/s0.json`)).bundle };
    return cur[pid];
  }
  async function go(pid, state, patch) {
    if (!manifest) manifest = await get('manifest.json');
    if (!manifest[pid] || !manifest[pid][state]) return null;
    const j = await get(`p/${pid}/${state}.json`); if (patch) patch(j.bundle);
    cur[pid] = { state, bundle: j.bundle }; return j;
  }
  async function api(method, url, body) {
    const seg = url.split('?')[0].split('/').filter(Boolean); // api, projects, pid, sub, ...
    if (method === 'GET' && url === '/api/me') return res({ username: 'guest', name: 'بازدیدکننده', role: 'strategist', roleFa: 'نسخه نمایشی', orgs: '*', noAuth: true });
    if (method === 'GET' && url === '/api/accounts') return res([]);
    if (method === 'GET' && url === '/api/system') return res(await get('system.json'));
    if (method === 'GET' && url === '/api/system/evaluation') return res(await get('evaluation.json'));
    if (method === 'GET' && url === '/api/projects') return res(await get('projects.json'));
    if (seg[1] !== 'projects' || !seg[2]) return ro();
    const pid = seg[2], sub = seg[3];
    if (method === 'GET' && !sub) return res((await bundleOf(pid)).bundle);
    if (method === 'GET' && sub === 'evidence' && seg[4]) return res(await get(`p/${pid}/ev/${seg[4]}.json`));
    if (method === 'GET' && sub === 'report.html') { const c = await bundleOf(pid); try { return res(await get(`p/${pid}/${c.state}.report.json`)); } catch (e) { return res({ error: 'گزارش فقط پس از تصمیم انسانی ساخته می‌شود' }, 409); } }
    if (method !== 'POST') return ro();
    if (sub === 'data-decision') { const j = await go(pid, 'dd'); return j ? res(j.bundle) : ro(); }
    if (sub === 'run') { const c = await bundleOf(pid); const j = c.state === 'run' ? { bundle: c.bundle, result: { ok: true } } : await go(pid, 'run'); return j ? res({ result: j.result || { ok: true }, bundle: j.bundle }) : res({ result: { ok: false, reason: RO }, bundle: c.bundle }); }
    if (sub === 'decision') {
      if (!String(body.by || '').trim()) return res({ error: 'نام تصمیم‌گیر الزامی است' }, 400);
      if (!String(body.rationale || '').trim()) return res({ error: 'دلیل تصمیم الزامی است' }, 400);
      const j = await go(pid, 'dec-' + body.option, (b) => { Object.assign(b.decision, { by: body.by, rationale: body.rationale, owner: body.owner || '', dissent: body.dissent || '', review_date: body.review_date || '' }); });
      return j ? res(j.bundle) : ro();
    }
    if (sub === 'outputs' && seg[5] === 'status') { // same rules as the server: a human name, allowed transitions, no open conflict
      const c = await bundleOf(pid), b = c.bundle, o = b.outputs.find((x) => x.id === seg[4]), to = body.to, who = String(body.who || '').trim();
      if (!o) return res({ error: 'خروجی پیدا نشد' }, 404);
      if ((to === 'approved' || to === 'rejected') && !who) return res({ error: 'نام بازبین برای تأیید یا رد الزامی است' }, 400);
      if (to === 'approved' && b.sufficiency.openConflicts > 0) return res({ error: 'قاعده: پیش از تأیید، تعارض باز شواهد باید با تصمیم انسانی حل شود' }, 409);
      if (!(APPROVAL_NEXT[o.status] || []).includes(to)) return res({ error: 'این انتقال وضعیت مجاز نیست' }, 409);
      o.status = to; (b.audit = b.audit || []).push({ t: new Date().toISOString(), who: who || 'کاربر', what: `${o.title} ← ${to}` });
      return res(b);
    }
    if (sub === 'conflicts') {
      const c = await bundleOf(pid), b = c.bundle, k = b.conflicts.find((x) => x.key === body.key); if (!k) return res({ error: 'تعارض پیدا نشد' }, 404);
      const v = body.choice === 'limit' ? null : k.values.find((x) => x.ev === body.choice);
      k.resolution = { choice: body.choice, value: v ? v.value : null, label: v ? v.label : 'limit', by: body.who || 'کاربر', note: v ? 'منبع منتخب کاربر' : 'هر دو مقدار به‌عنوان محدودیت' };
      b.sufficiency.openConflicts = Math.max(0, b.conflicts.filter((x) => !x.resolution).length);
      return res(b);
    }
    return ro();
  }
  window.fetch = (u, opt) => { const url = typeof u === 'string' ? u : u.url; if (url.startsWith('/api/')) { const m = (opt && opt.method) || 'GET'; let body = {}; try { body = opt && opt.body ? JSON.parse(opt.body) : {}; } catch (e) { /* none */ } return api(m, url, body).catch((e) => res({ error: 'داده نسخه آنلاین بارگذاری نشد: ' + e.message }, 500)); } return real(u, opt); };
  document.addEventListener('DOMContentLoaded', () => {
    const n = document.createElement('div'); n.className = 'static-note';
    n.innerHTML = 'نسخه آنلاین نمایشی • همه چیز قابل دیدن است؛ تأیید و انتخاب فقط در همین مرورگر می‌ماند';
    document.body.appendChild(n);
  });
})();
