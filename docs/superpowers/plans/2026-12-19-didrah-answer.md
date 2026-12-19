# Didrah answer — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A verified «پاسخ دیدراه» (diagnosis, problem→action for every problem, timeline, success check, what not to do) shown at the end of every case.
**Architecture:** New model task `synthesize` in the coordinator, same verify-then-store pattern as `analyze`; stored as note `answer`; rendered by the client and the HTML report.
**Tech Stack:** Node 22, node:test, vanilla JS client.
**Spec:** docs/superpowers/specs/2026-12-19-didrah-answer-design.md

## Global Constraints
- Numbers only via `{m:id}` placeholders resolved by `R.renderMetrics`; no bare digits (years and «quoted names» excepted, same regex as analyze).
- Persian RTL copy; no model ids in UI copy; noindex unchanged.
- Scripted fixtures for آوای دشت and قهوه نوا; other cases: task logs NO_MODEL and "run all" still succeeds.

## Review Focus
- Options regenerated after the answer → answer shown as stale with a re-run button, never silently mismatched.
- Answer referencing a finding/option/metric that no longer exists → dropped and listed as rejected, not rendered.
- No decision yet → report tab unchanged; options tab still shows coverage.
- Plan `when` text that is not "ماه N" / "ماه N تا M" → listed under the timeline, not dropped.
- Mobile 390px: answer table and timeline do not overflow.

---

### Task 1: schema + coordinator.synthesize + route
**Files:** Modify `server/agents/schemas.js`, `server/agents/coordinator.js`, `server/routes.js`; Test `tests/answer.test.js`
**Produces:** `C.synthesize(db, project, actor) -> {ok, answer, rejected}`; note `answer` = `{diagnosis, problems:[{id,title,severity,refs,action,owner,when,covered_by,kpi,target_metric}], avoid:[{text,refs}], fallback, options:[titles], t, mode}`; bundle `notes.answer` and `answerStale` (bool).
- [ ] Test: scripted آوای دشت case, run all → `notes.answer.problems.length >= 3`, one problem has `covered_by` not containing the decided option; a fabricated problem with unknown ref is rejected (inject via unit call of `verifyAnswer`).
- [ ] Implement `verifyAnswer(raw, findings, options, metrics) -> {answer, rejected}` (exported for tests) and `synthesize`; add to run `all` after critique and to `run/synthesize`.
- [ ] `npm test` green; commit.

### Task 2: scripted fixtures
**Files:** `data/scripted/avaye-dasht.json`, `data/scripted/nova.json` (key `synthesize`).
- [ ] Write fixtures grounded in each case's findings/metrics; Task 1 test passes for both cases.

### Task 3: UI
**Files:** `web/app.js`, `web/styles.css`, `web/viz.js` (timeline helper `VZ.timeline(rows)`).
- [ ] `answerPanel(b)` after `decisionHero` in tReport; coverage strip in tOptions; kanban card snippet; stale note.
- [ ] Render check at 1280 and 390 (no overflow), ui-smoke and ui-roles pass.

### Task 4: report + ship
**Files:** `server/report.js`, README, then mahsan sync, static demo, meeting page.
- [ ] Report section «۰. پاسخ دیدراه»; full test suite; secret scan; push didrah; sync live; verify live run on an own account.
