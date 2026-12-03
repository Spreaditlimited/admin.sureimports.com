const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const bcrypt = require('bcryptjs');
let state, mails, now, queue=Promise.resolve(), failMail=false, failUpdate=false;
const realNow=Date.now;
const OLD_ENV='legacy-environment-fixture';
const NEW='New-secure-passcode-42';
const KEY=process.env.JWT_SECRET, ENV=process.env.ADMIN_PAYOUT_PASSCODE;
process.env.JWT_SECRET='synthetic-test-secret-not-used-in-production';
Date.now=()=>now;
const owner={pidUser:'owner',userStatus:'superadmin',userEmail:'owner@example.test'};
function reset() { now=1796300000000;state={security:null,rates:{},events:[],admins:{owner:{...owner},owner2:{pidUser:'owner2',userStatus:'L1',userEmail:'second@example.test'},reviewer:{pidUser:'reviewer',userStatus:'admin',userEmail:'reviewer@example.test'}}};mails=[];failMail=false;failUpdate=false;process.env.ADMIN_PAYOUT_PASSCODE=OLD_ENV; }
const rate=()=>({challengeJson:null,resetWindowAt:null,resetSends:0,resetLastSentAt:null,approvalWindowAt:null,approvalFailures:0,lockedUntil:null});
const tx={
 async $queryRaw(strings,...v){const q=strings.join('?');
  if(q.includes('FROM admin_payout_security_admin'))return state.rates[v[0]]?[{...state.rates[v[0]]}]:[];
  if(q.includes('FROM admin_payout_security'))return state.security?[{...state.security}]:[];
  if(q.includes('FROM admin WHERE'))return state.admins[v[0]]?[{...state.admins[v[0]]}]:[];
  throw Error(q);
 },
 async $executeRaw(strings,...v){const q=strings.join('?');
  if(q.startsWith('INSERT IGNORE INTO admin_payout_security_admin')){state.rates[v[0]] ||= rate();return 1;}
  if(q.startsWith('INSERT IGNORE INTO admin_payout_security ')){state.security ||= {passcodeHash:null,version:0};return 1;}
  if(q.startsWith('INSERT INTO admin_payout_security_events')){state.events.push({id:v[0],pidAdmin:v[1],action:v[2]});return 1;}
  if(q.startsWith('UPDATE admin_payout_security SET')){if(failUpdate)throw Error('Synthetic database failure');state.security={passcodeHash:v[0],version:v[1],updatedBy:v[2]};return 1;}
  if(q.startsWith('UPDATE admin_payout_security_admin SET')){
   if(q.includes('resetWindowAt=')){Object.assign(state.rates[v[4]],{challengeJson:v[0],resetWindowAt:v[1],resetSends:v[2],resetLastSentAt:v[3]});return 1;}
   if(q.includes('SET challengeJson=?')){state.rates[v[1]].challengeJson=v[0];return 1;}
   if(q.includes('SET approvalFailures=?')){Object.assign(state.rates[v[3]],{approvalFailures:v[0],approvalWindowAt:v[1],lockedUntil:v[2]});return 1;}
   if(q.includes('WHERE pidAdmin=')){const r=state.rates[v[0]];if(q.includes('challengeJson=NULL'))r.challengeJson=null;else Object.assign(r,{approvalFailures:0,approvalWindowAt:null,lockedUntil:null});return 1;}
   for(const r of Object.values(state.rates))Object.assign(r,{challengeJson:null,approvalFailures:0,approvalWindowAt:null,lockedUntil:null});return 1;
  }
  throw Error(q);
 },
};
const db={...tx,admin:{async findUnique({where}){return state.admins[where.pidUser]||null;}},$transaction(fn){const run=queue.then(async()=>{const before=structuredClone(state);try{return await fn(tx);}catch(e){state=before;throw e;}});queue=run.catch(()=>{});return run;}};
const source=ts.transpileModule(fs.readFileSync('lib/payouts/passcode.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
const moduleObject={exports:{}};
new Function('require','module','exports',source)(id=>{
 if(id==='@/lib/prisma')return{prisma:db};
 if(id==='@/lib/email/config/sendEmail')return async(to,subject,body)=>{if(failMail)throw Error('Synthetic email failure');mails.push({to,subject,body});};
 return require(id);
},moduleObject,moduleObject.exports);
const api=moduleObject.exports;
const code=()=>mails.at(-1).body.match(/<strong>(\d{6})<\/strong>/)[1];
const wrong=()=>code()==='000000'?'111111':'000000';

test.after(()=>{Date.now=realNow;if(KEY===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=KEY;if(ENV===undefined)delete process.env.ADMIN_PAYOUT_PASSCODE;else process.env.ADMIN_PAYOUT_PASSCODE=ENV;});

test('environment fallback works before setup; missing configuration never enables a default',async()=>{
 reset();await api.verifyPayoutPasscode('reviewer',OLD_ENV);assert.equal(state.security.passcodeHash,null);delete process.env.ADMIN_PAYOUT_PASSCODE;await assert.rejects(api.verifyPayoutPasscode('reviewer','admin123'),e=>e.status===409);assert.equal(state.events.length,0);
});
test('registered email is fixed, code is hashed and status exposes neither code nor passcode',async()=>{
 reset();const result=await api.requestPayoutPasscodeReset('owner');assert.equal(mails[0].to,owner.userEmail);assert.equal(result.email,'o***@example.test');assert.equal(result.expiresInSeconds,600);
 const challenge=JSON.parse(state.rates.owner.challengeJson);assert.equal(challenge.hash.length,64);assert.ok(!state.rates.owner.challengeJson.includes(code()));assert.ok(!JSON.stringify(await api.payoutPasscodeStatus('owner')).includes(OLD_ENV));assert.equal((await api.payoutPasscodeStatus('reviewer')).canManage,false);
});
test('only superadmins may request codes or reset passcodes',async()=>{
 reset();await assert.rejects(api.requestPayoutPasscodeReset('reviewer'),e=>e.status===403);await assert.rejects(api.resetPayoutPasscode('reviewer','000000',NEW),e=>e.status===403);assert.equal(mails.length,0);assert.equal(state.security,null);
});
test('first setup works without an env value and keeps approval locked until setup completes',async()=>{
 reset();delete process.env.ADMIN_PAYOUT_PASSCODE;assert.equal((await api.payoutPasscodeStatus('owner')).configured,false);await api.requestPayoutPasscodeReset('owner');await api.resetPayoutPasscode('owner',code(),NEW);await api.verifyPayoutPasscode('reviewer',NEW);assert.equal((await api.payoutPasscodeStatus('owner')).configured,true);
});
test('reset stores bcrypt only, takes effect immediately and permanently supersedes the env fallback',async()=>{
 reset();await api.requestPayoutPasscodeReset('owner');await api.resetPayoutPasscode('owner',code(),NEW);assert.notEqual(state.security.passcodeHash,NEW);assert.ok(await bcrypt.compare(NEW,state.security.passcodeHash));assert.equal(state.security.version,1);assert.equal(state.security.updatedBy,'owner');
 await api.verifyPayoutPasscode('reviewer',NEW);await assert.rejects(api.verifyPayoutPasscode('reviewer',OLD_ENV),e=>e.status===401);process.env.ADMIN_PAYOUT_PASSCODE='different-legacy-value';await assert.rejects(api.verifyPayoutPasscode('reviewer','different-legacy-value'),e=>e.status===401);assert.equal(state.events.filter(e=>e.action==='PASSCODE_RESET').length,1);
});
test('single-use codes cannot be replayed or used by a different admin',async()=>{
 reset();await api.requestPayoutPasscodeReset('owner');const original=code();await assert.rejects(api.resetPayoutPasscode('owner2',original,NEW),e=>e.status===400);await api.resetPayoutPasscode('owner',original,NEW);await assert.rejects(api.resetPayoutPasscode('owner',original,'Another-secure-passcode'),e=>e.status===400);assert.equal(state.security.version,1);
});
test('expiry, changed email and revoked authority invalidate a challenge',async()=>{
 reset();await api.requestPayoutPasscodeReset('owner');now+=600001;await assert.rejects(api.resetPayoutPasscode('owner',code(),NEW),e=>e.status===400);
 reset();await api.requestPayoutPasscodeReset('owner');state.admins.owner.userEmail='changed@example.test';await assert.rejects(api.resetPayoutPasscode('owner',code(),NEW),e=>e.status===400);
 reset();await api.requestPayoutPasscodeReset('owner');state.admins.owner.userStatus='admin';await assert.rejects(api.resetPayoutPasscode('owner',code(),NEW),e=>e.status===403);
});
test('incorrect attempts persist across requests and exhaust the code after five attempts',async()=>{
 reset();await api.requestPayoutPasscodeReset('owner');for(let i=0;i<5;i++)await assert.rejects(api.resetPayoutPasscode('owner',wrong(),NEW),e=>e.status===400);assert.equal(JSON.parse(state.rates.owner.challengeJson).attempts,5);await assert.rejects(api.resetPayoutPasscode('owner',code(),NEW));assert.equal(state.security.passcodeHash,null);assert.equal(state.events.filter(e=>e.action==='RESET_CODE_REJECTED').length,5);
});
test('resend cooldown and hourly limits survive new requests; a new code invalidates the old one',async()=>{
 reset();await api.requestPayoutPasscodeReset('owner');const old=code();await assert.rejects(api.requestPayoutPasscodeReset('owner'),e=>e.status===429);for(let i=0;i<4;i++){now+=60001;await api.requestPayoutPasscodeReset('owner');}assert.equal(mails.length,5);assert.equal(state.rates.owner.resetSends,5);now+=60001;await assert.rejects(api.requestPayoutPasscodeReset('owner'),e=>e.status===429);
 // A stale code from the first challenge has a different digest even if the random digits coincide.
 const c=JSON.parse(state.rates.owner.challengeJson);assert.notEqual(c.nonce,undefined);if(old!==code())await assert.rejects(api.resetPayoutPasscode('owner',old,NEW));now+=3600001;await api.requestPayoutPasscodeReset('owner');assert.equal(state.rates.owner.resetSends,1);
});
test('email failures invalidate that code and retain send throttles',async()=>{
 reset();failMail=true;await assert.rejects(api.requestPayoutPasscodeReset('owner'),e=>e.status===503);assert.equal(state.rates.owner.challengeJson,null);assert.equal(state.rates.owner.resetSends,1);failMail=false;await assert.rejects(api.requestPayoutPasscodeReset('owner'),e=>e.status===429);assert.equal(state.events.at(-1).action,'RESET_EMAIL_FAILED');
});
test('approval brute force is limited per admin; a valid reset clears lockouts',async()=>{
 reset();for(let i=0;i<5;i++)await assert.rejects(api.verifyPayoutPasscode('reviewer','wrong'),e=>e.status===(i===4?429:401));await assert.rejects(api.verifyPayoutPasscode('reviewer',OLD_ENV),e=>e.status===429);await api.verifyPayoutPasscode('owner',OLD_ENV);
 await api.requestPayoutPasscodeReset('owner');await api.resetPayoutPasscode('owner',code(),NEW);await api.verifyPayoutPasscode('reviewer',NEW);assert.equal(state.rates.reviewer.lockedUntil,null);
});
test('concurrent reset submissions consume a challenge once and invalidate other outstanding codes',async()=>{
 reset();await api.requestPayoutPasscodeReset('owner');const first=code();await api.requestPayoutPasscodeReset('owner2');const second=code();const results=await Promise.allSettled([api.resetPayoutPasscode('owner',first,NEW),api.resetPayoutPasscode('owner',first,'Another-secure-passcode')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(state.security.version,1);assert.equal(state.rates.owner2.challengeJson,null);await assert.rejects(api.resetPayoutPasscode('owner2',second,NEW));
});
test('database failure preserves the old credential and unconsumed challenge',async()=>{
 reset();await api.requestPayoutPasscodeReset('owner');failUpdate=true;await assert.rejects(api.resetPayoutPasscode('owner',code(),NEW));assert.equal(state.security.passcodeHash,null);assert.ok(state.rates.owner.challengeJson);await api.verifyPayoutPasscode('reviewer',OLD_ENV);failUpdate=false;await api.resetPayoutPasscode('owner',code(),NEW);
});
test('passcode length/byte limits prevent bcrypt truncation and reject weak or malformed input',async()=>{
 reset();await api.requestPayoutPasscodeReset('owner');for(const value of ['short', ' leading-space-passcode', 'trailing-space-passcode ', 'x'.repeat(73),'🚀'.repeat(20),{},null])await assert.rejects(api.resetPayoutPasscode('owner',code(),value));
 const max='x'.repeat(72);await api.resetPayoutPasscode('owner',code(),max);await api.verifyPayoutPasscode('reviewer',max);await assert.rejects(api.verifyPayoutPasscode('reviewer',max+'extra'),e=>e.status===401);
});
