import http from 'node:http';
import https from 'node:https';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const MAX_BODY = 2 * 1024 * 1024;
const MAX_RESPONSE = 8 * 1024 * 1024;
const TIMEOUT = 12_000;

function routeFor(method, path) {
  if (typeof path !== 'string' || path.length > 2048 || !path.startsWith('/') || /[\\#\r\n]/.test(path)) return null;
  let url, decoded;
  try {
    decoded = decodeURIComponent(path.split('?')[0]);
    url = new URL(`https://api.brevo.com/v3${path}`);
  } catch { return null; }
  if (decoded.split('/').some(part => part === '.' || part === '..') || /%2f|%5c/i.test(path)) return null;
  if (url.origin !== 'https://api.brevo.com' || !url.pathname.startsWith('/v3/')) return null;
  const resource = url.pathname.slice(3);
  const reads = [/^\/account$/, /^\/senders$/, /^\/senders\/domains\/[a-zA-Z0-9.-]+$/, /^\/contacts\/[^/]+$/, /^\/contacts\/lists\/\d+(?:\/contacts)?$/];
  const writes = [/^\/contacts$/, /^\/contacts\/lists\/\d+\/contacts\/(?:add|remove)$/, /^\/smtp\/email$/];
  if (!(method === 'GET' ? reads : method === 'POST' ? writes : []).some(rule => rule.test(resource))) return null;
  return url;
}

// The upstream host is fixed, redirects are never followed, and IPv4 is explicit:
// Brevo will see the VPS's verified IPv4 address, not an unapproved IPv6 address.
export function forwardToBrevo({ url, method, body, apiKey }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const request = https.request(url, {
      method, family: 4,
      headers: { 'api-key': apiKey, accept: 'application/json', ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}) },
    }, response => {
      const chunks = []; let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_RESPONSE) request.destroy(new Error('Upstream response too large'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode || 502, body: Buffer.concat(chunks), retryAfter: response.headers['retry-after'] }));
    });
    const deadline = setTimeout(() => request.destroy(new Error('Upstream timeout')), TIMEOUT);
    request.on('close', () => clearTimeout(deadline));
    request.on('error', reject);
    request.end(payload);
  });
}

export function createBrevoRelay({ token, apiKey, sender = 'insights@sureimports.com', revision = 'local', forward = forwardToBrevo }) {
  if (typeof token !== 'string' || token.length < 32 || !apiKey) throw new Error('A relay token of at least 32 characters and a Brevo API key are required');
  const expected = Buffer.from(`Bearer ${token}`);
  let active = 0, windowStart = Date.now(), calls = 0;
  return http.createServer(async (req, res) => {
    const reply = (status, body, extra = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
      res.end(body === undefined ? undefined : typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    if (req.url === '/health' && req.method === 'GET') return reply(200, { ok: true, revision });
    if (req.url !== '/v1/brevo' || req.method !== 'POST') return reply(404, { code: 'not_found' });
    const actual = Buffer.from(String(req.headers.authorization || ''));
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return reply(401, { code: 'relay_unauthorized' });
    if (Date.now() - windowStart >= 60_000) { windowStart = Date.now(); calls = 0; }
    if (++calls > 600 || active >= 8) return reply(429, { code: 'relay_busy' }, { 'retry-after': '60' });
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return reply(415, { code: 'json_required' });
    active++;
    const deadline = setTimeout(() => req.destroy(), 15_000);
    try {
      const chunks = []; let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > MAX_BODY) { reply(413, { code: 'body_too_large' }); return; }
        chunks.push(chunk);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString()); }
      catch { return reply(400, { code: 'invalid_json' }); }
      const method = String(input?.method || 'GET').toUpperCase();
      const url = routeFor(method, input?.path);
      if (!url) return reply(403, { code: 'route_not_allowed' });
      if (url.pathname === '/v3/smtp/email' && input.body?.sender?.email?.toLowerCase() !== sender.toLowerCase()) return reply(403, { code: 'sender_not_allowed' });
      const result = await forward({ url, method, body: method === 'GET' ? undefined : input.body, apiKey });
      if (result.status >= 300 && result.status < 400) return reply(502, { code: 'upstream_redirect_rejected' });
      const retryAfter = /^\d{1,6}$/.test(String(result.retryAfter || '')) ? { 'retry-after': String(result.retryAfter) } : {};
      reply(result.status, result.body, retryAfter);
    } catch {
      if (!res.headersSent && !res.destroyed) reply(502, { code: 'brevo_upstream_unavailable' });
    } finally { active--; clearTimeout(deadline); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createBrevoRelay({ token: process.env.BREVO_RELAY_TOKEN, apiKey: process.env.BREVO_API_KEY, sender: process.env.BREVO_ALLOWED_SENDER, revision: process.env.BREVO_RELAY_COMMIT });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.maxRequestsPerSocket = 100;
  server.listen(Number(process.env.PORT || 8080), process.env.HOST || '127.0.0.1');
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)));
}
