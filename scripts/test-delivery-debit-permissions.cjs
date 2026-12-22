const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));
const source = fs.readFileSync(path.join(root, 'app/api/deliveries/request/route.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
class ShopDeliveryError extends Error { constructor(message, status=400) { super(message); this.status=status; } }
let permissions = new Set(), linked = null, changes = [], reads = 0;
const modules = {
  '@/lib/fez/linked-orders': { deliverySourceService: () => 'procurement' },
  'next/server': { after: () => {} },
  '@/lib/prisma': { prisma: { $queryRaw: async () => linked ? [{sourceType:linked}] : [] } },
  '@/app/api/_lib/adminAccess': { requireAdminServiceAccess: async (service, action) => permissions.has(`${service}:${action}`) ? {ok:true,admin:{pidUser:'operator'}} : {ok:false,response:Response.json({message:'Forbidden'}, {status:403})} },
  '@/lib/activity/route': { withAdminActivity: (_route, fn) => fn, describeActivity: () => {} },
  '@/lib/fez/shop-store': { shopDeliveryStore: () => ({read: async () => { reads++; return {}; }, change: async (_id,_actor,canBook,body) => { if(body.action==='book' && !canBook) throw new ShopDeliveryError('Forbidden',403); changes.push({canBook, body}); return {id:'job'}; }}) },
  '@/lib/fez/shop-policy': { ShopDeliveryError },
  '@/lib/fez/http': { kickFezJob: () => {} },
};
const context = {exports:{}, require: id => {assert.ok(modules[id], id); return modules[id];}, Response, Request, URL, Buffer, process, AbortSignal};
vm.runInNewContext(compiled, context);
const { GET, POST } = context.exports;
const base='http://localhost:3024/api/deliveries/request';
const get=async(id='DELIVERY-1') => { const r=await GET(new Request(base+'?orderId='+id)); return {status:r.status, data:await r.json()}; };
const post=async(id='DELIVERY-1') => POST(new Request(base,{method:'POST',headers:{origin:'http://localhost:3024','content-type':'application/json'},body:JSON.stringify({orderId:id,action:'book'})}));
const grant=(...values)=>{ permissions=new Set(values.flatMap(v=>[`${v}:view`,`${v}:edit`])); changes=[]; linked=null; };
(async()=>{
 grant('deliveries');
 assert.equal((await get()).data.canBook,true);
 assert.equal((await post()).status,200);
 assert.equal(changes[0].canBook,true);
 assert.equal(permissions.has('dashboard:edit'),false);
 console.log('PASS deliveries-only operator can view and approve debit');
 permissions.delete('deliveries:edit');
 assert.equal((await get()).data.canBook,false);
 assert.equal((await post()).status,403);
 console.log('PASS read-only/revoked delivery editing cannot approve');
 grant();
 assert.equal((await get()).status,403);
 assert.equal((await post()).status,403);
 assert.equal(changes.length,0);
 console.log('PASS unassigned administrator denied');
 grant('deliveries'); linked='PROCUREMENT';
 assert.equal((await get()).status,403);
 assert.equal((await post()).status,403);
 assert.equal(changes.length,0);
 console.log('PASS linked order still requires its service permission');
 grant('deliveries','procurement'); linked='PROCUREMENT';
 assert.equal((await get()).data.canBook,true);
 assert.equal((await post()).status,200);
 console.log('PASS linked order operator can approve without payments access');
 grant('store_mgt','deliveries');
 assert.equal((await get('STORE-1')).data.canBook,true);
 assert.equal((await post('STORE-1')).status,200);
 console.log('PASS store delivery approval with deliveries access');
 grant('store_mgt');
 assert.equal((await get('STORE-1')).data.canBook,false);
 assert.equal((await post('STORE-1')).status,403);
 console.log('PASS store-only operator cannot approve debit');
 grant('store_mgt','dashboard');
 assert.equal((await get('STORE-1')).data.canBook,true);
 assert.equal((await post('STORE-1')).status,200);
 console.log('PASS existing payments approval retained');
})().catch(e=>{console.error(e);process.exitCode=1;});
