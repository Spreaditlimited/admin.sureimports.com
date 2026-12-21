const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.resolve(__dirname,'..');const ts=require(root+'/node_modules/typescript');
require.extensions['.ts']=(m,p)=>m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,p);
const resolve=Module._resolveFilename;Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/')?root+'/'+name.slice(2):name,...args);};
const {reviewRows,nccWorkbook,storageFromModel,nairaUnitPrice,conditionLabel}=require(root+'/lib/shop/ncc-export.ts');const {validImei}=require(root+'/lib/shop/device-policy.ts');
const {unzipSync,strFromU8}=require('fflate');
const imei=(prefix)=>{for(let i=0;i<10;i++){const v=prefix+i;if(validImei(v))return v;}throw Error('invalid fixture');};
const device={id:'DEV_TEST',saleId:'SALE_TEST',orderId:'ORDER_TEST',unitIndex:1,revision:1,imeiCount:2,imei1:imei('01234567890123'),imei2:imei('35693803564380'),model:'QA Phone 256GB',storage:'256',cost:'455400.00',condition:'Pre-owned',unitPrice:'455400',productCondition:'PRE_OWNED'};
const row={id:device.id,revision:1,model:'Phone <Test> & Model',storage:'256',cost:'1200.50',condition:'Used'};
test('NCC workbook preserves supplied archive, headers and one row per phone with text IMEIs',()=>{
 const result=nccWorkbook(reviewRows([row]),[device]),original=unzipSync(Buffer.from(require(root+'/config/ncc-device-template.json').base64,'base64')),out=unzipSync(result.bytes);
 assert.deepEqual(Object.keys(out).sort(),Object.keys(original).sort());for(const name of Object.keys(original))if(name!=='xl/worksheets/sheet1.xml')assert.deepEqual(out[name],original[name],name);
 const sheet=strFromU8(out['xl/worksheets/sheet1.xml']);assert.match(sheet,/<dimension ref="A1:G2"/);assert.match(sheet,new RegExp('<c r="A2" t="inlineStr"><is><t xml:space="preserve">'+device.imei1));assert.match(sheet,/<c r="C2" t="inlineStr"><is><t xml:space="preserve"><\/t>/);assert.match(sheet,/<v>1200.50<\/v>/);assert.ok(sheet.includes('Phone &lt;Test&gt; &amp; Model'));assert.equal((sheet.match(/<row /g)||[]).length,2);assert.equal(result.imeis,2);assert.equal(result.phones,1);
});
test('rejects malformed reviews, duplicates, changed devices and incomplete IMEI slots',()=>{
 for(const patch of [{storage:'256GB'},{storage:'0'},{cost:'0'},{cost:'1e5'},{cost:'10,000'},{condition:''},{revision:0},{model:'bad\x00'}])assert.throws(()=>reviewRows([{...row,...patch}]));
 assert.throws(()=>reviewRows([row,row]));assert.throws(()=>reviewRows(Array(501).fill(row)));assert.throws(()=>nccWorkbook([row],[]));assert.throws(()=>nccWorkbook([row],[{...device,revision:2}]));assert.throws(()=>nccWorkbook([row],[{...device,imei2:null}]));assert.throws(()=>nccWorkbook([row],[{...device,imei2:device.imei1}]));
 assert.equal(nccWorkbook([row],[{...device,imeiCount:1,imei2:null}]).imeis,1);
 const malicious={...row,model:'=HYPERLINK("https://example.com")'};assert.ok(strFromU8(unzipSync(nccWorkbook([malicious],[device]).bytes)['xl/worksheets/sheet1.xml']).includes('t="inlineStr"'));assert.ok(!strFromU8(unzipSync(nccWorkbook([malicious],[device]).bytes)['xl/worksheets/sheet1.xml']).includes('<f>'));
});
test('capacity hints only use one unambiguous storage token',()=>{assert.equal(storageFromModel('iPhone 14 256G Dual SIM'),'256');assert.equal(storageFromModel('iPhone 1TB'),'1024');assert.equal(storageFromModel('Phone 128GB / 256GB'),'');assert.equal(storageFromModel('Phone 5G'),'');assert.equal(storageFromModel('Phone 256GB 5G'),'256');});
let allowed=true,originSql,described,queries=0;const actualLoad=Module._load;
Module._load=function(name,...args){
 if(name==='@/app/api/_lib/adminAccess')return {requireAdminServiceAccess:async()=>allowed?{ok:true,admin:{pidUser:'TEST_ADMIN'}}:{ok:false,response:Response.json({message:'Forbidden'},{status:403})}};
 if(name==='@/lib/activity/route')return {withAdminActivity:(route,fn)=>fn,describeActivity:x=>{described=x;}};
 if(name==='@/lib/prisma')return {prisma:{$queryRaw:async(sql)=>{queries++;originSql=sql;return [device];},$executeRaw:()=>{throw Error('No database writes allowed');}}};
 return actualLoad.call(this,name,...args);
};
const api=require(root+'/app/api/store-sales/ncc-export/route.ts');
function request(body,origin='http://localhost:3024'){return new Request('http://localhost:3024/api/store-sales/ncc-export',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});}
test('export API requires permissions, same origin, reviewed details and records metadata without changing financial data',async()=>{
 allowed=false;assert.equal((await api.GET(new Request('http://localhost:3024/api/store-sales/ncc-export'))).status,403);assert.equal((await api.POST(request({}))).status,403);allowed=true;
 const body={rows:[row],costCurrency:'NGN',confirmed:true};assert.equal((await api.POST(request(body,'https://evil.example'))).status,403);assert.equal((await api.POST(request({...body,confirmed:false}))).status,400);
 const response=await api.POST(request(body));assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');assert.match(response.headers.get('cache-control'),/no-store/);assert.equal(described.phones,1);assert.equal(described.imeiCount,2);assert.ok(!JSON.stringify(described).includes(device.imei1));assert.equal(queries,1);assert.ok(originSql.strings.join('').includes('JOIN store_sales'));assert.equal((await response.arrayBuffer()).byteLength>1000,true);
 const view=await api.GET(new Request('http://localhost:3024/api/store-sales/ncc-export?q=phone'));assert.equal(view.status,200);assert.equal(queries,2);
});

