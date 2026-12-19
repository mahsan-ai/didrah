'use strict';
const R = require('./rules');
const { ingest } = require('./ingest');
const C = require('./agents/coordinator');
const llm = require('./agents/llm');
const report = require('./report');
const RUNS = require('./runs');
const crypto = require('node:crypto');
const IMP = require('./importer');
const PULSE = require('./pulse');
const EXP = require('./experiments');
const Cal = require('./calendar');

const TRACKS = require('./tracks');

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const need = (v, msg) => { if (v === undefined || v === null || String(v).trim() === '') throw new HttpError(400, msg); return v; };

function bundle(db, pid) {
  const project = db.project(pid); if (!project) throw new HttpError(404, 'پروژه پیدا نشد');
  const g = C.gaps(db, project);
  const outputs = db.outputs(pid);
  const latest = {}; outputs.forEach((o) => { if (!latest[o.key] || latest[o.key].version < o.version) latest[o.key] = o; });
  const decisions = db.decisions(pid);
  return {
    project, track: TRACKS.find((t) => t.id === project.track), briefs: db.briefs(pid), brief: g.brief,
    evidence: g.ev.map((e) => ({ ...e, text: undefined, excerpt: (e.text || '').slice(0, 300) })),
    sufficiency: g.suf, conflicts: g.conflicts, metrics: g.metrics,
    findings: db.findings(pid), options: db.options(pid), criteria: project.criteria,
    decisions, decision: decisions[decisions.length - 1] || null,
    monitor: (() => { const d = decisions[decisions.length - 1]; if (!d || !(d.indicators || []).length) return null; const M = Object.fromEntries(g.metrics.map((m) => [m.id, m]));
      return d.indicators.map((i) => { const m = M[i.id]; if (!m) return { ...i, status: 'missing' }; const moved = Math.abs(m.value - i.value) > 1e-9; const better = i.direction === 'up' ? m.value > i.value : m.value < i.value;
        return { ...i, now: m.value, nowText: m.text, status: !moved ? 'unchanged' : better ? 'better' : 'worse' }; }); })(),
    outputs: Object.values(latest).sort((a, b) => R.OUT_DEFS.findIndex((d) => d.key === a.key) - R.OUT_DEFS.findIndex((d) => d.key === b.key)), allOutputs: outputs,
    comments: db.comments(pid), changes: db.changes(pid), audit: db.audit(pid), runs: db.runs(pid),
    notes: { analysis: db.note(pid, 'analysis'), critique: db.note(pid, 'critique'), answer: db.note(pid, 'answer') },
    answerStale: (() => { const a = db.note(pid, 'answer'); return !!a && a.basis !== C.answerBasis(db.findings(pid), db.options(pid)); })(),
    recorded: !!(C.caseSlug(project) && llm.hasRecorded(C.caseSlug(project), 'analyze')),
    namedRuns: db.namedRuns(pid).slice(-40).reverse(), families: RUNS.FAMILIES,
    operational: (() => { const k = RUNS.known(db, pid); return { skus: k.skus, promos: k.promos }; })(),
    pulse: pulseView(db, project), ...(() => { const experiments = experimentsView(db, project); return { experiments, marketing: marketingView(db, pid, g.ev, experiments.list) }; })(), content: contentView(g.ev),
    dataIssues: (() => { const res = db.resolutions(pid); return g.ev.filter((e) => e.kind === 'panel' && e.data.panel.check && e.data.panel.check.bad).map((e) => ({ ev: e.id, label: e.label, name: e.name, check: e.data.panel.check, columns: e.data.panel.columns, revenueUnit: e.data.panel.revenueUnit, priceUnit: e.data.panel.priceUnit, resolution: res[`panel:${e.id}`] || null })); })(),
    changeRequests: g.ev.filter((e) => e.kind === 'change_request').map((e) => ({ ev: e.id, label: e.label, ...e.data.change, applied: (db.note(pid, 'cr_applied') || {})[e.data.change.id] || null })),
    llm: { mode: llm.MODE, model: llm.MODEL, provider: llm.PROVIDER },
  };
}

// ---------- marketing spend ----------
function marketingView(db, pid, ev, experiments) {
  const M = require('./marketing');
  const live = ev.filter((e) => !(e.data && e.data.otherCase));
  const items = live.filter((e) => e.kind === 'marketing').map((e) => M.read(e.text, e.name)).filter(Boolean);
  const claims = live.flatMap((e) => ((e.data && e.data.claims) || []).map((c) => ({ ...c, label: e.label, ev: e.id })));
  const a = M.analyze(items, claims, experiments);
  if (!items.length && !a.budget) return null;
  // what the paused channel claimed, as a share of real orders, in the test regions before the test
  const ctx = {};
  const H = a.holdbacks[0]; const x = H && experiments.find((e) => e.id === H.id);
  if (x) {
    const d = x.design; const from = d.startDay - d.preWeeks * 7;
    const orders = opRows(db, pid).filter((r) => d.test.includes(r.region) && r.day >= from && r.day < d.startDay && r.sku === d.sku).reduce((s, r) => s + r.qty, 0);
    if (orders) ctx.claimedShare = H.claimedPre / orders;
  }
  return { sources: live.filter((e) => e.kind === 'marketing').map((e) => ({ id: e.id, label: e.label, name: e.name, ...e.data.marketing })), analysis: a, answers: M.answers(a, ctx), ctx };
}

