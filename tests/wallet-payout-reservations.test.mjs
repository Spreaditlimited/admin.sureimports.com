import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

let state, queue = Promise.resolve(), transfers, requests, timeout, failNotice;
const user = { pidUser: 'customer', userEmail: 'fixture@example.test', userFirstname: 'Fixture', userLastname: 'Customer' };
function reset(balance = 1000) { state = { entries: balance ? [{ id:'funding', walletId:'wallet', amount:balance, type:'CREDIT', categoryId:'PAYSTACK:fixture' }] : [], payouts:[], debits:[], notices:[], balance }; transfers = {}; requests = []; timeout = false; failNotice = false; }
const tx = {
  async $executeRaw(strings, ...values) {
    if (!strings.join('?').startsWith('INSERT INTO payout_request_notifications')) throw Error('Unexpected queue mutation');
    if (failNotice) throw Error('Synthetic queue failure');
    state.notices.push(values[0]); return 1;
  },
  async $queryRaw(strings, ...v) {
    const sql = strings.join('?');
    if (sql.includes('FROM Wallet')) return v[0] === 'customer' || v[0] === 'wallet' ? [{ id:'wallet', currency:'NGN' }] : [];
    if (sql.includes('FROM Transaction')) return state.entries.filter(x => x.walletId === v[0]);
    if (sql.includes('FROM payoutrequest')) return state.payouts.filter(x => x.pidUser === v[0]);
    throw Error(sql);
  },
  wallet: {
    async upsert() { return { id:'wallet', currency:'NGN', balance:state.balance }; },
    async update({data}) { if(typeof data.balance === 'number') state.balance=data.balance; else state.balance+=data.balance.increment; return {id:'wallet'}; },
  },
  transaction: {
    async findFirst({where}) { return state.entries.find(x => Object.entries(where).every(([k,v])=>x[k]===v)) || null; },
    async findMany() { return state.entries; },
    async create({data}) { const row = {id:`entry-${state.entries.length}`, ...data}; state.entries.push(row); return row; },
  },
  payoutrequest: {
    async create({data}) { const row={...data}; state.payouts.push(row); return row; },
    async findMany() { return state.payouts; },
    async findUnique({where}) { return state.payouts.find(p=>p.pidPayout===where.pidPayout) || null; },
    async findUniqueOrThrow(args) { const row=await this.findUnique(args); if(!row)throw Error('Missing payout');return row; },
    async update({where,data}) { const row=await this.findUniqueOrThrow({where}); Object.assign(row,data); return {...row}; },
  },
  users: {async findUnique() { return user; }, async findUniqueOrThrow(){return user;}},
  debits: {
    async findMany() {return state.debits;},
    async findUnique({where}) {return state.debits.find(d=>d.pidDebit===where.pidDebit)||null;},
    async upsert({where,create}) {let row=state.debits.find(d=>d.pidDebit===where.pidDebit);if(!row){row={...create};state.debits.push(row);}return row;},
  },
};
const db = { ...tx, $transaction(fn) { const run=queue.then(async()=>{const before=structuredClone(state);try{return await fn(tx);}catch(e){state=before;throw e;}});queue=run.catch(()=>{});return run; } };
globalThis.__payoutDb=db;
const hook=registerHooks({resolve(s,c,n){if(s==='@prisma/client')return{url:'data:text/javascript,export const TransactionType={CREDIT:"CREDIT",DEBIT:"DEBIT"};export const WalletType={MAIN:"MAIN"}',shortCircuit:true};if(s==='@/lib/prisma')return{url:'data:text/javascript,export const prisma=globalThis.__payoutDb',shortCircuit:true};if(s.startsWith('.')&&!s.endsWith('.ts'))return n(new URL(s+'.ts',c.parentURL).href,c);return n(s,c);}});
const payouts=await import('../lib/walletPayouts.ts');
const ledger=await import('../lib/walletLedger.ts');
const policy=await import('../lib/walletReservations.ts');
hook.deregister();
process.env.NEXT_SECRET_PAYSTACK_SECRET_KEY='sk_live_synthetic_not_sent';
globalThis.fetch=async(url, options)=>{
 const path=new URL(url).pathname;
 if(path==='/transfer') { const data=JSON.parse(options.body);requests.push(data);transfers[data.reference]={...data,status:'pending',domain:'live',transfer_code:'TRF_fixture',recipient:{recipient_code:data.recipient}};if(timeout)throw Error('Synthetic timeout');return Response.json({status:true,data:transfers[data.reference]}); }
 if(path.startsWith('/transfer/verify/')) { const data=transfers[path.split('/').at(-1)];return Response.json({status:Boolean(data),data},{status:data?200:404}); }
 throw Error('Unexpected network call');
};
const request=(amount=800,id='PAYOUT_fixture')=>payouts.reserveWalletPayout({pidUser:'customer',amount,pidPayout:id,reference:`PAYOUT_${id}`,recipient:'RCP_fixture'});
const funds=()=>db.$transaction(tx=>policy.lockedWalletFunds(tx,'customer'));
const spend=(amount,reference='DEBIT:order')=>ledger.recordWalletDebit(db,user,{amount,reference,description:'Test purchase'});
const latest=()=>state.payouts[0];

