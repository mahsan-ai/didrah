'use strict';
// Builds a static, view-only copy of the desk for a website: node scripts/build-static.js --scripted <outdir>
// The real server code is replayed with recorded model output, and every state a visitor can reach
// (seed -> data decision -> run -> decision per option) is written as JSON. web/static-api.js then
// answers the app's /api calls from those files. Approvals and conflict choices are applied in the
// browser with the same rules; anything else is refused with a note that this copy is view-only.
process.env.DIDRAH_LLM = 'scripted';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv.filter((a) => !a.startsWith('--')).slice(2)[0] || path.join(ROOT, 'dist', 'static'));
const { open } = require('../server/db');
const { handle } = require('../server/routes');
const { seed } = require('./seed');

const WHO = 'مدیر پروژه';
const write = (rel, obj) => { const f = path.join(OUT, 'data', rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(obj)); };
// ids come from Math.random; a fixed sequence per replay keeps every id identical across states
let seedN = 1; const rnd = () => { seedN = (seedN * 16807) % 2147483647; return (seedN - 1) / 2147483646; };
Math.random = rnd;
async function freshDb() {
  seedN = 20261217;
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'didrah-static-')), 'db.sqlite');
  const db = open(f); await seed(db, () => {}); return db;
}
const byOrg = (list) => Object.fromEntries(list.map((p) => [p.org, p.id]));

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  // static app files
  fs.cpSync(path.join(ROOT, 'web'), OUT, { recursive: true });
  let html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
  html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex, nofollow">').replace('<title>دیدراه</title>', '<title>دیدراه • نسخه آنلاین</title>');
  html = html.replace('<script src="app.js"></script>', '<script src="static-api.js"></script>\n<script src="app.js"></script>');
  fs.writeFileSync(path.join(OUT, 'index.html'), html);

  const db0 = await freshDb();
  const projects = await handle(db0, 'GET', '/api/projects');
  write('projects.json', projects);
  write('system.json', await handle(db0, 'GET', '/api/system'));
  write('evaluation.json', await handle(db0, 'GET', '/api/system/evaluation'));
  const ids = byOrg(projects); const manifest = {};

  for (const p of projects) {
    const st = {}; manifest[p.id] = st;
    const save = async (db, name, extra) => {
      const id = byOrg(await handle(db, 'GET', '/api/projects'))[p.org];
      const b = await handle(db, 'GET', `/api/projects/${id}`);
      const fix = (o) => JSON.parse(JSON.stringify(o).split(id).join(p.id)); // ids are deterministic; this is only a guard
      write(`p/${p.id}/${name}.json`, { bundle: fix(b), ...(extra ? fix(extra) : {}) });
      if (b.decision) { try { write(`p/${p.id}/${name}.report.json`, fix(await handle(db, 'GET', `/api/projects/${id}/report.html`))); } catch (e) { /* no report */ } }
      st[name] = true; return { id, b };
    };
    const replay = async (steps) => { // fresh database, then the given steps in order
      const db = await freshDb(); const id = byOrg(await handle(db, 'GET', '/api/projects'))[p.org]; let last = null;
      for (const s of steps) last = await s(db, id);
      return { db, last };
    };
    const dd = async (db, id) => { const b = await handle(db, 'GET', `/api/projects/${id}`); for (const d of (b.dataIssues || []).filter((x) => !x.resolution)) await handle(db, 'POST', `/api/projects/${id}/data-decision`, { evidence: d.ev, choice: 'recompute', who: WHO }); };
    const run = async (db, id) => handle(db, 'POST', `/api/projects/${id}/run/all`, { who: WHO });

    const { db: d0 } = await replay([]); const { b: b0 } = await save(d0, 's0');
    // evidence detail for every document
    for (const e of b0.evidence) { const id = byOrg(await handle(d0, 'GET', '/api/projects'))[p.org]; write(`p/${p.id}/ev/${e.id}.json`, JSON.parse(JSON.stringify(await handle(d0, 'GET', `/api/projects/${id}/evidence/${e.id}`)).split(id).join(p.id))); }
    const needsDd = (b0.dataIssues || []).some((x) => !x.resolution);
    if (needsDd) { const { db } = await replay([dd]); await save(db, 'dd'); }
    if (!b0.sufficiency.canAnalyze) continue;
    const pre = needsDd ? [dd] : [];
    const { db: dr, last: rr } = await replay([...pre, run]);
    if (!rr || !rr.result || rr.result.ok === false) continue;
    const { b: br } = await save(dr, 'run', { result: rr.result });
    for (const o of br.options) {
      const { db } = await replay([...pre, run, (dbx, id) => handle(dbx, 'POST', `/api/projects/${id}/decision`, { option: o.id, by: 'مدیرعامل', rationale: 'انتخاب در نسخه نمایشی' })]);
      await save(db, 'dec-' + o.id);
    }
  }
  write('manifest.json', manifest);
  void ids;
  console.log('static build:', OUT, Object.entries(manifest).map(([k, v]) => `${k}: ${Object.keys(v).join(',')}`).join(' | '));
})().catch((e) => { console.error(e); process.exit(1); });