// ---------- content performance ----------
function contentView(ev) {
  const CONTENT = require('./content');
  const items = ev.filter((e) => e.kind === 'content' && !(e.data && e.data.otherCase)).map((e) => { const r = CONTENT.read(e.text, e.name); return r && { evidence: e.label, rows: r.rows, noViews: r.noViews }; }).filter(Boolean);
  if (!items.length) return null;
  const a = CONTENT.analyze(items);
  return { sources: ev.filter((e) => e.kind === 'content').map((e) => ({ id: e.id, label: e.label, name: e.name, ...e.data.content })), analysis: a && { ...a, platforms: a.platforms }, answers: CONTENT.answers(a), minN: CONTENT.MIN_N };
}

// ---------- customer pulse ----------
const caseConf = (project) => { const slug = C.caseSlug(project); return (slug && llm.loadScripted(slug)) || {}; };
function pulseView(db, project) {
  const pid = project.id; const options = db.options(pid); if (!options.length) return null;
  const wording = { ...((caseConf(project).pulse || {}).wording || {}), ...(db.note(pid, 'pulse_wording') || {}) };
  const channels = db.scoped(pid, 'SELECT DISTINCT channel FROM invoice_lines WHERE project_id = :pid ORDER BY channel').map((r) => r.channel).filter(Boolean);
  const instrument = PULSE.instrument({ options, findings: db.findings(pid), channels, wording });
  const ev = db.evidence(pid).filter((e) => e.kind === 'responses').slice(-1)[0];
  const analysis = ev ? PULSE.analyze(ev.text, Object.fromEntries(options.map((o) => [o.id, o.title]))) : null;
  return { instrument, evidence: ev ? { id: ev.id, label: ev.label, name: ev.name, date: ev.date, synthetic: !!ev.synthetic } : null, analysis };
}

// ---------- experiments ----------
function opRows(db, pid) {
  return db.scoped(pid, `SELECT day, customer_id, region, distributor, channel, sku, qty, CASE WHEN unit_price_minor IS NULL THEN NULL ELSE qty * unit_price_minor * (1 - discount_pct / 100.0) END AS net
FROM invoice_lines WHERE project_id = :pid`);
}
function campaignRows(db, pid) { return db.scoped(pid, 'SELECT promo_id, sku, channels, start_day, end_day FROM campaigns WHERE project_id = :pid').map((c) => ({ ...c, channels: JSON.parse(c.channels || '[]') })); }
function experimentsView(db, project) {
  const pid = project.id; const list = db.experiments(pid);
  const rows = list.length ? opRows(db, pid) : [];
  const conf = caseConf(project).experiment || null;
  return {
    defaults: conf ? { ...conf, option: conf.option } : null,
    list: list.map((x) => ({ id: x.id, t: x.t, status: x.status, ...x.data, readout: x.status === 'registered' ? EXP.readout(rows, x.data.design) : null })),
  };
}
function designExperiment(db, pid, body) {
  need(body.name, 'نام آزمون الزامی است'); need(body.action, 'اقدام آزمون الزامی است'); need(body.sku, 'کالا الزامی است');
  const start = Cal.parse(need(body.start, 'تاریخ شروع الزامی است')); if (!start) throw new HttpError(400, 'تاریخ شروع نامعتبر است');
  const weeks = Math.round(Number(body.weeks)); if (!(weeks >= 2 && weeks <= 26)) throw new HttpError(400, 'مدت آزمون باید بین ۲ تا ۲۶ هفته باشد');
  const preWeeks = Math.round(Number(body.preWeeks) || 26); if (!(preWeeks >= 8 && preWeeks <= 52)) throw new HttpError(400, 'دوره پیش از آزمون باید بین ۸ تا ۵۲ هفته باشد');
  const spec = { sku: String(body.sku), channel: EXP.channelList(body.channel || ''), unit: body.unit === 'region' ? 'region' : 'store', startDay: start.day, weeks, preWeeks, seed: String(body.seed || R.uid('seed_')) };
  spec.blackout = EXP.promoWindows(campaignRows(db, pid), spec);
  const rows = opRows(db, pid);
  const cov = rows.reduce((m, r) => Math.max(m, r.day), -Infinity);
  if (!rows.length) throw new HttpError(409, 'برای طراحی آزمون به داده فاکتور نیاز است');
  if (cov < start.day - 7) throw new HttpError(409, 'داده فروش تا نزدیک تاریخ شروع نمی‌رسد؛ دوره پیش از آزمون قابل سنجش نیست');
  const design = EXP.design(rows, spec);
  const input = Object.fromEntries(['name', 'option', 'action', 'metric', 'guardrail', 'sku', 'channel', 'unit', 'start', 'weeks', 'preWeeks', 'seed', 'holdback'].map((k) => [k, k === 'seed' ? spec.seed : body[k] ?? '']));
  return { input, holdback: String(body.holdback || ''), name: String(body.name), option: body.option || '', action: String(body.action), metric: String(body.metric || 'فروش دوهفته‌ای (تعداد)'), guardrail: String(body.guardrail || 'درآمد خالص همان کالا'),
    start: Cal.fmt(start), calendar: start.cal, end: Cal.fmt(Cal.fromDay(design.endDay, start.cal)), design };
}

