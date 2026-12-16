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
    return { call, login: (username, password = 'didrah') => call('POST', '/api/login', { username, password }) };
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
