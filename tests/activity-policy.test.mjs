import assert from 'node:assert/strict';
import {test} from 'node:test';
import {safeActivityDetails,requestActivityDetails,outcomeFor,activityModule} from '../lib/activity/policy.ts';
test('request metadata records identifiers without credentials or personal free text',()=>{
 const details=requestActivityDetails({orderId:'INV-123',newStatus:'DELIVERED',password:'unsafe',apiToken:'unsafe',customerEmail:'private@example.test',notes:'private text'});
 assert.equal(details.orderId,'INV-123');assert.equal(details.newStatus,'DELIVERED');assert.ok(!JSON.stringify(details).includes('unsafe'));assert.ok(!JSON.stringify(details).includes('private@example.test'));assert.ok(!JSON.stringify(details).includes('private text'));
});
test('nested legacy details redact secrets and limit payload growth',()=>{
 const clean=safeActivityDetails({before:{password:'unsafe',publicId:'asset'},after:{api_key:'unsafe',token:'unsafe'},long:'x'.repeat(9000)});
 assert.ok(!JSON.stringify(clean).includes('unsafe'));assert.equal(clean.before.publicId,'asset');assert.equal(clean.long.length,1200);
});
test('outcomes describe permission and business failures even with HTTP 200',()=>{
 assert.equal(outcomeFor(200,{statusx:'ERROR'}),'FAILED');assert.equal(outcomeFor(200,{statusx:'SUCCESS'}),'SUCCEEDED');assert.equal(outcomeFor(403,{}),'DENIED');assert.equal(outcomeFor(503,{}),'FAILED');assert.equal(outcomeFor(307,{}),'REDIRECTED');
});
test('business areas are classified consistently',()=>{assert.equal(activityModule('/api/store-sales/devices'),'shop');assert.equal(activityModule('/api/warranty/claims'),'warranty');assert.equal(activityModule('/api/vehicles/catalogue'),'vehicles');});