function newBrief(db, pid, data, version) {
  const b = { id: R.uid('b_'), project_id: pid, version, created: R.nowISO(), data: { objective: '', audience: '', market: '', constraints: '', success: '', scope: '', ...data } };
  db.insertBrief(b); return b;
}

function changeBrief(db, pid, fields, reason, who) {
  need(reason, 'دلیل تغییر الزامی است');
  const briefs = db.briefs(pid); const cur = briefs[briefs.length - 1];
  const changed = Object.keys(fields).filter((k) => k in R.FIELD_FA && String(fields[k] ?? '') !== String(cur.data[k] ?? ''));
  if (!changed.length) throw new HttpError(400, 'تغییری ثبت نشد');
  const nb = newBrief(db, pid, { ...cur.data, ...Object.fromEntries(changed.map((k) => [k, fields[k]])) }, cur.version + 1);
  const aff = R.impacted(changed.map((k) => 'brief.' + k));
  const outputs = db.outputs(pid); const flagged = [];
  aff.forEach((k) => { const os = outputs.filter((o) => o.key === k); const o = os.sort((a, b) => b.version - a.version)[0]; if (o && o.status !== 'needs_review') { const from = o.status; o.status = 'needs_review'; o.flaggedBy = nb.version; o.flaggedFrom = from; db.updateOutput(o); flagged.push(o.title); } });
  const ce = { id: R.uid('c_'), project_id: pid, t: R.nowISO(), who, fields: changed, before: Object.fromEntries(changed.map((k) => [k, cur.data[k]])), after: Object.fromEntries(changed.map((k) => [k, fields[k]])), from: cur.version, to: nb.version, reason, affected: aff.map((k) => R.OUT_DEFS.find((d) => d.key === k).title), flagged };
  db.insertChange(ce);
  db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who, what: `بریف نسخه ${R.fa(nb.version)} ساخته شد (${changed.map((k) => R.FIELD_FA[k]).join('، ')}). ${R.fa(flagged.length)} خروجی نیازمند بازبینی شد؛ هیچ خروجی بازنویسی نشد` });
  return { brief: nb, change: ce };
}

function generateOutputs(db, pid, actor) {
  const project = db.project(pid); const g = C.gaps(db, project);
  const d = db.decisions(pid).slice(-1)[0]; if (!d) throw new HttpError(409, 'هنوز تصمیم انسانی ثبت نشده');
  const o = db.options(pid).find((x) => x.id === d.option); if (!o) throw new HttpError(409, 'گزینه تصمیم پیدا نشد');
  const outputs = db.outputs(pid);
  const made = R.OUT_DEFS.map((def) => {
    const prev = outputs.filter((x) => x.key === def.key).sort((a, b) => b.version - a.version)[0];
    if (prev && prev.status !== 'superseded') { prev.supersededFrom = prev.status; prev.status = 'superseded'; db.updateOutput(prev); }
    const out = { id: R.uid('o_'), project_id: pid, key: def.key, title: def.title, version: prev ? prev.version + 1 : 1, briefVersion: g.brief.version, decision: d.id, option: o.id, status: 'draft', deps: def.deps, created: R.nowISO(), by: actor, basis: { completeness: g.suf.completeness, missing: g.suf.improve.map((i) => i.label) } };
    db.insertOutput(out); return out;
  });
  db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who: actor, what: `پیش‌نویس خروجی‌ها (نسخه ${R.fa(made[0].version)}) از بریف نسخه ${R.fa(g.brief.version)} و تصمیم «${o.title}» ساخته شد` });
  return made;
}

