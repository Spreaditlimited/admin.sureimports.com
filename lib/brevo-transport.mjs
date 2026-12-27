// Project-owned server transport. No credentials or configuration are imported
// from another application. Brevo egress is exclusively the approved relay.
const RELAY_HOST = 'brevo-relay.sureimports.com';
const UPSTREAM = 'https://api.brevo.com';
const MAX_BODY = 2 * 1024 * 1024;

export class BrevoTransportError extends Error {
  constructor(code) { super(code); this.name = 'BrevoTransportError'; this.code = code; }
}

export function assertBrevoRelayConfig(env = process.env) {
  if (typeof window !== 'undefined') throw new BrevoTransportError('BREVO_SERVER_ONLY');
  const endpoint = env.BREVO_RELAY_URL?.trim();
  const token = env.BREVO_RELAY_TOKEN?.trim();
  if (!endpoint || !token) throw new BrevoTransportError('BREVO_RELAY_NOT_CONFIGURED');
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) throw new BrevoTransportError('BREVO_RELAY_TOKEN_INVALID');
  let url;
  try { url = new URL(endpoint); } catch { throw new BrevoTransportError('BREVO_RELAY_URL_INVALID'); }
  if (url.protocol !== 'https:' || url.hostname !== RELAY_HOST || url.port || url.username || url.password || url.pathname !== '/v1/brevo' || url.search || url.hash) {
    throw new BrevoTransportError('BREVO_RELAY_URL_INVALID');
  }
  return { url: url.toString(), token };
}

export function isBrevoRelayConfigured(env = process.env) {
  try { assertBrevoRelayConfig(env); return true; } catch { return false; }
}

function providerPath(input) {
  const value = String(input);
  if (!value || value.length > 4096 || /[\\\r\n#]/.test(value)) throw new BrevoTransportError('BREVO_PATH_INVALID');
  let path;
  if (value.startsWith(UPSTREAM + '/v3/')) path = value.slice((UPSTREAM + '/v3').length);
  else if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) throw new BrevoTransportError('BREVO_PATH_INVALID');
  else path = '/' + value.replace(/^\//, '');
  let decoded;
  try { decoded = decodeURIComponent(path.split('?')[0]); } catch { throw new BrevoTransportError('BREVO_PATH_INVALID'); }
  if (decoded.split('/').some(segment => segment === '.' || segment === '..') || /%2f|%5c/i.test(path.split('?')[0])) throw new BrevoTransportError('BREVO_PATH_INVALID');
  const url = new URL(UPSTREAM + '/v3' + path);
  if (url.origin !== UPSTREAM || !url.pathname.startsWith('/v3/') || url.username || url.password) throw new BrevoTransportError('BREVO_PATH_INVALID');
  return url.pathname.slice(3) + url.search;
}

export async function brevoFetch(input, init = {}, { env = process.env, request = globalThis.fetch } = {}) {
  const relay = assertBrevoRelayConfig(env);
  const path = providerPath(input);
  const method = String(init.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new BrevoTransportError('BREVO_METHOD_INVALID');
  let body;
  if (init.body != null) {
    if (typeof init.body !== 'string' || new TextEncoder().encode(init.body).length > MAX_BODY) throw new BrevoTransportError('BREVO_BODY_INVALID');
    try { body = JSON.parse(init.body); } catch { throw new BrevoTransportError('BREVO_BODY_INVALID'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BrevoTransportError('BREVO_BODY_INVALID');
    if (method === 'GET') throw new BrevoTransportError('BREVO_BODY_INVALID');
  }
  // Caller provider headers are intentionally discarded: the raw Brevo key must
  // never leave an application. No retries or direct-provider fallback occur.
  return request(relay.url, {
    method: 'POST',
    headers: { authorization: `Bearer ${relay.token}`, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ path, method, ...(body === undefined ? {} : { body }) }),
    cache: 'no-store', credentials: 'omit', redirect: 'error',
    signal: init.signal || AbortSignal.timeout(15_000),
  });
}
