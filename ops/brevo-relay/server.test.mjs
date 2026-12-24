import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createBrevoRelay } from './server.mjs';

const token = 'relay-fixture-token-'.repeat(3);
async function fixture(t, result = { status: 200, body: Buffer.from('{"ok":true}') }) {
  const calls = [];
  const server = createBrevoRelay({ token, apiKey: 'fixture-api-key', forward: async input => { calls.push(input); if (result instanceof Error) throw result; return result; } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const endpoint = `http://127.0.0.1:${server.address().port}/v1/brevo`;
  const send = (body, secret = token, headers = {}) => fetch(endpoint, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { calls, send, endpoint };
}

test('rejects missing relay secrets at startup', () => {
  assert.throws(() => createBrevoRelay({ token: 'short', apiKey: 'fixture' }), /required/);
});
test('rejects unauthorized requests before contacting Brevo', async t => {
  const f = await fixture(t);
  assert.equal((await f.send({ path: '/account' }, 'wrong')).status, 401);
  assert.equal(f.calls.length, 0);
});
test('forwards an authenticated contact read only to the fixed Brevo host', async t => {
  const f = await fixture(t);
  const r = await f.send({ path: '/contacts/person%40example.com', method: 'GET' });
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(f.calls[0].url.origin, 'https://api.brevo.com');
  assert.equal(f.calls[0].url.pathname, '/v3/contacts/person%40example.com');
  assert.equal(f.calls[0].apiKey, 'fixture-api-key');
});
test('rejects arbitrary hosts, traversal, unsupported methods and destructive routes', async t => {
  const f = await fixture(t);
  for (const path of ['https://example.com/', '//example.com/', '/contacts/../account', '/contacts/%2e%2e/account', '/contacts/%2faccount', '/contacts/a#fragment', '/emailCampaigns/1/sendNow']) {
    assert.equal((await f.send({ path, method: 'POST' })).status, 403, path);
  }
  assert.equal((await f.send({ path: '/contacts/person', method: 'DELETE' })).status, 403);
  assert.equal(f.calls.length, 0);
});
test('permits the existing Sure Imports contact list operations', async t => {
  const f = await fixture(t);
  for (const path of ['/contacts', '/contacts/lists/22/contacts/add', '/contacts/lists/22/contacts/remove']) {
    assert.equal((await f.send({ path, method: 'POST', body: { emails: ['fixture@example.com'] } })).status, 200);
  }
  assert.equal(f.calls.length, 3);
});
test('email operations require the configured Sure Imports sender', async t => {
  const f = await fixture(t);
  assert.equal((await f.send({ path: '/smtp/email', method: 'POST', body: { sender: { email: 'other@example.com' } } })).status, 403);
  assert.equal((await f.send({ path: '/smtp/email', method: 'POST', body: { sender: { email: 'insights@sureimports.com' } } })).status, 200);
  assert.equal(f.calls.length, 1);
});
test('provider errors and backoff survive the relay', async t => {
  const f = await fixture(t, { status: 429, body: Buffer.from('{"code":"rate_limit"}'), retryAfter: '60' });
  const r = await f.send({ path: '/account' });
  assert.equal(r.status, 429); assert.equal(r.headers.get('retry-after'), '60');
  assert.equal((await r.json()).code, 'rate_limit');
});
test('upstream failures are sanitized and not automatically retried', async t => {
  const f = await fixture(t, new Error('private provider detail'));
  const r = await f.send({ path: '/account' });
  assert.equal(r.status, 502); assert.equal((await r.json()).code, 'brevo_upstream_unavailable');
  assert.equal(f.calls.length, 1);
});
test('rejects upstream redirects instead of following them', async t => {
  const f = await fixture(t, { status: 302, body: Buffer.from('') });
  assert.equal((await f.send({ path: '/account' })).status, 502);
  assert.equal(f.calls.length, 1);
});
test('requires JSON and rejects oversized requests', async t => {
  const f = await fixture(t);
  assert.equal((await f.send({}, token, { 'content-type': 'text/plain' })).status, 415);
  const r = await f.send({ path: '/contacts', method: 'POST', body: { data: 'x'.repeat(2 * 1024 * 1024) } });
  assert.equal(r.status, 413); assert.equal(f.calls.length, 0);
});