test('withdrawal amounts reject malformed, nonfinite, fractional kobo and zero amounts; fee rule is unchanged',()=>{
 for(const amount of ['', 'bad', 0,-1,Infinity,'1.001',{},true])assert.throws(()=>policy.payoutAmount(amount));
 assert.equal(policy.payoutAmount('1500.25'),1500.25);
 for(const amount of [1500,30000,49000,200000,0.25])assert.equal(payouts.payoutNetMinor(amount),Math.round((amount-Math.min(amount*0.02,2500))*100));
});
test('request reserves gross funds without creating a debit; display and spending use available balance',async()=>{
 reset();await request();assert.equal((await funds()).available,200);assert.equal((await ledger.getWalletLedger(db,user)).balance,200);assert.equal(state.balance,1000);assert.equal(state.debits.length,0);assert.equal(state.notices.length,1);
 await assert.rejects(spend(201),/reserved/);await spend(200);assert.equal((await funds()).available,0);
});
test('cancellation releases funds once, preserves audit history and enforces ownership',async()=>{
 reset();await request();await assert.rejects(payouts.cancelWalletPayout(latest().pidPayout,'someone-else'));
 await payouts.cancelWalletPayout(latest().pidPayout,'customer');await payouts.cancelWalletPayout(latest().pidPayout,'customer');assert.equal((await funds()).available,1000);assert.equal(state.payouts.length,1);assert.equal(state.entries.length,1);await spend(1000);
});
test('parallel requests serialize; only one can reserve the same funds',async()=>{
 reset();const results=await Promise.allSettled([request(800,'one'),request(800,'two')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(state.payouts.length,1);
});
test('request racing with a purchase cannot overspend',async()=>{
 reset();const results=await Promise.allSettled([spend(600),request(800)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.ok((await funds()).available>=0);
});
test('legacy pending requests reserve funds automatically; underfunded requests cannot be sent',async()=>{
 reset(100);state.payouts.push({pidPayout:'legacy',pidUser:'customer',status:'pending',xStatus:'PENDING',amount:500,reference:'PAYOUT_legacy',recipient:'RCP_fixture'});
 assert.equal((await funds()).reserved,500);await assert.rejects(payouts.executeWalletPayout('legacy'),/no longer fully funded/);assert.equal(requests.length,0);
});
test('provider pending is not paid; duplicate approvals do not resend; cancellation cannot race processing',async()=>{
 reset();await request();await Promise.all([payouts.executeWalletPayout(latest().pidPayout),payouts.executeWalletPayout(latest().pidPayout)]);
 assert.equal(requests.length,1);assert.equal(latest().status,'processing');assert.equal(state.debits.length,0);assert.equal((await funds()).reserved,800);await assert.rejects(payouts.cancelWalletPayout(latest().pidPayout,'customer'),/not been sent/);
});
test('success debits gross once, sends net and releases reservation without a second subtraction',async()=>{
 reset();await request();await payouts.executeWalletPayout(latest().pidPayout);assert.equal(requests[0].amount,78400);transfers[latest().reference].status='success';
 const results=await Promise.all([payouts.reconcileWalletPayout(latest().pidPayout),payouts.reconcileWalletPayout(latest().pidPayout)]);
 assert.equal(results.filter(r=>r.newlyPaid).length,1);assert.equal(latest().status,'Paid');assert.equal(state.debits.length,1);assert.equal(state.debits[0].amount,800);assert.equal(state.balance,200);assert.equal((await funds()).available,200);assert.equal((await funds()).reserved,0);
 await ledger.syncLegacyWalletDebits(db,user);assert.equal(state.entries.filter(x=>x.type==='DEBIT').length,1);assert.equal(state.balance,200);
});
test('timeout or missing provider confirmation retains funds and never automatically resends',async()=>{
 reset();await request();timeout=true;await assert.rejects(payouts.executeWalletPayout(latest().pidPayout));assert.equal((await funds()).reserved,800);await payouts.executeWalletPayout(latest().pidPayout);assert.equal(requests.length,1);
 delete transfers[latest().reference];await assert.rejects(payouts.executeWalletPayout(latest().pidPayout),/remain reserved/);assert.equal(requests.length,1);assert.equal((await funds()).reserved,800);
});
test('mismatched amount, recipient, currency, environment or reference cannot settle',async()=>{
 reset();await request();await payouts.executeWalletPayout(latest().pidPayout);const ref=latest().reference;const original=structuredClone(transfers[ref]);
 for(const mismatch of [{amount:1},{recipient:{recipient_code:'RCP_wrong'}},{currency:'USD'},{domain:'test'},{reference:'wrong'}]){transfers[ref]={...original,status:'success',...mismatch};await assert.rejects(payouts.reconcileWalletPayout(latest().pidPayout),/do not match/);}
 assert.equal(latest().status,'processing');assert.equal(state.debits.length,0);assert.equal((await funds()).reserved,800);
});
test('verified failure releases funds without a debit; an unknown provider state retains them',async()=>{
 reset();await request();await payouts.executeWalletPayout(latest().pidPayout);transfers[latest().reference].status='unrecognized';await payouts.reconcileWalletPayout(latest().pidPayout);assert.equal((await funds()).reserved,800);
 transfers[latest().reference].status='failed';await payouts.reconcileWalletPayout(latest().pidPayout);assert.equal((await funds()).available,1000);assert.equal(state.debits.length,0);await assert.rejects(payouts.executeWalletPayout(latest().pidPayout));assert.equal(requests.length,1);
});
test('verified reversal credits gross once and stale pending events cannot undo paid state',async()=>{
 reset();await request();await payouts.executeWalletPayout(latest().pidPayout);const ref=latest().reference;transfers[ref].status='success';await payouts.reconcileWalletPayout(latest().pidPayout);
 transfers[ref].status='pending';await payouts.reconcileWalletPayout(latest().pidPayout);assert.equal(latest().status,'Paid');
 transfers[ref].status='reversed';await payouts.reconcileWalletPayout(latest().pidPayout);assert.equal((await funds()).available,1000);assert.equal(state.balance,1000);assert.equal(state.entries.filter(x=>x.categoryId?.startsWith('PAYOUT_REVERSAL')).length,1);
 await assert.rejects(payouts.reconcileWalletPayout(latest().pidPayout));assert.equal(state.balance,1000);
});
test('settlement failure rolls back legacy debit and ledger together and preserves reservation for retry',async()=>{
 reset();await request();await payouts.executeWalletPayout(latest().pidPayout);transfers[latest().reference].status='success';const create=tx.transaction.create;tx.transaction.create=async()=>{throw Error('Synthetic DB failure');};
 await assert.rejects(payouts.reconcileWalletPayout(latest().pidPayout));assert.equal(state.debits.length,0);assert.equal((await funds()).reserved,800);tx.transaction.create=create;await payouts.reconcileWalletPayout(latest().pidPayout);assert.equal(state.debits.length,1);assert.equal(state.balance,200);
});

test('notification job commits atomically with a new payout; queue failure rolls the reservation back',async()=>{
 reset();failNotice=true;await assert.rejects(request(),/queue failure/);assert.equal(state.payouts.length,0);assert.equal(state.notices.length,0);assert.equal((await funds()).available,1000);failNotice=false;await request();assert.equal(state.notices.length,1);
});
