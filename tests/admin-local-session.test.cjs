const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const path=require('node:path');
const source=fs.readFileSync(path.resolve(__dirname,'../lib/auth/session-cookie.ts'),'utf8');
function policy(environment) {
  const exports={};
  new Function('exports','process',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(exports,{env:{NODE_ENV:environment}});
  return exports;
}
test('Local admin uses its own cookie rather than the customer token',()=>{
  assert.equal(policy('development').ADMIN_SESSION_COOKIE,'si_admin_session');
  assert.notEqual(policy('development').ADMIN_SESSION_COOKIE,'token');
});
test('Production and non-development builds preserve the established cookie',()=>{
  for(const environment of ['production','test',undefined])assert.equal(policy(environment).ADMIN_SESSION_COOKIE,'token');
});
