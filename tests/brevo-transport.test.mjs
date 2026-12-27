import test from 'node:test';
import assert from 'node:assert/strict';
import { brevoFetch, assertBrevoRelayConfig, isBrevoRelayConfigured } from '../lib/brevo-transport.mjs';
const env = { BREVO_RELAY_URL: 'https://brevo-relay.sureimports.com/v1/brevo', BREVO_RELAY_TOKEN: 'a'.repeat(64), BREVO_API_KEY: 'never-transmit-this-old-provider-key' };
test('contact lookup uses only the relay credential and retains provider status/backoff', async () => {
  const calls = []; const response = new Response('{"code":"too_many_requests"}', { status: 429, headers: { 'retry-after': '60' } });
  const result = await brevoFetch('https://api.brevo.com/v3/contacts/person%2Btag%40example.test', { headers: { 'api-key': env.BREVO_API_KEY } }, { env, request: async (...args) => { calls.push(args); return response; } });
  assert.equal(result, response); assert.equal(result.status, 429); assert.equal(result.headers.get('retry-after'), '60'); assert.equal(calls.length, 1);
  assert.equal(calls[0][0], env.BREVO_RELAY_URL); const init = calls[0][1]; assert.equal(init.method, 'POST'); assert.equal(init.cache, 'no-store'); assert.equal(init.redirect, 'error');
  assert.deepEqual(JSON.parse(init.body), { path: '/contacts/person%2Btag%40example.test', method: 'GET' });
  assert.equal(init.headers.authorization, 'Bearer ' + env.BREVO_RELAY_TOKEN); assert.equal(JSON.stringify(calls).includes(env.BREVO_API_KEY), false);
});
test('transactional payload and caller cancellation survive the transport boundary', async () => {
  const payload = { sender: { email: 'sender@example.test' }, to: [{ email: 'recipient@example.test' }], tags: ['brand'], headers: { idempotencyKey: 'existing-id' } };
  const signal = new AbortController().signal; let captured;
  const result = await brevoFetch('/smtp/email', { method: 'POST', body: JSON.stringify(payload), signal }, { env, request: async (_, init) => { captured = init; return new Response('{"messageId":"fixture"}', { status: 201 }); } });
  assert.equal(result.status, 201); assert.equal(captured.signal, signal); assert.deepEqual(JSON.parse(captured.body), { path: '/smtp/email', method: 'POST', body: payload });
});
test('provider reads, contact updates and empty responses retain their semantics', async () => {
  for (const [path, method, body, status] of [['contacts/lists/20?limit=2&offset=0', 'GET', undefined, 404], ['contacts/a%40example.test', 'PUT', { unlinkListIds: [20] }, 204], ['emailCampaigns/42/sendNow', 'POST', {}, 204]]) {
    let envelope; const response = await brevoFetch(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, { env, request: async (_, init) => { envelope = JSON.parse(init.body); return new Response(null, { status }); } });
    assert.equal(response.status, status); assert.equal(envelope.method, method); assert.equal(envelope.path, '/' + path); assert.deepEqual(envelope.body, body);
  }
});
test('missing or partial relay configuration never falls back to the provider key', async () => {
  for (const bad of [{}, { BREVO_API_KEY: 'legacy-key' }, { ...env, BREVO_RELAY_URL: '' }, { ...env, BREVO_RELAY_TOKEN: '' }, { ...env, BREVO_RELAY_TOKEN: 'short' }]) {
    let calls = 0; await assert.rejects(brevoFetch('/account', {}, { env: bad, request: async () => { calls++; throw Error('unexpected'); } }), /BREVO_RELAY_/); assert.equal(calls, 0); assert.equal(isBrevoRelayConfigured(bad), false);
  }
});
test('relay configuration cannot redirect credentials to another host or URL parameter', () => {
  for (const url of ['http://brevo-relay.sureimports.com/v1/brevo', 'https://attacker.test/v1/brevo', 'https://brevo-relay.sureimports.com.attacker.test/v1/brevo', 'https://user:pass@brevo-relay.sureimports.com/v1/brevo', env.BREVO_RELAY_URL + '?key=value', env.BREVO_RELAY_URL + '#fragment', 'https://brevo-relay.sureimports.com:8443/v1/brevo']) assert.throws(() => assertBrevoRelayConfig({ ...env, BREVO_RELAY_URL: url }), /BREVO_RELAY_URL_INVALID/);
});
test('invalid upstream paths and non-JSON bodies make no network request', async () => {
  for (const path of ['https://attacker.test/v3/contacts', '//attacker.test/contacts', '/contacts/../account', '/contacts/%2e%2e/account', '/contacts/%2Faccount', '/account#fragment']) {
    let calls = 0; await assert.rejects(brevoFetch(path, {}, { env, request: async () => { calls++; } }), /BREVO_PATH_INVALID/); assert.equal(calls, 0);
  }
  for (const body of ['not JSON', '[]', 'null', '"text"', JSON.stringify({ value: 'x'.repeat(2 * 1024 * 1024) })]) await assert.rejects(brevoFetch('/contacts', { method: 'POST', body }, { env }), /BREVO_BODY_INVALID/);
});
test('ambiguous network failures are not automatically retried', async () => {
  let calls = 0; await assert.rejects(brevoFetch('/smtp/email', { method: 'POST', body: '{}' }, { env, request: async () => { calls++; throw new Error('connection lost'); } }), /connection lost/); assert.equal(calls, 1);
});
