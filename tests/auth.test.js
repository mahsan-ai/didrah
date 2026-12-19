'use strict';
// Accounts and roles: what each role can see and do is enforced by the server.
// A brand manager never sees another brand's project; the strategist prepares
// but cannot decide or approve; the recorded name is the signed-in person.
process.env.DIDRAH_LLM = process.env.DIDRAH_LLM || 'scripted';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os'); const path = require('node:path');
const { createServer } = require('../server');
const { seed } = require('../scripts/seed');

async function boot() {
  const s = createServer(path.join(os.tmpdir(), `didrah-auth-${process.pid}-${Math.random().toString(36).slice(2)}.sqlite`), { auth: true });
  await seed(s.db, () => {});
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  const client = (cookie = '') => {
    const call = async (method, url, body) => {
      const r = await fetch(base + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      return { status: r.status, body: await r.json() };
    };
    return { call, login: (username, password = username) => call('POST', '/api/login', { username, password }) };
  };
  const close = () => new Promise((r) => { s.closeAllConnections && s.closeAllConnections(); s.close(() => { s.db.close(); r(); }); });
  return { client, close };
}

test('sign-in is required and wrong passwords are refused', async () => {
  const app = await boot();
  try {
    const anon = app.client();
    assert.equal((await anon.call('GET', '/api/projects')).status, 401);
    assert.equal((await anon.call('GET', '/api/me')).status, 401);
    assert.equal((await anon.login('avaye', 'wrong')).status, 401);
    assert.equal((await anon.login('nobody', 'didrah')).status, 401);
    const accounts = (await anon.call('GET', '/api/accounts')).body;
    assert.ok(accounts.length >= 3 && accounts.every((a) => a.username && a.roleFa));
  } finally { await app.close(); }
});

test('a brand manager sees only their own brand; other projects answer 404', async () => {
  const app = await boot();
  try {
    const st = app.client(); await st.login('strategist');
    const all = (await st.call('GET', '/api/projects')).body;
    assert.ok(all.length >= 4, 'strategist sees every project');
    const avaye = all.find((p) => p.org === 'آوای دشت').id;
    const nova = app.client(); assert.equal((await nova.login('nova')).status, 200);
    const mine = (await nova.call('GET', '/api/projects')).body;
    assert.deepEqual([...new Set(mine.map((p) => p.org))], ['قهوه نوا']);
    assert.equal((await nova.call('GET', `/api/projects/${avaye}`)).status, 404);
    assert.equal((await nova.call('GET', `/api/projects/${avaye}/report.html`)).status, 404);
    assert.equal((await nova.call('POST', `/api/projects/${avaye}/comments`, { text: 'x' })).status, 404);
    const ev = (await st.call('GET', `/api/projects/${avaye}`)).body.evidence[0].id;
    assert.equal((await nova.call('GET', `/api/projects/${avaye}/evidence/${ev}`)).status, 404);
  } finally { await app.close(); }
});

test('roles: strategist prepares, manager decides and approves, names come from the session', async () => {
  const app = await boot();
  try {
    const st = app.client(); await st.login('strategist');
    const mg = app.client(); await mg.login('avaye');
    const pid = (await mg.call('GET', '/api/projects')).body[0].id;
    // the manager cannot add data or run agents
    assert.equal((await mg.call('POST', `/api/projects/${pid}/run/all`, {})).status, 403);
    assert.equal((await mg.call('POST', `/api/projects/${pid}/evidence`, { name: 'x.md', content_base64: Buffer.from('x').toString('base64') })).status, 403);
    assert.equal((await mg.call('POST', '/api/projects', { org: 'x', problem: 'y' })).status, 403);
    // the strategist prepares the work
    let b = (await st.call('GET', `/api/projects/${pid}`)).body;
    for (const d of (b.dataIssues || []).filter((x) => !x.resolution)) assert.equal((await st.call('POST', `/api/projects/${pid}/data-decision`, { evidence: d.ev, choice: 'recompute' })).status, 200);
    assert.equal((await st.call('POST', `/api/projects/${pid}/run/all`, {})).status, 200);
    b = (await st.call('GET', `/api/projects/${pid}`)).body; assert.ok(b.options.length);
    // only the manager records the decision; a typed name is ignored
    const dec = { option: b.options[0].id, by: 'someone else', rationale: 'آزمون نقش' };
    const refused = await st.call('POST', `/api/projects/${pid}/decision`, dec);
    assert.equal(refused.status, 403); assert.match(refused.body.error, /مدیر برند/);
    b = (await mg.call('POST', `/api/projects/${pid}/decision`, dec)).body;
    assert.equal(b.decision.by, 'کاوه صدری');
    // strategist sends an output for review but cannot approve it
    const o = b.outputs.find((x) => x.status === 'draft');
    assert.equal((await st.call('POST', `/api/projects/${pid}/outputs/${o.id}/status`, { to: 'in_review' })).status, 200);
    const appr = await st.call('POST', `/api/projects/${pid}/outputs/${o.id}/status`, { to: 'approved', who: 'کاوه صدری' });
    assert.equal(appr.status, 403); assert.match(appr.body.error, /مدیر برند/);
    const r = await mg.call('POST', `/api/projects/${pid}/outputs/${o.id}/status`, { to: 'rejected', who: 'جعلی' });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
    assert.ok(r.body.audit.some((a) => a.who === 'کاوه صدری' && /ردشده/.test(a.what)));
    assert.ok(!r.body.audit.some((a) => a.who === 'جعلی' || a.who === 'someone else'));
    // signing out ends the session
    await mg.call('POST', '/api/logout');
    assert.equal((await mg.call('GET', '/api/projects')).status, 401);
  } finally { await app.close(); }
});

test('open sign-up: a new account works only in its own copies of the official cases', async () => {
  const app = await boot();
  try {
    const anon = app.client();
    const info = (await anon.call('GET', '/api/signup')).body;
    assert.equal(info.open, true); assert.equal(info.cases, 2);
    assert.equal((await anon.call('POST', '/api/register', { name: 'آزمون', username: 'Bad Name', password: '12345678' })).status, 400);
    assert.equal((await anon.call('POST', '/api/register', { name: 'آزمون', username: 'tester', password: 'short' })).status, 400);
    assert.equal((await anon.call('POST', '/api/register', { name: 'آزمون', username: 'avaye', password: '12345678' })).status, 409);
    const me = app.client();
    const r = await me.call('POST', '/api/register', { name: 'مهمان آزمون', username: 'tester', password: 'a-long-pass' });
    assert.equal(r.status, 200); assert.equal(r.body.user.own, true); assert.equal(r.body.user.role, 'strategist');
    assert.equal((await anon.call('POST', '/api/register', { name: 'دیگری', username: 'tester', password: 'a-long-pass' })).status, 409);
    // its workspace: two private copies, same documents and the same data check, nothing shared,
    // plus a finished copy of case A built from the recorded run, so outputs are visible without spending API
    const every = (await me.call('GET', '/api/projects')).body;
    const samples = every.filter((p) => /^نمونه اجراشده/.test(p.kind)); assert.equal(samples.length, 2, 'a finished sample of each official case'); const sample = samples.find((p) => p.org === 'آوای دشت');
    const sb = (await me.call('GET', `/api/projects/${sample.id}`)).body;
    assert.ok(sb.decision && sb.outputs.length && sb.notes.answer.problems.length, 'sample has decision, outputs and the answer');
    const mine = every.filter((p) => !samples.includes(p));
    assert.deepEqual(mine.map((p) => p.org).sort(), ['آوای دشت', 'پاکان'].sort());
    const shared = app.client(); await shared.login('strategist');
    const all = (await shared.call('GET', '/api/projects')).body;
    assert.ok(mine.every((p) => !all.some((q) => q.id === p.id)), 'shared users never see a private copy');
    assert.equal((await me.call('GET', `/api/projects/${all[0].id}`)).status, 404, 'and the private account never sees a shared case');
    const orig = (await shared.call('GET', `/api/projects/${all.find((p) => p.org === 'آوای دشت').id}`)).body;
    const copy = (await me.call('GET', `/api/projects/${mine.find((p) => p.org === 'آوای دشت').id}`)).body;
    assert.equal(copy.evidence.length, orig.evidence.length);
    assert.deepEqual(copy.evidence.map((e) => e.label), orig.evidence.map((e) => e.label));
    assert.ok(copy.evidence.every((e) => !orig.evidence.some((o) => o.id === e.id)), 'fresh ids');
    assert.equal(copy.dataIssues.length, 1); assert.equal(copy.dataIssues[0].check.bad, 15);
    assert.equal(copy.findings.length, 0); assert.equal(copy.decision, null);
    // as strategist it prepares; switching role lets the same person decide, and role limits still hold
    const pid = copy.project.id;
    assert.equal((await me.call('POST', `/api/projects/${pid}/data-decision`, { evidence: copy.dataIssues[0].ev, choice: 'recompute' })).status, 200);
    assert.equal((await me.call('POST', `/api/projects/${pid}/run/all`, {})).status, 200);
    assert.equal((await me.call('POST', `/api/projects/${pid}/decision`, { option: 'o1', rationale: 'x' })).status, 403);
    assert.equal((await me.call('POST', '/api/me/role', { role: 'manager' })).body.role, 'manager');
    assert.equal((await me.call('POST', `/api/projects/${pid}/run/all`, {})).status, 403);
    const d = await me.call('POST', `/api/projects/${pid}/decision`, { option: 'o1', rationale: 'آزمون', by: 'someone else' });
    assert.equal(d.status, 200); assert.equal(d.body.decision.by, 'مهمان آزمون');
    // the shared case is untouched
    assert.equal((await shared.call('GET', `/api/projects/${orig.project.id}`)).body.findings.length, 0);
    // a project it creates is its own too
    const np = await me.call('POST', '/api/me/role', { role: 'strategist' });
    assert.equal(np.body.role, 'strategist');
    const made = await me.call('POST', '/api/projects', { org: 'برند من', problem: 'آزمون' });
    assert.equal(made.status, 200);
    assert.ok(!(await shared.call('GET', '/api/projects')).body.some((p) => p.id === made.body.project.id));
    assert.equal((await me.call('GET', '/api/projects')).body.length, 5); // two copies, two finished samples, its own
    // built-in accounts cannot switch roles; a new session signs in with the chosen password
    assert.equal((await shared.call('POST', '/api/me/role', { role: 'manager' })).status, 403);
    assert.equal((await app.client().login('tester', 'a-long-pass')).status, 200);
    assert.equal((await app.client().login('tester', 'wrong-pass')).status, 401);
  } finally { await app.close(); }
});
