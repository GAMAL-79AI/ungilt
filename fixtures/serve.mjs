// A tiny static server for the test sites. Each site may have a _server.json:
//   { "spa": true }                      every unknown path gets index.html with 200 (a "soft 404")
//   { "routes": { "/api/x": { "status": 500, "body": "..." } } }
//   { "auth": { "/api/lesson/": "members only" } }   answers 401 without a member cookie
// Fake keys are put together here, at run time, so no key-shaped text sits in the repo.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
};

function b64url(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

// Obviously fake values in the shapes the checker looks for.
export const FAKE = {
  __FAKE_STRIPE_SECRET__: ['sk', 'live', '51UngiltFixture0000NotARealKey0000'].join('_'),
  __FAKE_OPENAI_KEY__: ['sk', 'proj', 'UngiltFixtureNotARealKey0000000000000000'].join('-'),
  __FAKE_SUPABASE_SERVICE__: [b64url({ alg: 'HS256', typ: 'JWT' }), b64url({ iss: 'supabase', ref: 'ungilt-fixture', role: 'service_role', iat: 1, exp: 2 }), 'ungiltFixtureSignatureNotReal000'].join('.'),
  __FAKE_SUPABASE_ANON__: [b64url({ alg: 'HS256', typ: 'JWT' }), b64url({ iss: 'supabase', ref: 'ungilt-fixture', role: 'anon', iat: 1, exp: 2 }), 'ungiltFixtureSignatureNotReal111'].join('.'),
};

function fill(text) {
  let out = text;
  for (const [k, v] of Object.entries(FAKE)) out = out.split(k).join(v);
  return out;
}

export function serveFixture(name, { port = 0 } = {}) {
  const root = path.join(here, name);
  if (!fs.existsSync(root)) throw new Error(`No fixture named ${name}`);
  const cfgPath = path.join(root, '_server.json');
  const cfg = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);
    const send = (status, body, type) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(body);
    };
    const route = cfg.routes && cfg.routes[p];
    if (route) return send(route.status || 200, fill(route.body || ''), route.type || 'application/json; charset=utf-8');
    if (cfg.auth) {
      for (const [prefix, msg] of Object.entries(cfg.auth)) {
        if (p.startsWith(prefix) && !/member=paid/.test(req.headers.cookie || '')) return send(401, JSON.stringify({ error: msg }), 'application/json; charset=utf-8');
      }
    }
    if (p.endsWith('/')) p += 'index.html';
    let file = path.join(root, p);
    if (!file.startsWith(root) || path.basename(file).startsWith('_')) return send(403, 'Forbidden', 'text/plain');
    if (!fs.existsSync(file) && fs.existsSync(file + '.html')) file += '.html';
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      const ext = path.extname(file);
      const type = TYPES[ext] || 'application/octet-stream';
      const buf = fs.readFileSync(file);
      const body = /text|json|javascript|manifest/.test(type) ? fill(buf.toString('utf8')) : buf;
      const headers = { 'content-type': type, 'cache-control': 'no-store' };
      if (path.basename(file) === 'sw.js') headers['service-worker-allowed'] = '/';
      res.writeHead(200, headers);
      return res.end(body);
    }
    if (cfg.spa) return send(200, fill(fs.readFileSync(path.join(root, 'index.html'), 'utf8')), TYPES['.html']);
    const nf = path.join(root, '404.html');
    if (fs.existsSync(nf)) return send(404, fill(fs.readFileSync(nf, 'utf8')), TYPES['.html']);
    return send(404, 'Not found', 'text/plain');
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const { port: p } = server.address();
      resolve({ url: `http://127.0.0.1:${p}/`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

// node fixtures/serve.mjs            serves all three on 4791, 4792, 4793
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const names = ['golden', 'gilt-members', 'gilt-broken'];
  for (const [i, n] of names.entries()) {
    const s = await serveFixture(n, { port: 4791 + i });
    console.log(`${n.padEnd(13)} ${s.url}`);
  }
}
