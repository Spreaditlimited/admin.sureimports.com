import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryState, deliveryFilters, matchesDeliverySearch, deliveryDate, deliveryDateLabels, deliveryMoney, deliverySourceLabel} from '../lib/fez/delivery-presentation.ts';
const now=Date.parse('2026-12-22T10:00:00Z');
test('a quote is ready only before a valid expiry',()=>{
 for(const expiry of [null,'invalid','2026-12-22T10:00:00Z','2026-12-22T09:59:59Z']) assert.equal(deliveryState({status:'QUOTED',quoteExpiresAt:expiry},now).group,'attention');
 assert.equal(deliveryState({status:'QUOTED',quoteExpiresAt:'2026-12-22T10:00:01Z'},now).group,'ready');
});
test('only a confirmed booked delivery is completed, never undelivered',()=>{
 assert.equal(deliveryState({status:'BOOKED',providerStatus:' Delivered '}).group,'delivered');
 for(const status of ['undelivered','failed delivery','returned','cancelled']) assert.equal(deliveryState({status:'BOOKED',providerStatus:status}).group,'attention');
 assert.notEqual(deliveryState({status:'QUOTED',providerStatus:'Delivered'}).group,'delivered');
 assert.equal(deliveryState({status:'BOOKED',providerStatus:'Unexpected new carrier update'}).group,'active');
});
test('uncertain and unknown bookings never appear safe to book again',()=>{
 for(const status of ['UNCERTAIN','NEW_UNRECOGNISED_STATE']) {
  const state=deliveryState({status}); assert.equal(state.group,'attention'); assert.notEqual(state.group,'ready');
 }
 assert.equal(deliveryState({}).group,'draft');
 assert.equal(deliveryState({status:'CANCELLED'}).group,'draft');
});
test('every supported stage belongs to an available filter',()=>{
 for(const status of [undefined,'QUOTED','QUOTE_QUEUED','QUOTING','BOOK_QUEUED','BOOKING','BOOKED','FAILED','UNCERTAIN','CANCELLED']) assert.ok(deliveryFilters.some(f=>f.id===deliveryState({status}).group));
});
const row={orderId:'DELIVERY-ABC',relatedReference:'Invoice 123',kind:'GENERAL',createdAt:'2026-12-22',sourceId:'SOURCE-45',recipientName:'Example Customer',destination:'Ogba, Lagos',description:'Three watches',trackingId:'H74M123'};
test('search finds terms across recipient, route, parcel and references',()=>{
 for(const query of ['ogba customer','h74m123','INVOICE 123','watches','source-45','delivery-abc','  ']) assert.equal(matchesDeliverySearch(row,query),true,query);
 assert.equal(matchesDeliverySearch(row,'Ogba Abuja'),false);
});
test('display values use naira minor units and Lagos calendar dates',()=>{
 assert.equal(deliveryMoney(295116),'₦2,951.16');
 assert.equal(deliveryDate('2026-12-21T23:30:00Z'),'22 Dec 2026');
 assert.equal(deliveryDate('not a date'),'Date unavailable');
 for(const [sourceType,label] of [['STORE','Shop order'],['PROCUREMENT','Procurement'],['SHIPPING_ONLY','Shipping only'],[null,'Standalone parcel']]) assert.equal(deliverySourceLabel({kind:'GENERAL',sourceType}),label);
});

test('booking dates stay distinct from draft creation and missing history is explicit',()=>{
 const dates=deliveryDateLabels({createdAt:'2026-12-24T15:35:47Z',bookedAt:'2026-12-29T10:24:53Z',status:'BOOKED'});
 assert.deepEqual(dates,{created:'Created 24 Dec 2026',booked:'Booked 29 Dec 2026'});
 for(const bookedAt of [undefined,null,'invalid']) assert.equal(deliveryDateLabels({createdAt:row.createdAt,status:'BOOKED',bookedAt}).booked,'Booking date unavailable');
 assert.equal(deliveryDateLabels(row).booked,null);
 assert.equal(deliveryDateLabels({createdAt:row.createdAt,bookedAt:'2026-12-28T23:30:00Z',status:'BOOKED'}).booked,'Booked 29 Dec 2026');
});
