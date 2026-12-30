const {test}=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..'),ts=require(path.join(root,'node_modules/typescript')), {Prisma}=require(path.join(root,'node_modules/@prisma/client'));
const source=fs.readFileSync(path.join(root,'app/api/deliveries/route.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function setup({permissions=['deliveries:view','deliveries:edit'],rows=[],jobs=[],enabled=true}={}) {
 const queries=[];
 const modules={
  '@/lib/fez/linked-orders':{}, '@/lib/fez/shop-store':{}, '@/lib/fez/shop-policy':{}, '@/lib/fez/quote-guard':{}, 'node:crypto':require('node:crypto'), '@prisma/client':{Prisma},
  '@/lib/prisma':{prisma:{$queryRaw:async sql=>{queries.push(sql);return queries.length===1?rows:jobs;}}},
  '@/app/api/_lib/adminAccess':{requireAdminServiceAccess:async(s,a)=>permissions.includes(`${s}:${a}`)?{ok:true}:{ok:false,response:Response.json({message:'Forbidden'},{status:403})}},
  '@/lib/activity/route':{withAdminActivity:(_,fn)=>fn},
 };
 const context={exports:{},require:id=>{assert.ok(id in modules,id);return modules[id]},process:{env:{FEZ_DELIVERIES_ENABLED:enabled?'1':'0'}},Response};
 vm.runInNewContext(compiled,context);
 return {get:context.exports.GET,queries};
}
test('list denies access before querying and respects disabled booking',async()=>{
 for(const options of [{permissions:[],status:403},{enabled:false,status:404}]) {const x=setup(options);assert.equal((await x.get()).status,options.status);assert.equal(x.queries.length,0);}
});
test('empty list takes one query and cannot grant creation to read-only users',async()=>{
 const x=setup({permissions:['deliveries:view']});const r=await x.get();assert.equal(r.status,200);assert.deepEqual(await r.json(),{deliveries:[],canCreate:false});assert.equal(x.queries.length,1);
 assert.match(x.queries[0].sql,/LIMIT 50/);
 assert.deepEqual(x.queries[0].values,[1,0,0,0]);
});
test('all 50 records use one batch detail query and serialize bigint prices safely',async()=>{
 const rows=Array.from({length:50},(_,i)=>({orderId:`D-${i}`,kind:'GENERAL',sourceType:'PROCUREMENT',sourceId:'P-1',createdAt:new Date('2026-12-22')}));
 const x=setup({permissions:['deliveries:view','deliveries:edit','procurement:view','shipping_only:view','store_mgt:view'],rows,jobs:[{orderId:'D-0',quoteTotalMinor:295116n,recipientName:' Example ',recipientCity:'Ogba',recipientState:' Lagos ',description:'null'}]});
 const r=await x.get(),data=await r.json();assert.equal(r.status,200);assert.equal(x.queries.length,2);assert.equal(data.deliveries.length,50);assert.equal(data.canCreate,true);
 assert.equal(data.deliveries[0].quoteTotalMinor,295116);assert.equal(data.deliveries[0].recipientName,'Example');assert.equal(data.deliveries[0].destination,'Ogba, Lagos');assert.equal(data.deliveries[0].description,null);assert.equal(data.deliveries[0].sourceType,'PROCUREMENT');assert.equal(data.deliveries[1].quoteTotalMinor,null);
 assert.deepEqual(x.queries[0].values,[1,1,1,1]);assert.equal(x.queries[1].values.length,50);assert.match(x.queries[1].sql,/NOT EXISTS/);assert.equal(r.headers.get('Cache-Control'),'private, no-store');
});

test('booking date comes from confirmed event history, preserving the draft date in two queries',async()=>{
 const createdAt=new Date('2026-12-24T15:35:47Z'),bookedAt=new Date('2026-12-29T10:24:53Z');
 const x=setup({rows:[{orderId:'D-1',createdAt}],jobs:[{orderId:'D-1',status:'BOOKED',bookedAt}]});
 const data=await (await x.get()).json();
 assert.equal(data.deliveries[0].createdAt,createdAt.toISOString());
 assert.equal(data.deliveries[0].bookedAt,bookedAt.toISOString());
 assert.equal(x.queries.length,2);
 assert.match(x.queries[1].sql,/SELECT MIN\(e.createdAt\) FROM shop_fez_events e WHERE e.jobId=j.id AND e.kind='BOOKED'/);
});
