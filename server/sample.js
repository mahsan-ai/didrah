'use strict';
// A finished copy of each official case, so anyone can open a case that has already been through
// every step and see its outputs without running anything or spending API budget. It is a fresh copy
// of the case driven through the normal routes with the recorded model run; each human step is
// signed «نمونه» so it never passes as a real person's decision.
const R = require('./rules');
const WS = require('./workspace');
const KIND = (snap) => 'نمونه اجراشده • پرونده ' + ((String(snap.projects[0].kind || '').match(/پرونده رسمی\s*(\S+)/) || [])[1] || '');
const WHY = { 'آوای دشت': 'بیشترین پشتوانه شواهد را دارد و تنها مدرکی را به کار می‌گیرد که رقبا ندارند', 'پاکان': 'دارایی واقعی برند اعتماد خانوادگی است و این گزینه آن را نگه می‌دارد' };
const iso = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

async function build(db, snap, owner, who) {
  const { handle } = require('./routes');
  const pid = WS.clone(db, snap, owner, who);
  db.raw.prepare('UPDATE projects SET kind=? WHERE id=?').run(KIND(snap), pid);
  if (!owner) db.raw.prepare('DELETE FROM owners WHERE project_id=?').run(pid);
  const P = `/api/projects/${pid}`; const by = (r) => `${r} (نمونه)`;
  let b = await handle(db, 'GET', P);
  for (const d of b.dataIssues) b = await handle(db, 'POST', `${P}/data-decision`, { evidence: d.ev, choice: 'recompute', who: by('مدیر مالی'), note: 'ردیف‌ها از تعداد × قیمت بازسازی شد' });
  const r = await handle(db, 'POST', `${P}/run/all`, { who: by('مدیر پروژه') }); b = r.bundle;
  if (!b.options.length) return pid;
  for (const c of b.conflicts.filter((x) => !x.resolution)) b = await handle(db, 'POST', `${P}/conflicts`, { key: c.key, choice: 'limit', who: by('مدیر پروژه') });
  const o = b.options[0];
  b = await handle(db, 'POST', `${P}/decision`, { option: o.id, by: by('مدیرعامل'), rationale: WHY[snap.projects[0].org] || 'بیشترین پشتوانه شواهد', owner: 'مدیر بازاریابی', review_date: iso(90), indicators: (o.indicators || []).map((i) => i.metric) });
  for (const x of b.outputs) b = await handle(db, 'POST', `${P}/outputs/${x.id}/status`, { to: 'in_review', who: by('مدیر پروژه') });
  for (const x of b.outputs.filter((y) => y.key === 'positioning')) b = await handle(db, 'POST', `${P}/outputs/${x.id}/status`, { to: 'approved', who: by('مدیر برند') });
  db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who: who || 'سیستم', what: 'نمونه اجراشده ساخته شد: همه گام‌ها با اجرای ضبط‌شده مدل و تصمیم‌های نمونه؛ بدون مصرف API' });
  return pid;
}
const officialSnaps = (db) => db.projects().filter((x) => !x.owner && /^پرونده رسمی/.test(x.kind || '')).map((p) => WS.snapshot(db, p.id));
module.exports = { build, officialSnaps };
