const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript');
const {NextRequest}=require('next/server');
function load(file,deps={}){const exports={};new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,id=>id in deps?deps[id]:require(id));return exports;}
const policy=load('lib/procurement/buyer-policy.ts');
const passwords=load('lib/admin-password.ts');
const {proxy}=load('proxy.ts',{'@/lib/jwt':{verifyToken:t=>t==='valid'?{pidUser:'fixture-admin'}:null},'@/lib/procurement/buyer-policy':policy});
const request=(path,token='valid')=>new NextRequest('http://localhost:3025'+path,{headers:token?{cookie:'token='+token}:{}});
test('access endpoint authenticates itself without recursively invoking the proxy',async()=>{
 const old=global.fetch;try{global.fetch=()=>{throw Error('Recursion');};assert.equal((await proxy(request('/api/auth/access-boundary'))).headers.get('x-middleware-next'),'1');assert.equal((await proxy(request('/dashboard',null))).headers.get('x-middleware-next'),'1');}finally{global.fetch=old;}
});
test('a fresh server decision denies customer endpoints and redirects restricted dashboard pages',async()=>{
 const old=global.fetch;let calls=0;try{global.fetch=async(url,options)=>{calls++;assert.equal(new URL(url).pathname,'/api/auth/access-boundary');assert.equal(options.cache,'no-store');assert.equal(options.headers.cookie,'token=valid');return Response.json({restricted:true});};assert.equal((await proxy(request('/api/get-data/order-many'))).status,403);assert.equal((await proxy(request('/dashboard/financials'))).status,307);assert.equal((await proxy(request('/api/procurement/buying'))).headers.get('x-middleware-next'),'1');assert.equal(calls,3);}finally{global.fetch=old;}
});
test('reviewer/super decisions pass while network failures and malformed replies fail closed',async()=>{
 const old=global.fetch;try{global.fetch=async()=>Response.json({restricted:false});assert.equal((await proxy(request('/dashboard/financials'))).headers.get('x-middleware-next'),'1');for(const result of [()=>Promise.reject(Error('network')),async()=>Response.json({})]){global.fetch=result;assert.equal((await proxy(request('/api/get-data/order-many'))).status,503);}}finally{global.fetch=old;}
});
test('protected API boundary reads current database grants and returns no identity or customer data',async()=>{
 let row={userStatus:'L2',canView:1,warehouseView:0,fundingView:0,permissionCount:1n};
 const {GET}=load('app/api/auth/access-boundary/route.ts',{'@/lib/admin-password':passwords,'@/lib/jwt':{verifyToken:t=>t==='valid'?{pidUser:'fixture-admin',userStatus:'superadmin'}:null},'@/lib/prisma':{prisma:{$queryRaw:async()=>row?[row]:[]}},'@/lib/procurement/buyer-policy':policy});
 assert.equal((await GET(request('/api/auth/access-boundary',null))).status,401);
 let r=await GET(request('/api/auth/access-boundary'));assert.deepEqual(await r.json(),{restricted:true});assert.equal(r.headers.get('cache-control'),'private, no-store');
 row={...row,canView:0,permissionCount:0n};assert.deepEqual(await(await GET(request('/api/auth/access-boundary'))).json(),{restricted:true});
 row={...row,userStatus:'L1'};assert.deepEqual(await(await GET(request('/api/auth/access-boundary'))).json(),{restricted:false});row=null;assert.equal((await GET(request('/api/auth/access-boundary'))).status,401);
});

test('a stale session cannot prevent fresh login and redirects protected pages to sign-in',async()=>{
 const old=global.fetch;try{global.fetch=()=>{throw Error('Login must authenticate itself');};assert.equal((await proxy(request('/api/auth/login'))).headers.get('x-middleware-next'),'1');global.fetch=async()=>new Response('',{status:401});const page=await proxy(request('/dashboard'));assert.equal(page.status,307);assert.equal(new URL(page.headers.get('location')).pathname,'/auth/login');assert.equal(page.cookies.get('token').value,'');assert.equal((await proxy(request('/api/auth/me'))).status,401);}finally{global.fetch=old;}
});

test('password reset markers reject old sessions even for super admins',async()=>{
 let sessionVersion;
 const {GET}=load('app/api/auth/access-boundary/route.ts',{'@/lib/admin-password':passwords,'@/lib/jwt':{verifyToken:()=>({pidUser:'fixture-admin',sessionVersion})},'@/lib/prisma':{prisma:{$queryRaw:async()=>[{userStatus:'L1',userSession:'ADMIN_SESSION_new',permissionCount:0n}]}},'@/lib/procurement/buyer-policy':policy});
 assert.equal((await GET(request('/api/auth/access-boundary'))).status,401);
 sessionVersion='ADMIN_SESSION_old';assert.equal((await GET(request('/api/auth/access-boundary'))).status,401);
 sessionVersion='ADMIN_SESSION_new';assert.equal((await GET(request('/api/auth/access-boundary'))).status,200);
});
