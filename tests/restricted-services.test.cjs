const {test}=require('node:test');
const assert=require('node:assert/strict'), fs=require('fs'),ts=require('typescript');
function load(file,modules={}){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(id=>id in modules?modules[id]:require(id),m,m.exports);return m.exports;}
const policy=load('lib/accessControl.ts');
test('Training and Group Buy remain registered but cannot be delegated for now',()=>{
 for(const key of ['training','group_buy']){
 assert(policy.ADMIN_SERVICES.some(s=>s.key===key));
 assert.equal(policy.ADMIN_SERVICE_OPTIONS.find(s=>s.key===key).superAdminOnly,true);
 for(const status of ['L2','L3',null])assert.equal(policy.hasServiceAccess(key,status,[key,'system_settings']),false);
 for(const status of ['L1','superadmin'])assert.equal(policy.hasServiceAccess(key,status,[]),true);
 }
 assert.equal(policy.getFirstAllowedDashboardRoute('L2',['training','group_buy']),null);
 assert.equal(policy.getFirstAllowedDashboardRoute('L2',['training','invoicing']),'/dashboard/invoicing');
 assert(policy.isSuperAdminOnlyPath('/dashboard/training'));
 assert(policy.isSuperAdminOnlyPath('/dashboard/group-buy/receipt/123'));
});
test('server denies stale Training and Group Buy grants before permission lookup',async()=>{
 let status='L2',permissionReads=0;
 const server=load('app/api/_lib/adminAccess.ts',{
 '@/lib/accessControl':policy,
 'next/headers':{cookies:async()=>({get:()=>({value:'synthetic-token'})})},
 '@/lib/jwt':{verifyToken:()=>({pidUser:'synthetic-admin'})},
 '@/lib/prisma':{prisma:{admin:{findUnique:async()=>({pidUser:'synthetic-admin',userStatus:status})},admin_permissions:{findFirst:async()=>{permissionReads++;return {canView:true,canEdit:true}}}}},
 });
 for(const key of ['group_buy','training'])for(const action of ['view','edit']){const result=await server.requireAdminServiceAccess(key,action);assert.equal(result.ok,false);assert.equal(result.response.status,403);}
 assert.equal(permissionReads,0);
 status='L1';for(const key of ['group_buy','training'])assert.equal((await server.requireAdminServiceAccess(key,'edit')).ok,true);
});