test('price and condition defaults follow order naira unit prices and existing product facts',()=>{assert.equal(nairaUnitPrice('455400'),'455400.00');assert.equal(nairaUnitPrice(''), '');assert.equal(nairaUnitPrice('invalid'),'');assert.equal(nairaUnitPrice('0'),'');assert.equal(conditionLabel('REFURBISHED'),'Pre-owned');assert.equal(conditionLabel('BRAND_NEW'),'Brand new');assert.equal(conditionLabel(null),'');});

test('multiple orders produce one row per physical phone, keeping each device’s IMEIs together',()=>{
 const second={...device,id:'DEV_SECOND',saleId:'SALE_SECOND',orderId:'ORDER_SECOND',imeiCount:1,imei1:imei('35349006879010'),imei2:null};
 const r2={...row,id:second.id,cost:'350000.00'};const out=nccWorkbook(reviewRows([r2,row]),[device,second]);const xml=strFromU8(unzipSync(out.bytes)['xl/worksheets/sheet1.xml']);
 assert.equal(out.phones,2);assert.equal(out.imeis,3);assert.equal((xml.match(/<row /g)||[]).length,3);assert.match(xml,new RegExp('<c r="A2" t="inlineStr"><is><t xml:space="preserve">'+second.imei1));assert.match(xml,new RegExp('<c r="A3" t="inlineStr"><is><t xml:space="preserve">'+device.imei1));
 assert.throws(()=>nccWorkbook([row,r2],[device,{...second,imei1:device.imei1}]));
});
