'use strict';
// Accounts, sessions and role permissions. Every rule here is enforced on the
// server, before a request reaches routes.js; the web client only hides what a
// role cannot use. Two roles:
//   strategist: prepares the work on every project (data, runs, outputs) but
//               cannot record the decision or approve/reject an output;
//   manager:    sees only their own brand's projects, records the decision and
//               approves or rejects outputs. Cannot add data or run agents.
// A project outside a user's scope answers 404, so its existence does not leak.
// The acting name on every write is the logged-in user, never a typed name.
const crypto = require('node:crypto');

const ROLE_FA = { strategist: 'استراتژیست', manager: 'مدیر برند' };
// Test accounts (documented in README). Passwords are stored as scrypt hashes.
const SALT = 'didrah-test-accounts';
const hash = (p) => crypto.scryptSync(String(p), SALT, 32).toString('hex');
const ACCOUNTS = [
  { username: 'strategist', password: 'didrah', name: 'نگار رحیمی', role: 'strategist', orgs: '*' },
  { username: 'avaye', password: 'didrah', name: 'کاوه صدری', role: 'manager', orgs: ['آوای دشت'] },
  { username: 'nova', password: 'didrah', name: 'سارا مقدم', role: 'manager', orgs: ['قهوه نوا'] },
];
// Hosted copy: DIDRAH_PASSWORD replaces the documented test password, and the login page stops showing it.
const HOSTED_PW = process.env.DIDRAH_PASSWORD || '';
if (HOSTED_PW) for (const a of ACCOUNTS) a.password = HOSTED_PW;
const USERS = ACCOUNTS.map(({ password, ...u }) => ({ ...u, hash: hash(password), roleFa: ROLE_FA[u.role] }));
const publicUser = (u) => u && { username: u.username, name: u.name, role: u.role, roleFa: u.roleFa, orgs: u.orgs };
const TEST_ACCOUNTS = ACCOUNTS.map((a) => ({ username: a.username, ...(HOSTED_PW ? {} : { password: a.password }), name: a.name, roleFa: ROLE_FA[a.role], orgs: a.orgs === '*' ? 'همه برندها' : a.orgs.join('، ') }));

const TTL = 12 * 3600 * 1000;
const sessions = new Map();
function login(username, password) {
  const u = USERS.find((x) => x.username === String(username || '').trim().toLowerCase());
  const given = Buffer.from(hash(password || ''), 'hex');
  if (!u || !crypto.timingSafeEqual(given, Buffer.from(u.hash, 'hex'))) return null;
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { username: u.username, exp: Date.now() + TTL });
  return token;
}
const COOKIE = 'didrah_sid';
function tokenOf(req) { const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})`)); return m ? m[1] : null; }
function userOf(req) {
  const t = tokenOf(req); const s = t && sessions.get(t);
  if (!s || s.exp < Date.now()) { if (s) sessions.delete(t); return null; }
  return USERS.find((u) => u.username === s.username) || null;
}
function logout(req) { const t = tokenOf(req); if (t) sessions.delete(t); }
const cookieFor = (token) => `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${TTL / 1000}`;
const clearCookie = () => `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;

const sees = (u, project) => u.orgs === '*' || u.orgs.includes(project.org);

// Writes each role may make inside a project it can see, by sub-route.
const MANAGER_WRITES = new Set(['decision', 'criteria', 'outputs-status', 'comments', 'ask', 'conflicts']);
const MANAGER_ONLY = new Set(['decision']);
function canWrite(u, seg, body) {
  const sub = seg[3] === 'outputs' && seg[5] === 'status' ? 'outputs-status' : seg[3];
  if (u.role === 'manager') return MANAGER_WRITES.has(sub) ? null : 'این کار با استراتژیست است؛ مدیر برند داده اضافه نمی‌کند و تحلیل اجرا نمی‌کند';
  if (MANAGER_ONLY.has(sub)) return 'ثبت تصمیم فقط با مدیر برند است';
  if (sub === 'outputs-status' && ['approved', 'rejected'].includes(body && body.to)) return 'تأیید یا رد خروجی فقط با مدیر برند است؛ استراتژیست آن را برای بازبینی می‌فرستد';
  return null;
}

// Returns null when allowed, or { status, error }.
function check(u, method, seg, body, db) {
  if (!u) return { status: 401, error: 'برای ادامه وارد شوید' };
  if (seg[1] !== 'projects') return null;
  if (seg.length === 2) return method === 'POST' && u.role !== 'strategist' ? { status: 403, error: 'ساخت پروژه با استراتژیست است' } : null;
  const project = db.project(seg[2]);
  if (!project || !sees(u, project)) return { status: 404, error: 'پروژه پیدا نشد' };
  if (method === 'GET') return null;
  const why = canWrite(u, seg, body);
  return why ? { status: 403, error: why } : null;
}

// The acting name on a write is the signed-in person.
function stamp(u, body) {
  if (!body || typeof body !== 'object') return body;
  return { ...body, who: u.name, by: u.name, author: u.name, actor_type: 'human' };
}

module.exports = { login, logout, userOf, publicUser, cookieFor, clearCookie, check, stamp, sees, TEST_ACCOUNTS, ROLE_FA };
