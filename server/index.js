'use strict';
// HTTP server: static files from web/ and the JSON API from routes.js.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { open } = require('./db');
const { handle, HttpError } = require('./routes');
const auth = require('./auth');
const WS = require('./workspace');
const SAMPLE = require('./sample');
const LLM = require('./agents/llm');
const C = require('./agents/coordinator');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
const WEB = path.join(__dirname, '..', 'web');

function createServer(dbFile, opts = {}) {
  // Sign-in is on unless turned off for the API test suite (DIDRAH_AUTH=off or opts.auth false).
  const AUTH = opts.auth !== undefined ? !!opts.auth : process.env.DIDRAH_AUTH !== 'off';
  const db = open(dbFile);
  const RUN_LIMIT = Number(process.env.DIDRAH_RUN_LIMIT || 0); const runsBy = new Map();
  // a signed-up account gets a few live-model runs on the hosted copy; locally there is no cap
  const OWN_LIMIT = Number(process.env.DIDRAH_SIGNUP_RUNS || (process.env.DIDRAH_MODE === 'hosted' ? 5 : 0));
  const HOSTED = process.env.DIDRAH_MODE === 'hosted';
  let TEMPLATES = null; const templates = () => (TEMPLATES && TEMPLATES.length ? TEMPLATES : (TEMPLATES = WS.templates(db)));
  if (AUTH) try { templates(); } catch (e) { console.error(e); }
  const ipOf = (req) => String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
  const server = http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8', extra = {}) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra }); res.end(type.startsWith('application/json') ? JSON.stringify(body) : body); };
    try {
      if (req.url.startsWith('/api/')) {
        let body = {};
        if (req.method === 'POST' || req.method === 'PUT') {
          const chunks = []; let size = 0;
          for await (const c of req) { size += c.length; if (size > 30e6) throw new HttpError(413, 'فایل بزرگ‌تر از حد مجاز است'); chunks.push(c); }
          const raw = Buffer.concat(chunks).toString('utf8'); body = raw ? JSON.parse(raw) : {};
        }
        const seg = new URL(req.url, 'http://x').pathname.split('/').filter(Boolean);
        if (seg[1] === 'login' && req.method === 'POST') {
          const token = auth.loginAny(db, body.username, body.password);
          if (!token) return send(401, { error: 'نام کاربری یا رمز درست نیست' });
          return send(200, { user: auth.publicUser(auth.userOf({ headers: { cookie: 'didrah_sid=' + token } }, db)) }, undefined, { 'Set-Cookie': auth.cookieFor(token) });
        }
        if (seg[1] === 'signup' && req.method === 'GET') return send(200, { open: AUTH && process.env.DIDRAH_SIGNUP !== 'off', runs: OWN_LIMIT, hosted: HOSTED, idleMinutes: HOSTED ? 45 : 0, cases: AUTH ? templates().length : 0 });
        if (seg[1] === 'register' && req.method === 'POST') {
          if (!AUTH) return send(404, { error: 'not found' });
          const r = auth.register(db, body, ipOf(req));
          if (r.error) return send(r.status, { error: r.error });
          for (const snap of templates()) WS.clone(db, snap, r.user.username, r.user.name);
          for (const snap of templates()) await SAMPLE.build(db, snap, r.user.username, r.user.name).catch((e) => console.error('sample', e.message));
          const token = auth.openSession(r.user.username);
          return send(200, { user: auth.publicUser(r.user) }, undefined, { 'Set-Cookie': auth.cookieFor(token) });
        }
        if (seg[1] === 'logout' && req.method === 'POST') { auth.logout(req); return send(200, { ok: true }, undefined, { 'Set-Cookie': auth.clearCookie() }); }
        if (seg[1] === 'accounts' && req.method === 'GET') return send(200, AUTH ? auth.TEST_ACCOUNTS : []);
        let user = null;
        if (AUTH) {
          user = auth.userOf(req, db);
          if (seg[1] === 'me' && seg[2] === 'role' && req.method === 'POST') {
            if (!user || !user.own) return send(403, { error: 'نقش حساب‌های آزمایشی ثابت است' });
            if (!['strategist', 'manager'].includes(body.role)) return send(400, { error: 'نقش نامعتبر' });
            db.setAccountRole(user.username, body.role); return send(200, auth.publicUser(auth.userOf(req, db)));
          }
          if (seg[1] === 'me') return user ? send(200, auth.publicUser(user)) : send(401, { error: 'برای ادامه وارد شوید' });
          const denied = auth.check(user, req.method, seg, body, db);
          if (denied) return send(denied.status, { error: denied.error });
          if (req.method === 'POST' || req.method === 'PUT') body = auth.stamp(user, body);
        } else if (seg[1] === 'me') return send(200, { username: 'local', name: 'کاربر', role: 'strategist', roleFa: 'بدون ورود', orgs: '*', noAuth: true });
        // Hosted copy: a cap on model runs per signed-in user (DIDRAH_RUN_LIMIT); the spending cap itself sits in the gateway
        const LIMIT = user && user.own ? OWN_LIMIT : RUN_LIMIT;
        // replaying a case's recorded run costs nothing, so it is not counted
        const replay = seg[3] === 'run' && !(body && body.live) && (() => { const p = db.project(seg[2]); return !!(p && LLM.hasRecorded(C.caseSlug(p), 'analyze')); })();
        if (user && LIMIT && !replay && req.method === 'POST' && seg[1] === 'projects' && ['run', 'ask', 'evidence'].includes(seg[3])) {
          const n = (runsBy.get(user.username) || 0) + 1;
          if (n > LIMIT) return send(429, { error: `سقف اجرای مدل برای این حساب در نسخه آزمایشی پر شد (${LIMIT} اجرا)` });
          runsBy.set(user.username, n);
        }
        let out = await handle(db, req.method, req.url, body);
        if (user && user.own && req.method === 'POST' && seg[1] === 'projects' && seg.length === 2 && out && out.project) { db.setOwner(out.project.id, user.username); out.project.owner = user.username; }
        if (user && seg[1] === 'projects' && seg.length === 2 && Array.isArray(out)) out = out.filter((p) => auth.sees(user, p));
        if (out && out.html && req.url.endsWith('report.html') && new URL(req.url, 'http://x').searchParams.get('download')) return send(200, out.html, 'text/html; charset=utf-8');
        return send(200, out);
      }
      // the budget meter lives in the hosted gateway; here there is none, so answer empty instead of 404
      if (req.url.startsWith('/__budget')) { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
      let f = path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (f === '/' || f === '\\') f = '/index.html';
      const full = path.join(WEB, f);
      if (!full.startsWith(WEB) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return send(404, 'not found', 'text/plain');
      send(200, fs.readFileSync(full), MIME[path.extname(full)] || 'application/octet-stream');
    } catch (e) {
      const status = e instanceof HttpError ? e.status : e instanceof SyntaxError ? 400 : 500;
      if (status === 500) console.error(e);
      send(status, { error: e.message || String(e) });
    }
  });
  server.db = db;
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8787);
  const dbFile = process.env.DIDRAH_DB || path.join(__dirname, '..', 'data', 'didrah.sqlite');
  const s = createServer(dbFile);
  s.listen(port, () => console.log(`دیدراه روی http://localhost:${port} • پایگاه داده: ${dbFile} • مدل: ${require('./agents/llm').MODE}`));
}
module.exports = { createServer };
