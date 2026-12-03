const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file, mocks) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function('require', 'module', 'exports', source)(name => { if (name in mocks) return mocks[name]; if (name.startsWith('node:')) return require(name); throw Error(`Unexpected dependency ${name}`); }, module, module.exports);
  return module.exports;
}
function fixture(file) {
  const state = { authorized: true, runs: [], notifications: [] };
  class PayoutPasscodeError extends Error { constructor(message, status) { super(message); this.status = status; } }
  const after = fn => state.notifications.push(fn);
  const routes = load(file, {
    'next/server': { NextResponse: Response, after },
    '@/app/api/_lib/adminAccess': { requireAdminServiceAccess: async(key, action) => { assert.equal(key, 'payout_requests'); assert.equal(action, 'edit'); return state.authorized ? {ok:true,admin:{pidUser:'reviewer',userStatus:'admin'}} : {ok:false,response:Response.json({}, {status:403})}; } },
    '@/lib/payouts/passcode': { PayoutPasscodeError, verifyPayoutPasscode: async (pid, value) => { assert.equal(pid, 'reviewer'); if (!process.env.ADMIN_PAYOUT_PASSCODE || value !== process.env.ADMIN_PAYOUT_PASSCODE) throw new PayoutPasscodeError('Invalid payout passcode.', 401); } },
    '@/lib/walletPayoutNotification': { notifyWalletPayout: async()=>{} },
    '@/lib/walletPayouts': {
      executeWalletPayout: async id => { state.runs.push(id); return { payout: {status:state.providerState || 'processing'}, newlyPaid: state.providerState==='Paid' }; },
      reconcileWalletPayout: async id => { state.runs.push(id); return { payout: {status:'Paid'}, newlyPaid:true }; },
      cancelWalletPayout: async(id,owner)=>{state.runs.push({id,owner});return{};},
    },
    '@/lib/walletReservations': { WalletFundsError: class WalletFundsError extends Error {} },
    '@/lib/prisma': { prisma: { payoutrequest: { findUnique: async()=>({pidPayout:'p1',pidUser:'database-owner'}) } } },
  });
  const request=(body,origin='https://admin.example.test')=>new Request('https://admin.example.test/api/payout-requests', {method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
  return { state, routes, request };
}
test('approval requires admin authority, same origin, configured passcode and bounded valid IDs',async()=>{
  process.env.ADMIN_PAYOUT_PASSCODE='fixture-passcode';const f=fixture('app/api/payout-requests/approve-bulk/route.ts');const body={passcode:'fixture-passcode',payoutIds:['p1']};
  f.state.authorized=false;assert.equal((await f.routes.POST(f.request(body))).status,403);f.state.authorized=true;
  assert.equal((await f.routes.POST(f.request(body,'https://attacker.test'))).status,403);
  assert.equal((await f.routes.POST(f.request({...body,passcode:'wrong'}))).status,401);
  delete process.env.ADMIN_PAYOUT_PASSCODE;assert.equal((await f.routes.POST(f.request({...body,passcode:'admin123'}))).status,401);process.env.ADMIN_PAYOUT_PASSCODE='fixture-passcode';
  for(const payoutIds of [[],[1],Array(11).fill('p1')])assert.equal((await f.routes.POST(f.request({...body,payoutIds}))).status,400);
  assert.equal(f.state.runs.length,0);delete process.env.ADMIN_PAYOUT_PASSCODE;
});
test('approval deduplicates IDs; pending initiation does not send a paid receipt',async()=>{
  process.env.ADMIN_PAYOUT_PASSCODE='fixture-passcode';const f=fixture('app/api/payout-requests/approve-bulk/route.ts');
  const response=await f.routes.POST(f.request({passcode:'fixture-passcode',payoutIds:['p1','p1']}));const data=await response.json();assert.equal(data.results.length,1);assert.match(data.results[0].message,/remain reserved/);assert.deepEqual(f.state.runs,['p1']);assert.equal(f.state.notifications.length,0);
  f.state.providerState='Paid';await f.routes.POST(f.request({passcode:'fixture-passcode',payoutIds:['p1']}));assert.equal(f.state.notifications.length,1);delete process.env.ADMIN_PAYOUT_PASSCODE;
});
test('admin cancellation obtains ownership from saved request; untrusted owner input is ignored',async()=>{
 const f=fixture('app/api/payout-requests/cancel/route.ts');await f.routes.POST(f.request({pidPayout:'p1',pidUser:'attacker'}));assert.deepEqual(f.state.runs,[{id:'p1',owner:'database-owner'}]);
 f.state.authorized=false;assert.equal((await f.routes.POST(f.request({pidPayout:'p1'}))).status,403);assert.equal(f.state.runs.length,1);
});
test('manual reconciliation is an authorized same-origin action and never starts a transfer',async()=>{
 const f=fixture('app/api/payout-requests/reconcile/route.ts');assert.equal((await f.routes.POST(f.request({pidPayout:'p1'},'https://attacker.test'))).status,403);assert.equal(f.state.runs.length,0);
 const result=await f.routes.POST(f.request({pidPayout:'p1'}));assert.equal(result.status,200);assert.equal(f.state.notifications.length,1);assert.deepEqual(f.state.runs,['p1']);
});
