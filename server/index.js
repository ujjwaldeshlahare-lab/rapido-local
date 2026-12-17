// Run Rapido Local on your own machine (or any Node 22.13+ server / Docker) with `npm start`.
// It runs exactly the same code as Cloudflare (server/worker.js). Instead of Cloudflare's D1 and
// static-asset service it uses Node's built-in SQLite file and the public/ folder.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

/** Same interface as Cloudflare D1 (the parts this app uses), on node:sqlite. */
export function localD1(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const returnsRows = sql => /^\s*(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql);
  const execStmt = s => {
    const st = db.prepare(s.sql);
    if (returnsRows(s.sql)) return { results: st.all(...s.params), success: true, meta: { changes: 0 } };
    const r = st.run(...s.params);
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  };
  const make = (sql, params = []) => {
    const s = { sql, params };
    return {
      ...s,
      bind: (...p) => make(sql, p),
      first: async col => { const r = db.prepare(sql).get(...params) ?? null; return r && col ? r[col] : r; },
      all: async () => ({ results: db.prepare(sql).all(...params), success: true, meta: {} }),
      run: async () => execStmt(s),
    };
  };
  return {
    prepare: sql => make(sql),
    async batch(list) {
      db.exec('BEGIN');
      try { const out = list.map(execStmt); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    close: () => db.close(),
  };
}

/** Same interface as Cloudflare's ASSETS binding: serves files from public/. */
const localAssets = {
  async fetch(request) {
    const rel = decodeURIComponent(new URL(request.url).pathname);
    const f = path.normalize(path.join(PUBLIC, rel));
    if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return new Response('Not found', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : fs.readFileSync(f), { headers: { 'Content-Type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream' } });
  },
};

/** Load .env (real environment variables win). */
function loadEnvFile() {
  const env = { ...process.env };
  const file = path.join(ROOT, '.env');
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}

export function createServer({ dataDir } = {}) {
  const vars = loadEnvFile();
  const dir = path.resolve(ROOT, dataDir || vars.DATA_DIR || 'var');
  fs.mkdirSync(dir, { recursive: true });
  const DB = localD1(path.join(dir, 'rapido-local.sqlite'));
  const env = { ...vars, DB, ASSETS: localAssets, LOCAL_DEV: vars.NODE_ENV === 'production' ? '' : '1' };

  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      if (!['GET', 'HEAD'].includes(req.method)) for await (const c of req) chunks.push(c);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      if (!headers.has('x-forwarded-for')) headers.set('x-forwarded-for', req.socket.remoteAddress || '');
      const request = new Request(`http://${req.headers.host || 'localhost'}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
      const response = await worker.fetch(request, env);
      const out = {};
      response.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) out['set-cookie'] = cookies;
      res.writeHead(response.status, out);
      res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end('{"error":"Something went wrong."}');
    }
  });
  server.on('close', () => DB.close());
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || loadEnvFile().PORT || 8080);
  createServer().listen(port, () => {
    console.log(`Rapido Local running on http://localhost:${port}`);
    console.log(`Admin: http://localhost:${port}/admin · Merchants: http://localhost:${port}/registrations`);
  });
}
