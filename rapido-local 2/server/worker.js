// Rapido Local – Cloudflare Worker entry. Serves the front end (public/, via the ASSETS binding),
// the JSON API (/api/*) and uploaded images (/uploads/*). Data lives in D1 (binding DB).
// Uploaded images go to R2 if an UPLOADS bucket is bound, otherwise into D1.
// Locally, server/index.js runs this same code on Node (npm start).
import { Buffer } from 'node:buffer';
import { config, loadConfig, configProblems } from './config.js';
import { wrap, migrate } from './db.js';
import { seed } from './seed.js';
import { handleApi } from './api.js';
import { HttpError, json, text } from './util.js';

// Page routes → HTML shells (each is a small single-page app).
const PAGES = [
  [/^\/(explore|b\/[\w-]+|checkout|v\/[\w-]+|my-vouchers)?\/?$/, '/index.html'],
  [/^\/registrations\/?$/, '/register.html'],
  [/^\/admin\/?$/, '/admin.html'],
];

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'geolocation=(self), camera=(self)',
};

const UPLOAD_NAME = /^[a-f0-9]{24}\.(jpg|png|webp)$/;

/** Where uploaded images are stored: R2 when bound, otherwise a D1 table (images up to ~1.4 MB). */
function fileStore(env, db) {
  if (env.UPLOADS) {
    return {
      maxBytes: 3_200_000,
      put: (name, buf, type) => env.UPLOADS.put(name, buf, { httpMetadata: { contentType: type } }),
      async get(name) {
        const o = await env.UPLOADS.get(name);
        return o && { body: o.body, type: o.httpMetadata?.contentType || 'application/octet-stream' };
      },
    };
  }
  return {
    maxBytes: 1_400_000, // D1 rows are capped at 2 MB; base64 adds a third
    put: (name, buf, type) => db.run('INSERT INTO uploads (name, type, data, created_at) VALUES (?, ?, ?, ?)', name, type, Buffer.from(buf).toString('base64'), new Date().toISOString()),
    async get(name) {
      const r = await db.one('SELECT type, data FROM uploads WHERE name = ?', name);
      return r && { body: Buffer.from(r.data, 'base64'), type: r.type };
    },
  };
}

let ready = null; // one-time setup per running copy: config, schema, seed

async function setup(env) {
  loadConfig(env);
  const db = wrap(env.DB);
  await migrate(env.DB);
  if (config.seedDemo) await seed(db);
}

function withHeaders(res, headers) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
  return out;
}

async function asset(env, request, path, cache, status = 200) {
  const url = new URL(path, request.url);
  const res = await env.ASSETS.fetch(new Request(url, { method: request.method === 'HEAD' ? 'HEAD' : 'GET' }));
  if (res.status === 404) return null;
  const out = withHeaders(res, { 'Cache-Control': cache, ...SECURITY_HEADERS });
  return status === 200 ? out : new Response(out.body, { status, headers: out.headers });
}

function setupPage(problems) {
  const items = problems.map(p => `<li><code>${p.replace(/[<>&]/g, '')}</code></li>`).join('');
  return text(503, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rapido Local – setup needed</title>
<body style="font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;line-height:1.5">
<h2>Almost there – add these settings</h2>
<p>In Cloudflare go to <b>Workers &amp; Pages → rapido-local → Settings → Variables and Secrets</b>, add each one below as a <b>Secret</b>, then deploy again.</p>
<ul>${items}</ul><p style="color:#777">See README.md → “Deploy on Cloudflare”.</p></body>`, 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
}

export default {
  async fetch(request, env) {
    try {
      ready ??= setup(env).catch(e => { ready = null; throw e; });
      await ready;
      const url = new URL(request.url);
      const p = decodeURIComponent(url.pathname);
      if (p === '/healthz') return json(200, { ok: true });

      const problems = configProblems({ hosted: !env.LOCAL_DEV });
      if (problems.length) return p.startsWith('/api/') ? json(503, { error: 'Site setup is not finished.' }) : setupPage(problems);

      const db = wrap(env.DB);
      const files = fileStore(env, db);
      if (p.startsWith('/api/')) return await handleApi(request, { db, files });
      if (!['GET', 'HEAD'].includes(request.method)) throw new HttpError(405, 'Method not allowed');

      if (p.startsWith('/uploads/')) {
        const name = p.slice('/uploads/'.length);
        const f = UPLOAD_NAME.test(name) && await files.get(name);
        if (!f) return text(404, 'Not found');
        return new Response(request.method === 'HEAD' ? null : f.body, { headers: { 'Content-Type': f.type, 'Cache-Control': 'public, max-age=604800, immutable', ...SECURITY_HEADERS } });
      }
      for (const [re, file] of PAGES) if (re.test(p)) return await asset(env, request, file, 'no-cache');
      if (!p.includes('..') && !p.endsWith('/')) {
        const res = await asset(env, request, url.pathname, p.startsWith('/assets/') ? 'public, max-age=86400' : 'no-cache');
        if (res) return res;
      }
      return (await asset(env, request, '/404.html', 'no-cache', 404)) || text(404, 'Not found');
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      return json(status, { error: status === 500 ? 'Something went wrong. Please try again.' : e.message });
    }
  },
};
