'use strict';
// HTTP server: static files from web/ and the JSON API from routes.js.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { open } = require('./db');
const { handle, HttpError } = require('./routes');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
const WEB = path.join(__dirname, '..', 'web');

function createServer(dbFile) {
  const db = open(dbFile);
  const server = http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(type.startsWith('application/json') ? JSON.stringify(body) : body); };
    try {
      if (req.url.startsWith('/api/')) {
        let body = {};
        if (req.method === 'POST' || req.method === 'PUT') {
          const chunks = []; let size = 0;
          for await (const c of req) { size += c.length; if (size > 30e6) throw new HttpError(413, 'فایل بزرگ‌تر از حد مجاز است'); chunks.push(c); }
          const raw = Buffer.concat(chunks).toString('utf8'); body = raw ? JSON.parse(raw) : {};
        }
        const out = await handle(db, req.method, req.url, body);
        if (out && out.html && req.url.endsWith('report.html') && new URL(req.url, 'http://x').searchParams.get('download')) return send(200, out.html, 'text/html; charset=utf-8');
        return send(200, out);
      }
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
