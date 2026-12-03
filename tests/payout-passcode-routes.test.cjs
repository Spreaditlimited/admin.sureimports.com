const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
class PayoutPasscodeError extends Error { constructor(message,status=400){super(message);this.status=status;} }
function fixture() {
 const state={authorized:true,role:'superadmin',calls:[],notices:[]};
 const deps={
  'next/server':{NextResponse:Response,after:fn=>state.notices.push(fn)},
  '@/app/api/_lib/adminAccess':{requireAdminServiceAccess:async(key,action)=>{assert.equal(key,'payout_requests');state.action=action;return state.authorized?{ok:true,admin:{pidUser:'signed-in-owner',userStatus:state.role}}:{ok:false,response:Response.json({}, {status:401})};}},
  '@/lib/payouts/passcode':{PayoutPasscodeError,payoutPasscodeStatus:async id=>{state.calls.push(['status',id]);return{configured:false,canManage:true,email:'o***@example.test'};},requestPayoutPasscodeReset:async id=>{state.calls.push(['request',id]);if(state.fail)throw state.fail;return{email:'o***@example.test'};},resetPayoutPasscode:async(...args)=>{state.calls.push(['reset',...args]);if(state.fail)throw state.fail;return{configured:true};}},
  '@/lib/prisma':{prisma:{}},'@/lib/email/config/sendEmail':{},
 };
 const mod={exports:{}};const code=ts.transpileModule(fs.readFileSync('app/api/payout-requests/passcode/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',code)(id=>{if(!(id in deps))throw Error(id);return deps[id];},mod,mod.exports);
 const request=(body,origin='https://admin.example.test')=>new Request('https://admin.example.test/api/payout-requests/passcode',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:typeof body==='string'?body:JSON.stringify(body)});
 return{state,api:mod.exports,request};
}
test('settings require authentication and edits require a same-origin superadmin',async()=>{
 const f=fixture();f.state.authorized=false;assert.equal((await f.api.GET()).status,401);assert.equal((await f.api.POST(f.request({action:'request-code'}))).status,401);f.state.authorized=true;f.state.role='admin';assert.equal((await f.api.POST(f.request({action:'request-code'}))).status,403);f.state.role='superadmin';assert.equal((await f.api.POST(f.request({action:'request-code'},'https://attacker.test'))).status,403);assert.equal(f.state.calls.length,0);
});
test('status is no-store; identity and email cannot be chosen by browser input',async()=>{
 const f=fixture();const response=await f.api.GET();assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(f.state.action,'view');
 await f.api.POST(f.request({action:'request-code',pidAdmin:'attacker',email:'attacker@example.test'}));assert.deepEqual(f.state.calls,[['status','signed-in-owner'],['request','signed-in-owner']]);assert.equal(f.state.notices.length,0);
});
test('reset validates matching confirmation, action, JSON and body limits before changing credentials',async()=>{
 const f=fixture();assert.equal((await f.api.POST(f.request({action:'reset',newPasscode:'one',confirmPasscode:'two'}))).status,422);assert.equal((await f.api.POST(f.request({action:'unknown'}))).status,422);assert.equal((await f.api.POST(f.request('{'))).status,400);assert.equal((await f.api.POST(f.request({action:'request-code',extra:'x'.repeat(5000)}))).status,413);assert.equal(f.state.calls.length,0);
});
test('confirmed reset uses signed-in owner and queues notification only after success',async()=>{
 const f=fixture();const response=await f.api.POST(f.request({action:'reset',pidAdmin:'attacker',newPasscode:'long-fixture-passcode',confirmPasscode:'long-fixture-passcode',code:'123456'}));assert.equal(response.status,200);assert.equal(f.state.notices.length,1);assert.deepEqual(f.state.calls,[['reset','signed-in-owner','123456','long-fixture-passcode']]);assert.equal(response.headers.get('cache-control'),'no-store');
});
test('rate limit errors are preserved and infrastructure errors fail closed without disclosure',async()=>{
 const f=fixture();f.state.fail=new PayoutPasscodeError('Please wait.',429);assert.equal((await f.api.POST(f.request({action:'request-code'}))).status,429);f.state.fail=new Error('Secret provider diagnostic');const response=await f.api.POST(f.request({action:'request-code'}));assert.equal(response.status,503);assert.ok(!(await response.text()).includes('Secret provider'));assert.equal(f.state.notices.length,0);
});