function importPreview(db, pid, name, buf, body) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (!['csv', 'tsv', 'txt', 'xlsx', 'xlsm'].includes(ext)) return { canonical: false, kind: null, message: 'فایل جدولی نیست' };
  let table; try { table = IMP.readTable(name, buf); } catch (e) { throw new HttpError(400, 'فایل خوانده نشد: ' + String(e.message).split('\n')[0]); }
  if (ext !== 'xlsx' && ext !== 'xlsm') { const txt = buf.toString('utf8'); if (require('./panel').isPanel(txt) || PULSE.isResponses(txt) || require('./content').isContent(txt, name) || require('./marketing').isMarketing(txt, name)) return { canonical: true, kind: null, table: { format: 'csv', headers: table.headers, rows: table.rows.length } }; }
  const canon = ext !== 'xlsx' && ext !== 'xlsm' ? IMP.isCanonical(table.headers) : null;
  const kind = body.kind || canon || IMP.detectKind(table.headers);
  const base = { canonical: !!canon, kind, table: { format: table.format, delimiter: table.delimiter, sheet: table.sheet || null, headers: table.headers, rows: table.rows.length, sample: table.rows.slice(0, 5) } };
  if (!kind || canon) return base;
  const existing = db.scoped(pid, 'SELECT DISTINCT customer_id, channel, region, distributor FROM invoice_lines WHERE project_id = :pid');
  const unitRow = db.evidence(pid).find((e) => e.kind === 'invoices');
  const profile = !body.mapping ? db.profile(IMP.signature(table.headers)) : null;
  const opts = { ...(profile ? profile.data.opts : {}), ...(body.opts || {}) };
  if (!opts.qtyUnit && unitRow) opts.qtyUnit = unitRow.data.invoices.qtyUnit;
  const proposal = IMP.propose(table, kind, { ...opts, mapping: body.mapping || (profile ? profile.data.mapping : undefined) });
  const values = IMP.valueSuggestions(table, proposal, existing);
  const defaultValueMaps = Object.fromEntries(['channel', 'region', 'distributor'].map((k) => [k, Object.fromEntries(values.filter((v) => v.field === k && v.suggestion).map((v) => [v.value, v.suggestion]))]));
  const conv = proposal.ready ? IMP.convert(table, kind, proposal, body.valueMaps || defaultValueMaps) : null;
  return { ...base, profileApplied: !!profile, proposal, values, defaultValueMaps, fields: IMP.FIELDS[kind].map((f) => ({ key: f.key, label: f.label, req: f.req || false })),
    converted: conv ? { rows: conv.rows, skippedCount: conv.skipped.length, skipped: conv.skipped.slice(0, 20), returns: conv.returns, sample: conv.text.split('\n').slice(0, 6) } : null };
}

