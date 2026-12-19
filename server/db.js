'use strict';
// SQLite storage. Every table that holds project data carries project_id, and
// every query in routes.js filters by it: project isolation is enforced here,
// not by the model.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, org TEXT, problem TEXT, track TEXT, kind TEXT, created TEXT, criteria TEXT);
CREATE TABLE IF NOT EXISTS briefs (id TEXT PRIMARY KEY, project_id TEXT, version INTEGER, created TEXT, data TEXT);
CREATE TABLE IF NOT EXISTS evidence (id TEXT PRIMARY KEY, project_id TEXT, label TEXT, name TEXT, type TEXT, kind TEXT, source TEXT, date TEXT, status TEXT, synthetic INTEGER, text TEXT, data TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS findings (id TEXT, project_id TEXT, run_id TEXT, data TEXT, PRIMARY KEY(project_id, id));
CREATE TABLE IF NOT EXISTS options (id TEXT, project_id TEXT, run_id TEXT, data TEXT, PRIMARY KEY(project_id, id));
CREATE TABLE IF NOT EXISTS resolutions (project_id TEXT, key TEXT, data TEXT, PRIMARY KEY(project_id,key));
CREATE TABLE IF NOT EXISTS decisions (id TEXT PRIMARY KEY, project_id TEXT, t TEXT, data TEXT);
CREATE TABLE IF NOT EXISTS outputs (id TEXT PRIMARY KEY, project_id TEXT, key TEXT, version INTEGER, status TEXT, data TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, project_id TEXT, t TEXT, author TEXT, text TEXT, output_id TEXT);
CREATE TABLE IF NOT EXISTS changes (id TEXT PRIMARY KEY, project_id TEXT, t TEXT, data TEXT);
CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, project_id TEXT, t TEXT, who TEXT, what TEXT);
CREATE TABLE IF NOT EXISTS agent_runs (id TEXT PRIMARY KEY, project_id TEXT, t TEXT, task TEXT, agent TEXT, mode TEXT, status TEXT, summary TEXT, data TEXT);
CREATE TABLE IF NOT EXISTS notes (project_id TEXT, key TEXT, data TEXT, PRIMARY KEY(project_id,key));
CREATE TABLE IF NOT EXISTS invoice_lines (project_id TEXT NOT NULL, evidence_id TEXT, invoice_id TEXT, date TEXT, day INTEGER, week INTEGER, month TEXT, customer_id TEXT, channel TEXT, region TEXT, distributor TEXT, sku TEXT, qty INTEGER, unit_price_minor INTEGER, discount_pct REAL, promo_id TEXT);
CREATE INDEX IF NOT EXISTS il_proj_day ON invoice_lines(project_id, day);
CREATE INDEX IF NOT EXISTS il_proj_sku_week ON invoice_lines(project_id, sku, week);
CREATE TABLE IF NOT EXISTS campaigns (project_id TEXT NOT NULL, evidence_id TEXT, promo_id TEXT, name TEXT, type TEXT, mechanic TEXT, sku TEXT, channels TEXT, start TEXT, end TEXT, start_day INTEGER, end_day INTEGER, discount_pct REAL, budget_minor INTEGER);
CREATE TABLE IF NOT EXISTS named_runs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, t TEXT, family TEXT, status TEXT, data TEXT);
-- import profiles hold only a source system's column layout (no data), so they are shared across projects
CREATE TABLE IF NOT EXISTS experiments (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, t TEXT, status TEXT, data TEXT);
CREATE TABLE IF NOT EXISTS import_profiles (signature TEXT PRIMARY KEY, kind TEXT, t TEXT, data TEXT);
-- open sign-up: an account made on the sign-in page, and which projects belong to it (no row = shared case)
CREATE TABLE IF NOT EXISTS accounts (username TEXT PRIMARY KEY, name TEXT, salt TEXT, hash TEXT, role TEXT, created TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS owners (project_id TEXT PRIMARY KEY, owner TEXT);
`;

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  // migration: findings and options were once keyed by id alone, so two projects
  // could not both have an "f1". Rebuild them keyed by (project, id).
  for (const t of ['findings', 'options']) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all();
    if (cols.length && cols.find((c) => c.name === 'id').pk === 1 && !cols.find((c) => c.name === 'project_id').pk) {
      db.exec(`ALTER TABLE ${t} RENAME TO ${t}_old; CREATE TABLE ${t} (id TEXT, project_id TEXT, run_id TEXT, data TEXT, PRIMARY KEY(project_id, id)); INSERT INTO ${t} SELECT id, project_id, run_id, data FROM ${t}_old; DROP TABLE ${t}_old;`);
    }
  }
  db.exec(SCHEMA);
  const q = (sql) => db.prepare(sql);
  const J = (row) => row ? ({ ...row, ...JSON.parse(row.data || '{}') }) : null;   // spread: the json is the record
  const JD = (row) => row ? ({ ...row, data: JSON.parse(row.data || '{}') }) : null; // nested: data stays an object
  return {
    raw: db,
    close: () => db.close(),
    // projects
    projects: () => q('SELECT p.*, o.owner FROM projects p LEFT JOIN owners o ON o.project_id = p.id ORDER BY p.created').all().map(r => ({ ...r, criteria: JSON.parse(r.criteria || 'null') })),
    project: (id) => { const r = q('SELECT p.*, o.owner FROM projects p LEFT JOIN owners o ON o.project_id = p.id WHERE p.id=?').get(id); return r ? { ...r, criteria: JSON.parse(r.criteria || 'null') } : null; },
    setOwner: (pid, owner) => q('INSERT OR REPLACE INTO owners VALUES (?,?)').run(pid, owner),
    // sign-up accounts
    account: (u) => q('SELECT * FROM accounts WHERE username=?').get(u) || null,
    insertAccount: (a) => q('INSERT INTO accounts VALUES (?,?,?,?,?,?,?)').run(a.username, a.name, a.salt, a.hash, a.role, a.created, a.ip || ''),
    setAccountRole: (u, role) => q('UPDATE accounts SET role=? WHERE username=?').run(role, u),
    accountsSince: (iso) => q('SELECT COUNT(*) AS n FROM accounts WHERE created > ?').get(iso).n,
    accountsFromIpSince: (ip, iso) => q('SELECT COUNT(*) AS n FROM accounts WHERE ip = ? AND created > ?').get(ip, iso).n,
    accountCount: () => q('SELECT COUNT(*) AS n FROM accounts').get().n,
    insertProject: (p) => q('INSERT INTO projects VALUES (?,?,?,?,?,?,?)').run(p.id, p.org, p.problem, p.track, p.kind, p.created, JSON.stringify(p.criteria || null)),
    setCriteria: (pid, c) => q('UPDATE projects SET criteria=? WHERE id=?').run(JSON.stringify(c), pid),
    // briefs
    briefs: (pid) => q('SELECT * FROM briefs WHERE project_id=? ORDER BY version').all(pid).map(r => JD(r)),
    insertBrief: (b) => q('INSERT INTO briefs VALUES (?,?,?,?,?)').run(b.id, b.project_id, b.version, b.created, JSON.stringify(b.data)),
    // evidence
    evidence: (pid) => q('SELECT * FROM evidence WHERE project_id=? ORDER BY created').all(pid).map(r => JD(r)),
    evidenceOne: (pid, eid) => JD(q('SELECT * FROM evidence WHERE project_id=? AND id=?').get(pid, eid)),
    insertEvidence: (e) => q('INSERT INTO evidence VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(e.id, e.project_id, e.label, e.name, e.type, e.kind, e.source, e.date, e.status, e.synthetic ? 1 : 0, e.text, JSON.stringify(e.data || {}), e.created),
    updateEvidence: (e) => q('UPDATE evidence SET kind=?, status=?, data=? WHERE project_id=? AND id=?').run(e.kind, e.status, JSON.stringify(e.data || {}), e.project_id, e.id),
    // findings / options (replaced per run)
    findings: (pid) => q('SELECT * FROM findings WHERE project_id=?').all(pid).map(r => J(r)),
    replaceFindings: (pid, runId, list) => { q('DELETE FROM findings WHERE project_id=?').run(pid); const s = q('INSERT INTO findings VALUES (?,?,?,?)'); list.forEach(f => s.run(f.id, pid, runId, JSON.stringify(f))); },
    options: (pid) => q('SELECT * FROM options WHERE project_id=?').all(pid).map(r => J(r)),
    replaceOptions: (pid, runId, list) => { q('DELETE FROM options WHERE project_id=?').run(pid); const s = q('INSERT INTO options VALUES (?,?,?,?)'); list.forEach(o => s.run(o.id, pid, runId, JSON.stringify(o))); },
    // resolutions
    resolutions: (pid) => Object.fromEntries(q('SELECT * FROM resolutions WHERE project_id=?').all(pid).map(r => [r.key, JSON.parse(r.data)])),
    setResolution: (pid, key, data) => q('INSERT OR REPLACE INTO resolutions VALUES (?,?,?)').run(pid, key, JSON.stringify(data)),
    // decisions
    decisions: (pid) => q('SELECT * FROM decisions WHERE project_id=? ORDER BY t').all(pid).map(r => J(r)),
    insertDecision: (d) => q('INSERT INTO decisions VALUES (?,?,?,?)').run(d.id, d.project_id, d.t, JSON.stringify(d)),
    // outputs
    outputs: (pid) => q('SELECT * FROM outputs WHERE project_id=? ORDER BY created').all(pid).map(r => J(r)),
    outputOne: (pid, oid) => J(q('SELECT * FROM outputs WHERE project_id=? AND id=?').get(pid, oid)),
    insertOutput: (o) => q('INSERT INTO outputs VALUES (?,?,?,?,?,?,?)').run(o.id, o.project_id, o.key, o.version, o.status, JSON.stringify(o), o.created),
    updateOutput: (o) => q('UPDATE outputs SET status=?, data=? WHERE project_id=? AND id=?').run(o.status, JSON.stringify(o), o.project_id, o.id),
    // comments / changes / audit / runs
    comments: (pid) => q('SELECT * FROM comments WHERE project_id=? ORDER BY t').all(pid),
    insertComment: (c) => q('INSERT INTO comments VALUES (?,?,?,?,?,?)').run(c.id, c.project_id, c.t, c.author, c.text, c.output_id || null),
    changes: (pid) => q('SELECT * FROM changes WHERE project_id=? ORDER BY t').all(pid).map(r => J(r)),
    insertChange: (c) => q('INSERT INTO changes VALUES (?,?,?,?)').run(c.id, c.project_id, c.t, JSON.stringify(c)),
    audit: (pid) => q('SELECT * FROM audit WHERE project_id=? ORDER BY t').all(pid),
    insertAudit: (a) => q('INSERT INTO audit VALUES (?,?,?,?,?)').run(a.id, a.project_id, a.t, a.who, a.what),
    runs: (pid) => q('SELECT * FROM agent_runs WHERE project_id=? ORDER BY t').all(pid).map(r => JD(r)),
    insertRun: (r) => q('INSERT INTO agent_runs VALUES (?,?,?,?,?,?,?,?,?)').run(r.id, r.project_id, r.t, r.task, r.agent, r.mode, r.status, r.summary, JSON.stringify(r.data || {})),
    insertInvoiceLines: (pid, eid, rows) => {
      const st = q('INSERT INTO invoice_lines VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
      db.exec('BEGIN'); try { rows.forEach((r) => st.run(pid, eid, r.invoice_id, r.date, r.day, r.week, r.month, r.customer_id, r.channel, r.region, r.distributor, r.sku, r.qty, r.unit_price_minor, r.discount_pct, r.promo_id)); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    insertCampaigns: (pid, eid, rows) => { const st = q('INSERT INTO campaigns VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'); rows.forEach((c) => st.run(pid, eid, c.promo_id, c.name, c.type, c.mechanic, c.sku, JSON.stringify(c.channels), c.start, c.end, c.start_day, c.end_day, c.discount_pct, c.budget_minor)); },
    // Every operational query must bind the active project. The SQL templates
    // all contain ':pid'; a template without it is refused.
    scoped: (pid, sql, params = {}) => { if (!/project_id\s*=\s*:pid/.test(sql)) throw new Error('query without project scope refused'); return q(sql).all({ ...params, pid }); },
    namedRuns: (pid) => q('SELECT * FROM named_runs WHERE project_id=? ORDER BY t').all(pid).map(r => JD(r)),
    insertNamedRun: (r) => q('INSERT INTO named_runs VALUES (?,?,?,?,?,?)').run(r.id, r.project_id, r.t, r.family, r.status, JSON.stringify(r.data)),
    profile: (sig) => { const r = q('SELECT * FROM import_profiles WHERE signature=?').get(sig); return r ? { ...r, data: JSON.parse(r.data) } : null; },
    saveProfile: (sig, kind, data) => q('INSERT OR REPLACE INTO import_profiles VALUES (?,?,?,?)').run(sig, kind, new Date().toISOString(), JSON.stringify(data)),
    experiments: (pid) => q('SELECT * FROM experiments WHERE project_id=? ORDER BY t').all(pid).map(r => JD(r)),
    experiment: (pid, id) => JD(q('SELECT * FROM experiments WHERE project_id=? AND id=?').get(pid, id)),
    saveExperiment: (x) => q('INSERT OR REPLACE INTO experiments VALUES (?,?,?,?,?)').run(x.id, x.project_id, x.t, x.status, JSON.stringify(x.data)),
    note: (pid, key) => { const r = q('SELECT data FROM notes WHERE project_id=? AND key=?').get(pid, key); return r ? JSON.parse(r.data) : null; },
    setNote: (pid, key, data) => q('INSERT OR REPLACE INTO notes VALUES (?,?,?)').run(pid, key, JSON.stringify(data)),
  };
}
module.exports = { open };
