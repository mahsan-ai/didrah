'use strict';
// «پاسخ دیدراه»: every problem the findings show gets an action; problems no option covers are kept;
// fabricated references and numbers are rejected; a finished sample of case A exists after seeding.
process.env.DIDRAH_LLM = process.env.DIDRAH_LLM || 'scripted';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { open } = require('../server/db');
const { handle } = require('../server/routes');
const { seed } = require('../scripts/seed');
const C = require('../server/agents/coordinator');

test('answer: official case A — diagnosis, every problem, uncovered ones kept, finished sample', async () => {
  const db = open(path.join(os.tmpdir(), `didrah-ans-${process.pid}.sqlite`));
  await seed(db, () => {});
  const ps = db.projects();
  const sample = ps.find((p) => /^نمونه اجراشده/.test(p.kind || ''));
  assert.ok(sample, 'finished sample exists after seeding');
  const s = await handle(db, 'GET', `/api/projects/${sample.id}`);
  assert.ok(s.decision, 'sample has a recorded decision'); assert.ok(s.outputs.length >= 5);
  assert.ok(s.notes.answer && s.notes.answer.problems.length >= 5); assert.equal(s.answerStale, false);
  const A = s.notes.answer;
  assert.ok(A.diagnosis.length > 20);
  const uncovered = A.problems.filter((p) => !p.covered_by.includes(s.decision.option));
  assert.ok(uncovered.length >= 2, 'problems the chosen option does not cover are kept');
  assert.ok(A.problems.some((p) => /کانال سنتی/.test(p.title) && !p.covered_by.length));
  assert.ok(A.problems.every((p) => !/\{m:/.test(p.title + p.action)), 'metrics rendered');
  const kp = A.problems.find((p) => p.kpi && p.target_metric); assert.ok(kp, 'a problem with a KPI and a target');
  assert.ok((s.monitor || []).length >= 1, 'decision carries indicators');
  // fabricated answer: missing finding, missing option, bare number, target of another indicator
  const v = C.verifyAnswer({ diagnosis: 'فروش ۴۰٪ افت کرد', problems: [
    { id: 'x1', title: 'بی‌پشتوانه', severity: 'high', refs: ['f99'], action: 'الف', owner: '', when: '', covered_by: [], kpi: '', target_metric: '' },
    { id: 'x2', title: 'عدد ساختگی ۲۵٪', severity: 'high', refs: ['f1'], action: 'ب', owner: '', when: '', covered_by: [], kpi: '', target_metric: '' },
    { id: 'x3', title: 'درست', severity: 'low', refs: ['f1'], action: 'در ماه ۲ تا ۴ اجرا شود', owner: '', when: 'ماه ۲', covered_by: ['o9', 'o1'], kpi: 'E-13.ind.online_repeat_rate_pct.channel.online.last', target_metric: 'E-13.ind.price_index_vs_category.all.ago12' }],
    avoid: [{ text: 'بدون مدرک', refs: ['f77'] }], fallback: 'o7' }, s.findings, s.options, s.metrics);
  assert.equal(v.answer.diagnosis, ''); assert.deepEqual(v.answer.problems.map((p) => p.id), ['x3']);
  assert.deepEqual(v.answer.problems[0].covered_by, ['o1']); assert.equal(v.answer.problems[0].target_metric, '');
  assert.equal(v.answer.avoid.length, 0); assert.equal(v.answer.fallback, '');
  assert.ok(v.rejected.length >= 6);
  // options regenerated → answer marked stale
  const live = ps.find((p) => p.org === 'آوای دشت' && /^پرونده رسمی/.test(p.kind));
  const r = await handle(db, 'POST', `/api/projects/${live.id}/run/all`, { who: 'آزمون' });
  assert.ok(r.bundle.notes.answer); assert.equal(r.bundle.answerStale, false);
  db.raw.prepare("UPDATE options SET data=json_set(data,'$.title','عنوان تازه') WHERE project_id=? AND id='o2'").run(live.id);
  const after = await handle(db, 'GET', `/api/projects/${live.id}`);
  assert.equal(after.answerStale, true);
  // report carries the answer as its first section
  const rep = await handle(db, 'GET', `/api/projects/${sample.id}/report.html`);
  assert.ok(rep.html.includes('پاسخ دیدراه'));
  db.close();
});
