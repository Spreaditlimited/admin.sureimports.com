import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as transport from '../lib/brevo-transport.mjs';
const token = 'relay-fixture-token-'.repeat(3);
function fixture(env = {}, response = { ok: true, status: 200, json: async () => ({ ok: true }) }) {
  const exports = {}, calls = [];
  const source = ts.transpileModule(fs.readFileSync(new URL('../lib/marketing/brevoClient.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const config = { BREVO_MARKETING_LIST_ID: '22', ...env };
  const request = async (...args) => { calls.push(args); if (response instanceof Error) throw response; return response; };
  vm.runInNewContext(source, { exports, require: () => ({assertBrevoRelayConfig: () => transport.assertBrevoRelayConfig(config), brevoFetch: (path, init) => transport.brevoFetch(path, init, {env:config,request})}), URL, AbortSignal, process: { env: config } });
  return { ...exports, calls };
}
test('relay transport needs no Brevo key and never sends one to the relay', async () => {
  const api = fixture({ BREVO_RELAY_URL: 'https://brevo-relay.sureimports.com/v1/brevo', BREVO_RELAY_TOKEN: token });
  await api.brevoRequest('/contacts/person%40example.com');
  const [url, init] = api.calls[0];
  assert.equal(url, 'https://brevo-relay.sureimports.com/v1/brevo');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.authorization, `Bearer ${token}`);
  assert.equal(init.headers['api-key'], undefined);
  assert.deepEqual(JSON.parse(init.body), { path: '/contacts/person%40example.com', method: 'GET' });
});
test('relay forwards write payloads without altering recipient or suppression data', async () => {
  const api = fixture({ BREVO_API_KEY: 'direct-fixture', BREVO_RELAY_URL: 'https://brevo-relay.sureimports.com/v1/brevo', BREVO_RELAY_TOKEN: token });
  const body = { emails: ['fixture@example.com'] };
  await api.brevoRequest('/contacts/lists/22/contacts/remove', 'POST', body);
  assert.deepEqual(JSON.parse(api.calls[0][1].body).body, body);
  assert.equal(api.calls[0][1].headers['api-key'], undefined);
});
test('legacy provider credentials cannot enable a direct connection', async () => {
  const api = fixture({ BREVO_API_KEY: 'direct-fixture' });
  await assert.rejects(api.brevoRequest('/senders'), /BREVO_RELAY_NOT_CONFIGURED/);
  assert.equal(api.calls.length, 0);
});
test('incomplete relay settings fail even when a direct key is present', async () => {
  for (const settings of [{ BREVO_RELAY_URL: 'https://relay.example/v1/brevo' }, { BREVO_RELAY_TOKEN: token }]) {
    const api = fixture({ BREVO_API_KEY: 'direct-fixture', ...settings });
    await assert.rejects(api.brevoRequest('/senders'), /BREVO_RELAY_NOT_CONFIGURED/);
    assert.equal(api.calls.length, 0);
  }
});
test('rejects insecure or credential-bearing relay URLs', async () => {
  for (const url of ['http://relay.example/v1/brevo', 'https://user:secret@relay.example/v1/brevo', 'https://relay.example/v1/brevo?token=secret', 'https://relay.example/other']) {
    const api = fixture({ BREVO_RELAY_URL: url, BREVO_RELAY_TOKEN: token });
    await assert.rejects(api.brevoRequest('/senders'), /BREVO_RELAY_URL_INVALID/);
    assert.equal(api.calls.length, 0);
  }
});
test('provider authorization errors never retry through the direct API', async () => {
  const api = fixture({ BREVO_API_KEY: 'direct-fixture', BREVO_RELAY_URL: 'https://brevo-relay.sureimports.com/v1/brevo', BREVO_RELAY_TOKEN: token }, { ok: false, status: 401, json: async () => ({ code: 'unauthorized' }) });
  await assert.rejects(api.brevoRequest('/senders'), error => error.status === 401 && error.code === 'unauthorized');
  assert.equal(api.calls.length, 1);
});
test('relay connection failures never retry a potentially accepted send', async () => {
  const api = fixture({ BREVO_API_KEY: 'direct-fixture', BREVO_RELAY_URL: 'https://brevo-relay.sureimports.com/v1/brevo', BREVO_RELAY_TOKEN: token }, new Error('Network unavailable'));
  await assert.rejects(api.brevoRequest('/smtp/email', 'POST', { sender: { email: 'insights@sureimports.com' } }), /Network/);
  assert.equal(api.calls.length, 1);
});
