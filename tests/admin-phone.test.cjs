const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const moduleUnderTest = { exports: {} };
new Function('module', 'exports', ts.transpileModule(fs.readFileSync(require('node:path').join(__dirname, '../lib/admin-phone.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(moduleUnderTest, moduleUnderTest.exports);
const { normalizeAdminPhone } = moduleUnderTest.exports;
test('preserves full international buyer numbers beyond 32-bit storage', () => {
  assert.equal(normalizeAdminPhone('+86 185 8857 9142'), '+8618588579142');
  assert.equal(normalizeAdminPhone('+260 573069205'), '+260573069205');
});
test('preserves local leading zeroes and normalizes international prefixes', () => {
  assert.equal(normalizeAdminPhone('0806 612 8842'), '08066128842');
  assert.equal(normalizeAdminPhone('0086 (185) 8857-9142'), '+8618588579142');
  assert.equal(normalizeAdminPhone(''), null);
});
test('rejects malformed or oversized input without truncating', () => {
  for (const value of ['+86+18588579142', 'phone 1234567', '123', '+1234567890123456', '1234567 ext 89']) assert.throws(() => normalizeAdminPhone(value));
});
