'use strict';
// Private workspaces for open sign-up. A new account gets its own copy of each official case as it
// was seeded: brief version 1, the documents, the tables read from them, and the ingest log. Nothing a
// shared user did later (runs, decisions, comments) is copied. The copy is a row-level clone with fresh
// ids, so making an account never calls a model and takes milliseconds.
const R = require('./rules');

const TABLES = [['projects', 'id'], ['briefs', 'id'], ['evidence', 'id'], ['invoice_lines', null], ['campaigns', null], ['named_runs', 'id'], ['agent_runs', 'id']];
const SEED_TASKS = new Set(['ingest', 'extract', 'battery', 'brief']);
const isOfficial = (p) => !p.owner && /^پرونده رسمی/.test(p.kind || '');

function snapshot(db, pid) {
  const raw = db.raw, out = {};
  for (const [t] of TABLES) out[t] = raw.prepare(t === 'projects' ? 'SELECT * FROM projects WHERE id=?' : `SELECT * FROM ${t} WHERE project_id=?`).all(pid);
  out.briefs = out.briefs.filter((b) => Number(b.version) === 1);
  out.agent_runs = out.agent_runs.filter((r) => SEED_TASKS.has(r.task));
  out.named_runs = out.named_runs.filter((r) => out.agent_runs.length && r.t <= out.agent_runs[out.agent_runs.length - 1].t);
  return out;
}
// Taken when the server starts (the hosted copy reseeds right before), so later shared work stays out.
function templates(db) { return db.projects().filter(isOfficial).map((p) => snapshot(db, p.id)); }

function clone(db, snap, owner, who) {
  const ids = new Map(), fresh = (old) => (String(old).match(/^[a-z]+_/) || [''])[0] + Math.random().toString(36).slice(2, 10);
  for (const [t, key] of TABLES) if (key) for (const r of snap[t]) if (!ids.has(r[key])) ids.set(r[key], fresh(r[key]));
  const re = new RegExp([...ids.keys()].map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const fix = (v) => (typeof v === 'string' ? v.replace(re, (m) => ids.get(m)) : v);
  const raw = db.raw; raw.exec('BEGIN');
  try {
    for (const [t] of TABLES) for (const r of snap[t]) { const cols = Object.keys(r); raw.prepare(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => fix(r[c]))); }
    const pid = ids.get(snap.projects[0].id);
    db.setOwner(pid, owner);
    db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who, what: 'رونوشت خصوصی پرونده رسمی برای این حساب ساخته شد؛ بریف نسخه ۱ و اسناد اصلی' });
    raw.exec('COMMIT'); return pid;
  } catch (e) { raw.exec('ROLLBACK'); throw e; }
}
module.exports = { templates, clone, snapshot };
