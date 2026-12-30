const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const exportsForTest = {};
new Function('exports', ts.transpileModule(fs.readFileSync('lib/security/publicFormOrigin.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(exportsForTest);
const { validPublicFormOrigin } = exportsForTest;
const request = (origin, host = '127.0.0.1:3025') => new Request('http://localhost:3025/api/auth/login', { headers: { origin, host } });
test('exact origins remain valid and unrelated origins remain blocked', () => {
  assert.equal(validPublicFormOrigin(request('http://localhost:3025')), true);
  assert.equal(validPublicFormOrigin(request('https://untrusted.example')), false);
  assert.equal(validPublicFormOrigin(request('null')), false);
});
test('loopback normalization accepts only the browser host and exact port in unhosted development', () => {
  const oldNode = process.env.NODE_ENV, oldVercel = process.env.VERCEL;
  try {
    process.env.NODE_ENV = 'development'; delete process.env.VERCEL;
    assert.equal(validPublicFormOrigin(request('http://127.0.0.1:3025')), true);
    assert.equal(validPublicFormOrigin(request('http://127.0.0.1:3024', '127.0.0.1:3024')), false);
    assert.equal(validPublicFormOrigin(request('http://127.0.0.1:3025', 'untrusted.example')), false);
    assert.equal(validPublicFormOrigin(request('https://127.0.0.1:3025')), false);
    process.env.NODE_ENV = 'production';
    assert.equal(validPublicFormOrigin(request('http://127.0.0.1:3025')), false);
    process.env.NODE_ENV = 'development'; process.env.VERCEL = '1';
    assert.equal(validPublicFormOrigin(request('http://127.0.0.1:3025')), false);
  } finally {
    if (oldNode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldNode;
    if (oldVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = oldVercel;
  }
});
