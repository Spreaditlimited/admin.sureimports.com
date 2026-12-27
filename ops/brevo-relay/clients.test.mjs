import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBrevoRelay } from './server.mjs';
import { compileClients } from './client-policy.mjs';
import { clientFileReader } from './client-config.mjs';
import { brevoFetch } from '../../lib/brevo-transport.mjs';
const legacy = 'legacy-fixture-'.repeat(4);
const effikos = { id: 'effikos', token: 'a'.repeat(64), scopes: ['contacts', 'campaigns', 'transactional', 'reporting'], senders: ['hello@effikos.com'], senderIds: [4], folderIds: [19], listIds: [20], campaignPrefix: 'Effikos · ' };
const portfolio = { id: 'portfolio', token: 'b'.repeat(64), scopes: ['contacts', 'transactional', 'reporting', 'webhooks', 'templates'], senders: ['support@tochukwunkwocha.com'], folderIds: [3], listIds: [17], templateIds: [65], webhookHosts: ['www.tochukwunkwocha.com'], webhookPaths: ['/api/webhooks/brevo/learning-followups'] };
function result(value = {}, status = 200, retryAfter) { return { status, body: Buffer.from(JSON.stringify(value)), retryAfter }; }
async function fixture(t, overrides = {}) {
 const calls = [], logs = [];
 const forward = async input => {
  calls.push(input);
  if (overrides.forward) return overrides.forward(input);
  if (input.method === 'GET' && /\/contacts\/lists\/100$/.test(input.url.pathname)) return result({ id: 100, folderId: 19 });
  if (input.method === 'GET' && /\/contacts\/lists\/24$/.test(input.url.pathname)) return result({ id: 24, folderId: 23 });
  if (input.method === 'GET' && /\/emailCampaigns\/7$/.test(input.url.pathname)) return result({ id: 7, name: 'Effikos · Sunday', sender: { email: 'hello@effikos.com' }, recipients: { lists: [100] } });
  if (input.method === 'GET' && /\/emailCampaigns\/8$/.test(input.url.pathname)) return result({ id: 8, name: 'Other brand', sender: { email: 'insights@sureimports.com' }, recipients: { lists: [31] } });
  if (input.method === 'GET' && /\/webhooks\/9$/.test(input.url.pathname)) return result({ url: 'https://other.example/webhook' });
  return result({ messageId: 'mock-provider-message' }, input.method === 'POST' ? 201 : 200);
 };
 const server = createBrevoRelay({ token: legacy, apiKey: 'provider-key-kept-on-vps', clients: overrides.clients || [effikos, portfolio], forward, logger: row => logs.push(row) });
 server.listen(0, '127.0.0.1'); await once(server, 'listening');
 t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
 const endpoint = `http://127.0.0.1:${server.address().port}/v1/brevo`;
 const send = (body, token = effikos.token) => fetch(endpoint, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
 return { calls, logs, endpoint, send };
}
test('client transport reaches a scoped relay and the provider key exists only on the server boundary', async t => {
 const f = await fixture(t); const message = { sender: { email: 'hello@effikos.com' }, to: [{ email: 'private@example.test' }], subject: 'Fixture', htmlContent: '<p>hello</p>', tags: ['effikos'], headers: { idempotencyKey: 'preserved-id' } };
 const env = { BREVO_RELAY_URL: 'https://brevo-relay.sureimports.com/v1/brevo', BREVO_RELAY_TOKEN: effikos.token };
 const response = await brevoFetch('/smtp/email', { method: 'POST', body: JSON.stringify(message) }, { env, request: (url, init) => { assert.equal(url, env.BREVO_RELAY_URL); assert.equal(JSON.stringify(init).includes('provider-key-kept-on-vps'), false); return fetch(f.endpoint, init); } });
 assert.equal(response.status, 201); assert.equal(f.calls.length, 1); assert.equal(f.calls[0].apiKey, 'provider-key-kept-on-vps'); assert.deepEqual(f.calls[0].body, message);
 const logged = JSON.stringify(f.logs); assert.equal(logged.includes('private@example.test'), false); assert.equal(logged.includes(effikos.token), false); assert.equal(logged.includes('provider-key-kept-on-vps'), false); assert.equal(f.logs[0].client, 'effikos'); assert.equal(f.logs[0].operation, 'smtp/email');
});
test('separate credentials cannot impersonate another sender or capability', async t => {
 const f = await fixture(t);
 assert.equal((await f.send({ path: '/smtp/email', method: 'POST', body: { sender: { email: 'support@tochukwunkwocha.com' } } })).status, 403);
 assert.equal((await f.send({ path: '/emailCampaigns', method: 'POST', body: { name: 'Effikos · test', sender: { email: 'hello@effikos.com' } } }, portfolio.token)).status, 403);
 assert.equal((await f.send({ path: '/smtp/email', method: 'POST', body: { sender: { email: 'hello@effikos.com' }, messageVersions: [{ sender: { email: 'other@example.test' } }] } })).status, 403);
 assert.equal((await f.send({path:'/smtp/email',method:'POST',body:{sender:{id:4,email:'other@example.test'}}})).status,403);
 assert.equal(f.calls.length, 0);
});
test('known lists and owned dynamic delivery lists work, other brands are denied', async t => {
 const f = await fixture(t);
 assert.equal((await f.send({ path: '/contacts/person%40example.test', method: 'PUT', body: { unlinkListIds: [20] } })).status, 200);
 assert.equal((await f.send({ path: '/contacts/lists/100/contacts/add', method: 'POST', body: { emails: ['a@example.test'] } })).status, 201);
 assert.equal((await f.send({ path: '/contacts/lists/24/contacts/remove', method: 'POST', body: { emails: ['a@example.test'] } })).status, 403);
 assert.equal(f.calls.filter(c => c.method === 'POST' && c.url.pathname.includes('/24/')).length, 0);
});
test('global suppression flags cannot be cleared by a scoped client', async t => {
 const f = await fixture(t);
 for (const body of [{ emailBlacklisted: false, listIds: [20] }, { smtpBlacklistSender: [], listIds: [20] }, { smsBlacklisted: false }]) assert.equal((await f.send({ path: '/contacts/a%40example.test', method: 'PUT', body })).status, 403);
 assert.equal(f.calls.length, 0);
});
test('one ownership read is reused for the corresponding metadata request', async t => {
 const f = await fixture(t); const response = await f.send({ path: '/contacts/lists/100', method: 'GET' });
 assert.equal(response.status, 200); assert.equal((await response.json()).folderId, 19); assert.equal(f.calls.length, 1);
});
test('campaign creation, addressing and sending are restricted to the brand and owned lists', async t => {
 const f = await fixture(t);
 assert.equal((await f.send({ path: '/emailCampaigns', method: 'POST', body: { name: 'Effikos · test', sender: { id: 4 }, recipients: { listIds: [20] } } })).status, 201);
 assert.equal((await f.send({ path: '/emailCampaigns/7', method: 'PUT', body: { recipients: { listIds: [100] } } })).status, 200);
 assert.equal((await f.send({ path: '/emailCampaigns/7/sendNow', method: 'POST' })).status, 201);
 assert.equal((await f.send({ path: '/emailCampaigns/8/sendNow', method: 'POST', body: {} })).status, 403);
 assert.equal((await f.send({ path: '/emailCampaigns/7', method: 'PUT', body: { recipients: { listIds: [24] } } })).status, 403);
 assert.equal((await f.send({ path: '/emailCampaigns', method: 'POST', body: { name: 'Other brand', sender: { id: 4 } } })).status, 403);
 assert.equal(f.calls.filter(c => c.method === 'POST' && c.url.pathname.includes('/8/')).length, 0);
});
test('unknown ownership and provider backoff fail before a mutation without retries', async t => {
 const f = await fixture(t, { forward: async () => result({ code: 'rate_limit' }, 429, '120') });
 const response = await f.send({ path: '/emailCampaigns/7/sendNow', method: 'POST', body: {} });
 assert.equal(response.status, 429); assert.equal(response.headers.get('retry-after'), '120'); assert.equal(f.calls.length, 1); assert.equal(f.calls[0].method, 'GET');
});
test('webhook changes are restricted to the exact approved callback and cannot alter another webhook', async t => {
 const f = await fixture(t); const body = { url: 'https://www.tochukwunkwocha.com/api/webhooks/brevo/learning-followups', headers: [{ key: 'x-learning-followup-secret', value: 'private-fixture' }] };
 assert.equal((await f.send({ path: '/webhooks', method: 'POST', body }, portfolio.token)).status, 201);
 assert.equal((await f.send({ path: '/webhooks', method: 'POST', body: { ...body, url: 'https://attacker.test/callback' } }, portfolio.token)).status, 403);
 assert.equal((await f.send({ path: '/webhooks/9', method: 'PUT', body }, portfolio.token)).status, 403);
 assert.equal(JSON.stringify(f.logs).includes('private-fixture'), false);
});
test('legacy Sure Imports credential retains its narrow existing scope', async t => {
 const f = await fixture(t);
 assert.equal((await f.send({ path: '/contacts/lists/31/contacts/add', method: 'POST', body: { emails: ['a@example.test'] } }, legacy)).status, 201);
 assert.equal((await f.send({ path: '/emailCampaigns/7/sendNow', method: 'POST', body: {} }, legacy)).status, 403);
 assert.equal((await f.send({ path: '/smtp/email', method: 'POST', body: { sender: { email: 'hello@effikos.com' } } }, legacy)).status, 403);
});
test('invalid or duplicate client configuration is rejected', () => {
 for (const clients of [[effikos, { ...portfolio, token: effikos.token }], [{ ...effikos, token: legacy }], [{ ...effikos, scopes: ['everything'] }], [{ ...effikos, id: ['effikos'] }], [{ ...effikos, undocumentedOverride: true }]]) assert.throws(() => compileClients(clients, legacy), /Invalid|required/);
});
test('private client file reload supports revocation and malformed config never grants direct fallback', async t => {
 const dir = mkdtempSync(join(tmpdir(), 'brevo-clients-')); t.after(() => rmSync(dir, { recursive: true, force: true })); const file = join(dir, 'clients.json'); let time = 0;
 const read = clientFileReader(file, { now: () => time }); assert.deepEqual(read(), []);
 writeFileSync(file, JSON.stringify([effikos])); time += 1100; assert.equal(read()[0].id, 'effikos');
 const f = await fixture(t, { clients: read }); assert.equal((await f.send({ path: '/account' })).status, 200);
 writeFileSync(join(dir, 'new.json'), '[]'); renameSync(join(dir, 'new.json'), file); time += 1100; assert.equal((await f.send({ path: '/account' })).status, 401);
 writeFileSync(file, 'invalid-json'); time += 1100; assert.equal((await f.send({ path: '/account' })).status, 503);
 assert.equal((await f.send({ path: '/account' }, legacy)).status, 200);
});
test('denied input cannot smuggle contact addresses into operation logs', async t => {
 const f = await fixture(t); assert.equal((await f.send({ path: '/private-person%40example.test', method: 'GET' })).status, 403);
 assert.equal(JSON.stringify(f.logs).includes('private-person'), false); assert.equal(f.logs[0].operation, 'disallowed');
});
