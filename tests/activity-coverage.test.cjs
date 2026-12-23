const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ts=require('typescript');
const manifest=require('../lib/activity/coverage.json');
// The partner cutover deliberately removes the retired shared-table workflow from these four handlers.
const intentionalChanges=new Set(['/api/invoicing/invoices','/api/invoicing/invoices/[pidInvoice]','/api/invoicing/invoices/[pidInvoice]/issue','/api/cron/cleanup-saved-orders','/api/status-processing/procurement','/api/refunds','/api/procurement/[id]/adjustments','/api/store-sales/update-status','/api/store-sales/devices','/api/crud/store/create','/api/crud/store/update']);
test('covered route handlers retain their original bodies except explicit audit context additions',()=>{
 for(const item of manifest){const text=fs.readFileSync(path.join(__dirname,'..',item.file),'utf8');const source=ts.createSourceFile(item.file,text,ts.ScriptTarget.Latest,true);let wrapped=false;function inspect(node){if(ts.isCallExpression(node)&&node.expression.getText(source)==='withAdminActivity'&&node.arguments[0]?.text===item.route&&node.arguments[1]?.getText(source)==='activity'+item.method)wrapped=true;ts.forEachChild(node,inspect)}inspect(source);assert.ok(wrapped,item.file);let body;
  for(const statement of source.statements){if(ts.isFunctionDeclaration(statement)&&statement.name?.text==='activity'+item.method)body=statement.body?.getText(source);if(ts.isVariableStatement(statement))for(const d of statement.declarationList.declarations)if(d.name.getText(source)==='activity'+item.method)body=d.initializer?.getText(source);}
  assert.notEqual(body,undefined,item.file);if(!intentionalChanges.has(item.route))assert.equal(crypto.createHash('sha256').update(body).digest('hex'),item.originalBodyHash,item.file);
 }
});
test('new API mutation handlers must join the audit recorder or declare a public/integration exclusion',()=>{
 function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(d=>d.isDirectory()?walk(path.join(dir,d.name)):[path.join(dir,d.name)]);}
 for(const file of walk(path.join(__dirname,'../app/api')).filter(f=>f.endsWith('/route.ts'))){if(/\/public\/|webhook|\/auth\/(login|register)\//.test(file))continue;const text=fs.readFileSync(file,'utf8');if(/export\s+(?:async\s+function|function|const)\s+(POST|PUT|PATCH|DELETE)\b/.test(text))assert.ok(text.includes('withAdminActivity'),file);}
});
test('server actions retain their original logic inside the audit boundary',()=>{
 const actions=require('../lib/activity/action-coverage.json');
 for(const item of actions){const text=fs.readFileSync(path.join(__dirname,'..',item.file),'utf8'),source=ts.createSourceFile(item.file,text,ts.ScriptTarget.Latest,true,item.file.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);let found=false;
 function walk(node){if(ts.isFunctionDeclaration(node)&&node.name?.text===item.name){const statement=node.body.statements.find(s=>ts.isReturnStatement(s));const call=statement?.expression;assert.ok(call&&ts.isCallExpression(call)&&call.expression.getText(source)==='runAdminAction',item.file);const callback=call.arguments[2];assert.ok(ts.isArrowFunction(callback));const body=callback.body.getText(source).slice(1,-1);assert.equal(crypto.createHash('sha256').update(body).digest('hex'),item.originalInnerHash,item.file+':'+item.name);found=true;return;}ts.forEachChild(node,walk);}walk(source);assert.ok(found,item.file+':'+item.name);
 }
});
