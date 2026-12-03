const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const ts=require('typescript');
function load(file,deps={}){const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;new Function('require','module','exports',code)(id=>id in deps?deps[id]:require(id),m,m.exports);return m.exports;}
const api=load('lib/shippingPresentation.ts');
const countries=[{id:8,pidCountry:'CTY_fixture',countrySlug:'nigeria',countryName:'Nigeria'},{id:9,pidCountry:'CTY_us',countrySlug:'united-states',countryName:'United States'}];
const plans=[{id:19,pidShippingPlan:'SHP_fixture',shippingPlanSlug:'NORMAL_SHIPPING',shippingPlanName:'NORMAL_SHIPPING'},{id:20,pidShippingPlan:'SHP_sea',shippingPlanSlug:'SEA_SHIPPING',shippingPlanName:'SEA_SHIPPING'}];
test('Shipping estimates retain business-day/calendar-day distinctions exactly',()=>{
 for(const destination of ['Nigeria','nigeria','NG','NGA','Ghana','United Kingdom','United States','Canada','Libya']){assert.equal(api.shippingTimeline(destination,'NORMAL_SHIPPING'),'7–10 business days');assert.equal(api.shippingTimeline(destination,'SPECIAL_SHIPPING'),'10–15 business days');assert.equal(api.shippingTimeline(destination,'SEA_SHIPPING'),'60 days');assert.equal(api.shippingTimeline(destination,'EXPRESS_SHIPPING'),'2–5 days');}
});
test('all destinations inherit approved estimates; unknown methods preserve existing estimates',()=>{
 assert.equal(api.shippingTimeline('United States','EXPRESS_SHIPPING','Old estimate'),'2–5 days');assert.equal(api.shippingTimeline('','SEA_SHIPPING'),'60 days');assert.equal(api.shippingTimeline('Nigeria','AIR','Existing estimate'),'Existing estimate');
});
test('English method and country names support aliases, slugs and legacy casing',()=>{
 assert.equal(api.shippingMethodLabel('normal_shipping'),'Normal shipping');assert.equal(api.shippingMethodLabel('SPECIAL-SHIPPING'),'Special shipping');assert.equal(api.shippingMethodLabel('Express Shipping'),'Express shipping');assert.equal(api.destinationLabel('united-states'),'United States');assert.equal(api.destinationLabel('GBR'),'United Kingdom');assert.equal(api.destinationLabel('GH'),'Ghana');
});
test('catalog resolver maps IDs, numeric keys, slugs and names without modifying stored identifiers',()=>{
 const before=JSON.stringify({countries,plans});const p=api.shippingPresentationResolver(countries,plans);
 for(const value of [8,'8','CTY_fixture','cty_fixture','nigeria','Nigeria'])assert.equal(p.country(value),'Nigeria');
 for(const value of [19,'19','SHP_fixture','NORMAL_SHIPPING','normal_shipping'])assert.equal(p.method(value),'Normal shipping');
 assert.equal(p.timeline('CTY_fixture','SHP_fixture'),'7–10 business days');assert.equal(p.timeline('CTY_us','SHP_fixture'),'7–10 business days');assert.equal(JSON.stringify({countries,plans}),before);
});
test('missing catalog records never expose raw IDs as display names',()=>{
 const p=api.shippingPresentationResolver(countries,plans);for(const value of ['CTY_unknown','CTY1737532800283','99999'])assert.equal(p.country(value),'Destination unavailable');for(const value of ['SHP_unknown','SHP1GEN8RTFZ4','99999'])assert.equal(p.method(value),'Shipping method unavailable');assert.equal(p.country(null),'Not specified');assert.equal(p.method(null),'Not specified');
});
test('option text includes readable names and estimates for all destinations',()=>{
 assert.equal(api.shippingOptionLabel('EXPRESS_SHIPPING','Nigeria'),'Express shipping · 2–5 days');assert.equal(api.shippingOptionLabel('EXPRESS_SHIPPING','United States'),'Express shipping · 2–5 days');assert.equal(api.shippingOptionLabel('SEA_SHIPPING','Canada','Existing timeline'),'Sea shipping · 60 days');
});
test('server presentation loads both catalogs and resolves the same names for admin responses',async()=>{
 let calls=0;const server=load('lib/shippingPresentationServer.ts',{'@/lib/prisma':{prisma:{country:{findMany:async()=>{calls++;return countries;}},shippingplan:{findMany:async()=>{calls++;return plans;}}}},'./shippingPresentation':api});const p=await server.getShippingPresentation();assert.equal(calls,2);assert.equal(p.country('CTY_fixture'),'Nigeria');assert.equal(p.method('SHP_fixture'),'Normal shipping');
});

test('admin procurement response keeps raw keys for operations but exposes English labels and Nigeria estimate',async()=>{
 const p=api.shippingPresentationResolver(countries,plans);const row={pidOrder:'order',pidUser:'customer',destinationCountry:'CTY_fixture',shippingPlan:'SHP_fixture',pidAdmin:null,claimedAt:null};
 const route=load('app/api/get-data/order-many/route.ts',{'next/server':{NextResponse:Response},'@/lib/prisma':{prisma:{orders:{findMany:async()=>[row]}}},'@/lib/shippingPresentationServer':{getShippingPresentation:async()=>p}});
 const result=await (await route.GET({nextUrl:new URL('https://admin.example.test/api/get-data/order-many?status=pending')})).json();assert.equal(result[0].destinationCountry,'CTY_fixture');assert.equal(result[0].shippingPlan,'SHP_fixture');assert.equal(result[0].destinationCountryName,'Nigeria');assert.equal(result[0].shippingPlanDisplayName,'Normal shipping');assert.equal(result[0].shippingTimeline,'7–10 business days');
});
test('admin shipping-only response resolves legacy representations and never falls back to IDs',async()=>{
 const p=api.shippingPresentationResolver(countries,plans);const rows=[{pidShippingOnly:'one',shippingTo:'CTY_fixture',shippingPlan:'SHP_fixture'},{pidShippingOnly:'two',shippingTo:'8',shippingPlan:'19'},{pidShippingOnly:'three',shippingTo:'CTY_missing',shippingPlan:'SHP_missing'}];
 const route=load('app/api/get-data/shipping-only-many/route.ts',{'next/server':{NextResponse:Response},'@/lib/prisma':{prisma:{shipping_only:{findMany:async()=>rows},invoices:{findMany:async()=>[]}}},'@/lib/shippingPresentationServer':{getShippingPresentation:async()=>p},'@/lib/shippingOnlyStatus':{getShippingOnlyStatusVariantsForFilter:()=>[]},'@/lib/invoiceLinkedService':{encodeShippingOnlyLinkedRequestId:id=>'shipping-only:'+id}});
 const result=await (await route.GET({nextUrl:new URL('https://admin.example.test/api/get-data/shipping-only-many?status=pending')})).json();for(const row of result.slice(0,2)){assert.equal(row.shippingToName,'Nigeria');assert.equal(row.shippingPlanName,'Normal shipping');assert.equal(row.shippingTimeline,'7–10 business days');}assert.equal(result[2].shippingToName,'Destination unavailable');assert.equal(result[2].shippingPlanName,'Shipping method unavailable');assert.equal(result[2].shippingTimeline,null);
});
