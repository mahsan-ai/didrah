'use strict';
// Browser check of sign-in and the two role views: the brand manager sees only
// their brand, lands on their desk and records the decision under their own name;
// the strategist prepares but gets no decision button.
process.env.DIDRAH_LLM = process.env.DIDRAH_LLM || 'scripted';
const assert = require('node:assert/strict');
const path = require('path'), os = require('os');
const R = path.join(__dirname, '..');
const { createServer } = require(R + '/server'); const { seed } = require(R + '/scripts/seed');
const { chromium } = require('playwright');
const OUT = path.join(R, 'docs', 'screenshots') + '/';
(async () => {
  const s = createServer(path.join(os.tmpdir(), 'roles-' + Date.now() + '.sqlite'), { auth: true }); await seed(s.db, () => {});
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ viewport: { width: 1360, height: 860 } });
  await ctx.addInitScript(() => { localStorage.setItem('didrah-intro', '1'); sessionStorage.setItem('didrah-intro', '1'); });
  const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/fonts|401|403/.test(m.text())) errs.push(m.text()); });
  await p.goto(base); await p.waitForSelector('#loginform'); await p.screenshot({ path: OUT + '40-sign-in.png' });
  // strategist prepares Avaye Dasht
  await p.click('[data-u="strategist"]'); await p.click('#loginform [type=submit]'); await p.waitForSelector('.who-card');
  const api = (m, u, body) => p.evaluate(async ([m, u, body]) => (await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json(), [m, u, body]);
  const list = await api('GET', '/api/projects'); const pid = list.find((x) => x.org === 'آوای دشت' && /^پرونده رسمی/.test(x.kind)).id;
  await p.click(`#rail [data-a="open"][data-p="${pid}"]`); await p.waitForTimeout(600);
  let bb = await api('GET', `/api/projects/${pid}`);
  for (const d of (bb.dataIssues || []).filter((x) => !x.resolution)) await api('POST', `/api/projects/${pid}/data-decision`, { evidence: d.ev, choice: 'recompute' });
  await api('POST', `/api/projects/${pid}/run/all`, {});
  await p.reload(); await p.waitForSelector('.who-card'); await p.click('[data-a="tab"][data-t="options"]'); await p.waitForTimeout(500);
  assert.equal(await p.locator('[data-a="pick"]').count(), 0, 'strategist has no decision button');
  await p.screenshot({ path: OUT + '41-strategist-options.png' });
  // manager
  await p.click('[data-a="logout"]'); await p.waitForSelector('#loginform');
  await p.click('[data-u="avaye"]'); await p.click('#loginform [type=submit]'); await p.waitForSelector('.who-card');
  const rail = await p.textContent('#rail'); assert.ok(!rail.includes('قهوه نوا') && !rail.includes('پاکان'), 'manager sees only their brand');
  await p.waitForSelector('text=میز مدیر'); await p.screenshot({ path: OUT + '42-manager-desk.png' });
  await p.click('[data-a="tab"][data-t="options"]'); await p.click('[data-a="pick"] >> nth=0'); await p.waitForSelector('#decform');
  assert.equal(await p.inputValue('#dc-who'), 'کاوه صدری');
  await p.fill('#dc-why', 'آزمون مرورگر');
  await p.screenshot({ path: OUT + '43-manager-decision.png' });
  await p.click('#decform [type=submit]'); await p.waitForSelector('.dhero:has-text("تصمیم ثبت‌شده")');
  assert.ok((await p.textContent('#main')).includes('کاوه صدری'));
  assert.deepEqual(errs, []); console.log('✓ sign-in and role views');
  await b.close(); s.close(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