async function handle(db, method, url, body) {
  const u = new URL(url, 'http://x'); const p = u.pathname.replace(/\/+$/, '');
  const seg = p.split('/').filter(Boolean); // api, projects, :id, ...
  if (seg[0] !== 'api') throw new HttpError(404, 'not found');
  if (seg[1] === 'system' && seg[2] === 'evaluation') {
    const f = process.env.DIDRAH_EVAL_FILE || require('node:path').join(__dirname, '..', 'data', 'evaluation', 'latest.json');
    if (!require('node:fs').existsSync(f)) throw new HttpError(404, 'هنوز آزمونی اجرا نشده است');
    return JSON.parse(require('node:fs').readFileSync(f, 'utf8'));
  }
  if (seg[1] === 'system') return { llm: { mode: llm.MODE, model: llm.MODEL, provider: llm.PROVIDER }, tracks: TRACKS, node: process.version };
  if (seg[1] === 'tracks') return TRACKS;
  if (seg[1] !== 'projects') throw new HttpError(404, 'not found');
  if (seg.length === 2) {
    if (method === 'GET') return db.projects().map((pr) => { const b = bundle(db, pr.id); return { ...pr, track: b.track, sufficiency: b.sufficiency.overall, outputs: b.outputs.map((o) => o.status), decision: !!b.decision, evidence: b.evidence.length, briefVersion: b.brief ? b.brief.version : 0, stage: stage(b) }; });
    if (method === 'POST') {
      const pr = { id: R.uid('p_'), org: need(body.org, 'نام سازمان الزامی است'), problem: need(body.problem, 'مسئله الزامی است'), track: TRACKS.some((t) => t.id === body.track) ? body.track : 'brand', kind: body.kind || 'پروژه کاربر', created: R.nowISO(), criteria: null };
      db.insertProject(pr); newBrief(db, pr.id, body.brief || {}, 1);
      db.insertAudit({ id: R.uid('a_'), project_id: pr.id, t: R.nowISO(), who: body.who || 'کاربر', what: 'پروژه ساخته شد؛ بریف نسخه ۱' });
      return bundle(db, pr.id);
    }
  }
  const pid = seg[2]; const project = db.project(pid); if (!project) throw new HttpError(404, 'پروژه پیدا نشد');
  const sub = seg[3]; const actor = (body && body.who) || 'کاربر';
  if (!sub) return bundle(db, pid);
  if (sub === 'brief' && method === 'POST') { const r = changeBrief(db, pid, body.fields || {}, body.reason, actor); return { ...r, bundle: bundle(db, pid) }; }
  if (sub === 'import' && seg[4] === 'preview' && method === 'POST') {
    const buf = Buffer.from(need(body.content_base64, 'محتوای فایل خالی است'), 'base64');
    return importPreview(db, pid, need(body.name, 'نام فایل الزامی است'), buf, body);
  }
  if (sub === 'evidence') {
    if (method === 'POST') {
      const name = need(body.name, 'نام فایل الزامی است');
      const original = Buffer.from(body.content_base64 || '', 'base64');
      if (!original.length) throw new HttpError(400, 'محتوای فایل خالی است');
      // provenance: from the form, or from the document's own header table
      const declared = !body.import ? (require('./ingest').docMeta(original.toString('utf8').replace(/^\uFEFF/, '')) || {}) : {};
      const dj = (() => { if (!/\.json$/i.test(name)) return {}; try { const j = JSON.parse(original.toString('utf8')); return { source: j.source, date: j.date_jalali || j.date }; } catch (e) { return {}; } })();
      body.source = String(body.source || declared.source || dj.source || '').trim(); body.date = String(body.date || declared.date || dj.date || '').trim();
      need(body.source, 'منبع الزامی است (در فرم، یا در جدول سرآیند سند)'); need(body.date, 'تاریخ سند الزامی است (در فرم، یا در جدول سرآیند سند)');
      // a file from another system: convert with the confirmed mapping first
      let buf = original, ingName = name, importInfo = null;
      if (body.import) {
        const pv = importPreview(db, pid, name, original, body.import);
        if (!pv.proposal || !pv.proposal.ready) throw new HttpError(400, 'نگاشت کامل نیست: ' + ((pv.proposal && pv.proposal.issues) || []).filter((x) => x.level === 'block').map((x) => x.text).join('؛ '));
        const table = IMP.readTable(name, original);
        const conv = IMP.convert(table, pv.proposal.kind, pv.proposal, body.import.valueMaps || pv.defaultValueMaps || {});
        buf = Buffer.from(conv.text, 'utf8'); ingName = name.replace(/\.[^.]+$/, '') + '.csv';
        importInfo = { original: name, format: table.format, sheet: table.sheet || null, delimiter: table.delimiter, mapping: pv.proposal.mapping, opts: pv.proposal.opts, valueMaps: body.import.valueMaps || pv.defaultValueMaps || {}, rows: conv.rows, skipped: conv.skipped.length, returns: conv.returns, profileApplied: pv.profileApplied };
        db.saveProfile(IMP.signature(table.headers), pv.proposal.kind, { mapping: pv.proposal.mapping, opts: { decimal: pv.proposal.opts.decimal, dateOrder: pv.proposal.opts.dateOrder, currency: pv.proposal.opts.currency, qtyUnit: pv.proposal.opts.qtyUnit } });
      }
      const ing = ingest(ingName, buf);
      if (importInfo) { ing.data.import = importInfo; ing.note = `تبدیل از ${importInfo.format.toUpperCase()}: ${R.fa(importInfo.rows)} سطر${importInfo.skipped ? '، ' + R.fa(importInfo.skipped) + ' سطر کنار گذاشته شد' : ''}${importInfo.returns ? '، ' + R.fa(importInfo.returns) + ' سطر برگشتی' : ''} • ` + (ing.note || ''); }
      const sha256 = crypto.createHash('sha256').update(original).digest('hex');
      const sameName = db.evidence(pid).filter((x) => x.name === name).length;
      const prior = db.evidence(pid); const n = prior.length + 1;
      const meta = ing.data.meta || {};
      // a document that names its own ID keeps it as its label, so citations match the source (A05, not E-05)
      const label = meta.id && /^[A-Za-z]{1,3}-?\d{1,3}$/.test(meta.id) && !prior.some((x) => x.label === meta.id) ? meta.id : 'E-' + String(n).padStart(2, '0');
      // isolation: a document stamped with another case's code is flagged, not silently mixed in
      const codes = [...new Set(prior.map((x) => x.data && x.data.meta && x.data.meta.caseCode).filter(Boolean))];
      if (meta.caseCode && codes.length && !codes.includes(meta.caseCode)) { ing.status = 'flagged'; ing.data.flags = [...(ing.data.flags || []), `کد پرونده این سند (${meta.caseCode}) با کد پرونده این پروژه (${codes.join('، ')}) فرق دارد`]; ing.data.otherCase = true; }
      const kind = ing.op ? ing.op.kind : ing.data.content ? 'content' : ing.data.marketing ? 'marketing' : ing.data.panel ? 'panel' : ing.data.change ? 'change_request' : ing.data.table ? 'table' : ing.data.responses ? 'responses' : 'unclassified';
      const e = { id: R.uid('e_'), project_id: pid, label, name, type: ing.type, kind, source: body.source, date: body.date, status: ing.status, synthetic: !!body.synthetic, text: ing.text, data: { ...ing.data, note: ing.note, sha256, bytes: original.length, version: sameName + 1 }, created: R.nowISO() };
      db.insertEvidence(e);
      if (ing.op) {
        if (ing.op.kind === 'invoices') db.insertInvoiceLines(pid, e.id, ing.op.rows); else db.insertCampaigns(pid, e.id, ing.op.rows);
        const sm = ing.op.summary;
        C.record(db, pid, 'ingest', 'بررسی داده عملیاتی', 'rule', (sm.issues || []).length ? 'failed' : 'ok', `${e.label}: ${ing.op.kind === 'invoices' ? `${R.fa(sm.lines)} سطر، ${R.fa(sm.customers)} مشتری، ${R.fa(sm.months)} ماه؛ واحد پول ${sm.currency || 'اعلام‌نشده'}${(sm.gaps || []).length ? '؛ شکاف داده: ' + sm.gaps.map((g) => g.distributor + ' ' + R.fa(g.month)).join('، ') : ''}` : `${R.fa(sm.count)} کمپین؛ بودجه به ${sm.currency || 'واحد اعلام‌نشده'}${sm.factor && sm.factor !== 100 ? ` (به واحد پایه ${sm.base} تبدیل شد)` : ''}`}${(sm.issues || []).length ? ' • ' + sm.issues.join('؛ ') : ''}`, { summary: sm });
      }
      C.record(db, pid, 'ingest', 'دریافت‌کننده', 'rule', e.status === 'needs_text' ? 'failed' : 'ok', `${e.label} ثبت شد (${body.source}، ${body.date})${(e.data.flags || []).length ? ' • پرچم: دستورالعمل داخل فایل' : ''}${ing.note ? ' • ' + ing.note : ''}`);
      db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who: actor, what: `سند ${e.label} «${name}» ثبت شد` });
      if (body.extract !== false) await C.extract(db, project, db.evidenceOne(pid, e.id));
      if (ing.op && body.battery !== false) {
        const out = RUNS.battery(db, pid);
        if (out.length) C.record(db, pid, 'battery', 'عامل عملیاتی', 'rule', out.every((r) => r.status === 'published') ? 'ok' : 'failed', `پنج پرسش استاندارد اجرا شد: ${R.fa(out.filter((r) => r.status === 'published').length)} منتشر شد، ${R.fa(out.filter((r) => r.status !== 'published').length)} منتشر نشد`);
      }
      return { evidence: db.evidenceOne(pid, e.id), bundle: bundle(db, pid) };
    }
    if (method === 'GET' && seg[4]) { const e = db.evidenceOne(pid, seg[4]); if (!e) throw new HttpError(403, 'دسترسی رد شد: سند خارج از دامنه پروژه فعال است'); return e; }
    if (method === 'GET') { const q = u.searchParams.get('q') || ''; return db.evidence(pid).filter((e) => !q || (e.text || '').includes(q) || e.name.includes(q)).map((e) => ({ id: e.id, label: e.label, name: e.name, project_id: e.project_id })); }
  }
  if (sub === 'conflicts' && method === 'POST') {
    need(body.key, 'کلید تعارض الزامی است'); const conflicts = R.detectConflicts(db.evidence(pid), {});
    const c = conflicts.find((x) => x.key === body.key); if (!c) throw new HttpError(404, 'تعارض پیدا نشد');
    const v = body.choice === 'limit' ? null : c.values.find((x) => x.ev === body.choice && (body.value === undefined || body.value === '' || String(x.value) === String(body.value))); if (body.choice !== 'limit' && !v) throw new HttpError(400, 'انتخاب نامعتبر');
    db.setResolution(pid, body.key, { choice: body.choice, value: v ? v.value : null, label: v ? v.label : 'limit', by: actor, note: body.note || (v ? 'منبع منتخب کاربر' : 'هر دو مقدار به‌عنوان محدودیت گزارش شود'), t: R.nowISO() });
    db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who: actor, what: `تعارض «${c.title} ${c.period}» با تصمیم انسانی حل شد: ${v ? v.label : 'هر دو به‌عنوان محدودیت'}` });
    return bundle(db, pid);
  }
  if (sub === 'run' && method === 'POST') {
    const task = seg[4]; let r;
    const opts = { live: !!body.live };
    if (task === 'analyze') r = await C.analyze(db, project, actor, opts);
    else if (task === 'options') r = await C.options(db, project, actor, opts);
    else if (task === 'critique') r = await C.critique(db, project, actor, opts);
    else if (task === 'synthesize') r = await C.synthesize(db, project, actor, opts);
    else if (task === 'all') { r = await C.analyze(db, project, actor, opts); if (r.ok) { const o = await C.options(db, project, actor, opts); if (o.ok) { await C.critique(db, project, actor, opts); await C.synthesize(db, project, actor, opts); } r = { ...r, options: o }; } }
    else throw new HttpError(404, 'وظیفه ناشناخته');
    return { result: r, bundle: bundle(db, pid) };
  }
  if (sub === 'ask' && method === 'POST') {
    const q = need(body.question, 'پرسش خالی است');
    const routed = await C.route(db, project, String(q).slice(0, 500));
    const rec = RUNS.ask(db, pid, String(q).slice(0, 500), routed);
    db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who: actor, what: `پرسش از داده: «${String(q).slice(0, 80)}» ← ${rec.status === 'published' ? 'منتشر شد' : 'منتشر نشد'}` });
    return { run: rec, bundle: bundle(db, pid) };
  }
  if (sub === 'named' && method === 'POST') {
    if (!RUNS.FAMILIES[body.family]) throw new HttpError(400, 'این پرسش جزو پرسش‌های تعریف‌شده نیست');
    const rec = RUNS.ask(db, pid, body.question || RUNS.FAMILIES[body.family].title, { family: body.family, params: body.params || {}, router: 'closed-list' });
    return { run: rec, bundle: bundle(db, pid) };
  }
  if (sub === 'pulse' && seg[4] === 'wording' && method === 'POST') {
    const f = db.findings(pid).find((x) => x.id === body.finding && x.cat === 'hypothesis'); if (!f) throw new HttpError(400, 'فرضیه پیدا نشد');
    const w = { ...(db.note(pid, 'pulse_wording') || {}), [f.id]: need(body.item, 'متن پرسش خالی است').slice(0, 300) }; db.setNote(pid, 'pulse_wording', w);
    db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who: actor, what: `متن پرسش نظرسنجی برای فرضیه ${f.id} ویرایش شد` });
    return bundle(db, pid);
  }
  if (sub === 'experiments') {
    const xid = seg[4];
    if (!xid && method === 'POST') {
      const data = designExperiment(db, pid, body);
      const x = { id: R.uid('x_'), project_id: pid, t: R.nowISO(), status: 'draft', data: { ...data, by: actor } };
      db.saveExperiment(x); db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who: actor, what: `طرح آزمون «${data.name}» ساخته شد: ${R.fa(data.design.test.length)} واحد آزمون و ${R.fa(data.design.control.length)} واحد کنترل` });
      return { experiment: x, bundle: bundle(db, pid) };
    }
    const x = xid && db.experiment(pid, xid); if (!x) throw new HttpError(404, 'آزمون پیدا نشد');
    if (method === 'PUT') {
      if (x.status !== 'draft') throw new HttpError(403, 'آزمون ثبت و قفل شده است؛ طرح، معیار و گروه‌ها پس از ثبت تغییر نمی‌کنند');
      x.data = { ...designExperiment(db, pid, { ...x.data.input, ...body }), by: actor }; x.t = R.nowISO(); db.saveExperiment(x);
      return { experiment: x, bundle: bundle(db, pid) };
    }
    if (seg[5] === 'register' && method === 'POST') {
      if (x.status !== 'draft') throw new HttpError(409, 'آزمون پیش‌تر ثبت شده است');
      const who = need(body.who, 'نام ثبت‌کننده الزامی است');
      if (!x.data.design.ok) throw new HttpError(409, 'طرح آزمون مشکل دارد: ' + x.data.design.issues.join('؛ '));
      const sha256 = crypto.createHash('sha256').update(JSON.stringify(x.data.design)).digest('hex');
      x.status = 'registered'; x.data = { ...x.data, registered: { by: who, t: R.nowISO(), sha256 } }; db.saveExperiment(x);
      db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who, what: `آزمون «${x.data.name}» پیش از اجرا ثبت و قفل شد (اثر انگشت ${sha256.slice(0, 12)})` });
      return { experiment: x, bundle: bundle(db, pid) };
    }
  }
  if (sub === 'data-decision' && method === 'POST') {
    const e = db.evidenceOne(pid, need(body.evidence, 'سند الزامی است')); if (!e || e.kind !== 'panel') throw new HttpError(404, 'جدول پیدا نشد');
    if (!['recompute', 'exclude', 'as_is'].includes(body.choice)) throw new HttpError(400, 'انتخاب نامعتبر');
    const who = need(body.who, 'نام تصمیم‌گیر الزامی است'); const PANEL = require('./panel');
    db.setResolution(pid, `panel:${e.id}`, { choice: body.choice, by: who, note: String(body.note || ''), t: R.nowISO() });
    db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who, what: `${e.label}: ${R.fa(e.data.panel.check.bad)} ردیف ناسازگار ← ${PANEL.CHOICE_FA[body.choice]}${body.note ? ' • ' + body.note : ''}` });
    return bundle(db, pid);
  }
  if (sub === 'change-requests' && seg[5] === 'apply' && method === 'POST') {
    const e = db.evidenceOne(pid, seg[4]); if (!e || e.kind !== 'change_request') throw new HttpError(404, 'درخواست تغییر پیدا نشد');
    const cr = e.data.change; const who = need(body.who, 'نام اعمال‌کننده الزامی است');
    if (!db.decisions(pid).length) throw new HttpError(409, `${cr.id} فقط پس از ثبت تصمیم نسخه اول اعمال می‌شود`);
    const field = body.field || cr.field, to = String(body.to || cr.to || '').trim();
    if (!field || !R.FIELD_FA[field] || !to) throw new HttpError(400, 'فیلد یا مقدار تازه مشخص نیست');
    const cur = db.briefs(pid).slice(-1)[0].data[field] || '';
    const matches = !cr.from || String(cur).includes(cr.from);
    const r = changeBrief(db, pid, { [field]: to }, `${cr.id} (${cr.source || e.source}، ${cr.date || e.date}): ${cr.text}${matches ? '' : ' • مقدار فعلی با «' + cr.from + '» نمی‌خواند؛ به‌عنوان تغییر فرض مخاطب ثبت شد'}`, who);
    db.setNote(pid, 'cr_applied', { ...(db.note(pid, 'cr_applied') || {}), [cr.id]: { by: who, t: R.nowISO(), briefVersion: r.brief.version, matched: matches } });
    return { ...r, bundle: bundle(db, pid) };
  }
  if (sub === 'criteria' && method === 'PUT') { db.setCriteria(pid, body.criteria); return bundle(db, pid); }
  if (sub === 'decision' && method === 'POST') {
    const by = need(body.by, 'نام تصمیم‌گیر الزامی است'); const rationale = need(body.rationale, 'دلیل تصمیم الزامی است');
    const g = C.gaps(db, project);
    const o = db.options(pid).find((x) => x.id === body.option); if (!o) throw new HttpError(400, 'گزینه نامعتبر');
    // decision record: owner, review date, dissent, rejected alternatives, and indicators
    // snapshotted from computed metrics so the decision can be checked later against new data
    const known = Object.fromEntries(g.metrics.map((m) => [m.id, m]));
    const dirOf = Object.fromEntries((o.indicators || []).map((i) => [i.metric, i.direction]));
    const indicators = (body.indicators || []).filter((id) => known[id]).map((id) => ({ id, label: known[id].label, value: known[id].value, text: known[id].text, direction: (body.directions || {})[id] || dirOf[id] || 'up' }));
    const d = { id: R.uid('d_'), project_id: pid, t: R.nowISO(), option: o.id, title: o.title, by, rationale, briefVersion: g.brief.version,
      owner: String(body.owner || '').trim(), review_date: String(body.review_date || '').trim(), dissent: String(body.dissent || '').trim(), indicators,
      rejected: db.options(pid).filter((x) => x.id !== o.id).map((x) => ({ id: x.id, title: x.title })) };
    db.insertDecision(d); db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who: by, what: `تصمیم ثبت شد: «${o.title}»` });
    generateOutputs(db, pid, 'هماهنگ‌کننده');
    return bundle(db, pid);
  }
  if (sub === 'outputs' && method === 'POST' && !seg[4]) { generateOutputs(db, pid, actor); return bundle(db, pid); }
  if (sub === 'outputs' && method === 'POST' && seg[5] === 'status') {
    const o = db.outputOne(pid, seg[4]); if (!o) throw new HttpError(404, 'خروجی پیدا نشد');
    const g = C.gaps(db, project); const actorObj = { type: body.actor_type === 'agent' ? 'agent' : 'human', name: body.who || '' };
    const chk = R.checkTransition(o, body.to, actorObj, g.suf.openConflicts); if (!chk.ok) throw new HttpError(403, chk.reason);
    const from = o.status; o.status = body.to; db.updateOutput(o);
    db.insertAudit({ id: R.uid('a_'), project_id: pid, t: R.nowISO(), who: actorObj.name || actorObj.type, what: `وضعیت «${o.title}» نسخه ${R.fa(o.version)}: ${R.APPROVAL[from]} ← ${R.APPROVAL[body.to]}${body.note ? ' • ' + body.note : ''}` });
    return bundle(db, pid);
  }
  if (sub === 'comments' && method === 'POST') { const c = { id: R.uid('cm_'), project_id: pid, t: R.nowISO(), author: need(body.author, 'نام الزامی است'), text: need(body.text, 'متن نظر الزامی است'), output_id: body.output_id || null }; db.insertComment(c); return bundle(db, pid); }
  if (sub === 'report.html' && method === 'GET') { const b = bundle(db, pid); if (!b.decision) throw new HttpError(409, 'گزارش فقط از تصمیم انسانی ثبت‌شده ساخته می‌شود'); return { html: report.render(b, true), inline: report.render(b, false) }; }
  throw new HttpError(404, 'not found');
}

function stage(b) { // 0..7 index into the eight workflow stages, plus a stop flag
  let cur = 1, stop = false;
  if (b.evidence.length) cur = b.sufficiency.canAnalyze ? 3 : 2; // missing data limits the analysis; it never stops the pipeline
  if (b.findings.length) cur = 4;
  if (b.options.length) cur = 5;
  if (b.decision) cur = 6;
  if (b.outputs.length && b.outputs.every((o) => o.status === 'approved')) cur = 7;
  return { cur, stop };
}

module.exports = { handle, HttpError, bundle, stage };
