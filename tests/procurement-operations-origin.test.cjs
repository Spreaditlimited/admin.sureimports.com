const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(path, deps = {}) {
  const exports = {};
  new Function('exports', 'require', ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(exports, id => id in deps ? deps[id] : require(id));
  return exports;
}
test('cost submission accepts normalized local origins and keeps cross-site and missing-origin requests blocked', async () => {
  const previous = { NODE_ENV: process.env.NODE_ENV, VERCEL: process.env.VERCEL };
  let calls = 0;
  try {
    process.env.NODE_ENV = 'development';
    delete process.env.VERCEL;
    const { POST } = load('app/api/procurement/orders/[pidOrder]/operations/route.ts', {
      '@/lib/security/publicFormOrigin': load('lib/security/publicFormOrigin.ts'),
      '@/lib/warehouse/policy': {},
      '@/lib/warehouse/notifications': { dispatchWarehouseEmails: async () => {} },
      'next/server': { ...require('next/server'), after: () => {} },
      '@/lib/procurement/operations-email': { dispatchOperationsEmails: async () => {} },
      '@/lib/prisma': { prisma: {} },
      '@/lib/activity/route': { withAdminActivity: (_, handler) => handler, describeActivity: () => {} },
      '@/lib/procurement/operations-access': { requireOperationsAccess: async () => ({ ok: true, actor: { pidUser: 'fixture' } }) },
      '@/lib/procurement/operations-store': { operationsStore: () => ({ act: async (_, __, body) => {
        assert.equal(body.action, 'submit_costs'); calls++; return {};
      } }) },
      '@/lib/procurement/operations-policy': { OperationsError: class OperationsError extends Error {} },
      '@/lib/procurement/buyer-policy': {},
    });
    async function submit(origin, extra = {}, url = 'http://localhost:3035/api/procurement/orders/fixture/operations') {
      return POST(new Request(url, { method: 'POST', headers: {
        host: '127.0.0.1:3035', 'content-type': 'application/json',
        ...(origin ? { origin } : {}), ...extra,
      }, body: JSON.stringify({ action: 'submit_costs', revision: 2 }) }), { params: Promise.resolve({ pidOrder: 'fixture' }) });
    }
    assert.equal((await submit('http://127.0.0.1:3035')).status, 200);
    assert.equal(calls, 1);
    for (const origin of [undefined, 'null', 'https://untrusted.example', 'http://127.0.0.1:3034'])
      assert.equal((await submit(origin)).status, 403);
    assert.equal((await submit('http://127.0.0.1:3035', { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal(calls, 1);
    process.env.NODE_ENV = 'production';
    assert.equal((await submit('http://127.0.0.1:3035')).status, 403);
    assert.equal((await submit('https://admin.sureimports.com', { host: 'admin.sureimports.com' }, 'https://admin.sureimports.com/api/procurement/orders/fixture/operations')).status, 200);
    assert.equal(calls, 2);
  } finally {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
