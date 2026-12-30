const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file, deps = {}) {
  const exports = {};
  new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports,id=>{
    if(id in deps)return deps[id];throw Error(`Missing test dependency: ${id}`);
  });
  return exports;
}
const policy=load('lib/procurement/feePolicy.ts');
test('new public estimates use the admin fee, with 10% as the safe default',()=>{
  for(const configured of [null,undefined,'',NaN])assert.equal(policy.purchasingFeePercent({editable:true,configured}),10);
  assert.equal(policy.purchasingFeePercent({editable:true,configured:'12'}),12);
  assert.equal(policy.purchasingFeePercent({editable:true,configured:'0'}),0);
});
test('the approved invitation reward is 7.5%, a 25% discount on the 10% fee',()=>{
  assert.equal(policy.purchasingFeePercent({editable:true,configured:'10',invitationReward:true}),7.5);
  assert.equal((10-7.5)/10*100,25);
  assert.equal(policy.purchasingFeePercent({editable:true,configured:'5',invitationReward:true}),5);
});
test('paid and approved snapshots survive rate changes, including an older redeemed reward',()=>{
  for(const snapshot of ['15','10','7.5','0','13'])assert.equal(policy.purchasingFeePercent({editable:false,configured:'10',snapshot,invitationReward:true}),Number(snapshot));
  assert.equal(policy.purchasingFeePercent({editable:false,configured:'10',snapshot:null}),15);
});
function lifecycleFixture({status='saved',fee='15',reward=false,type=null}={}){
 const order={pidOrder:'FEE_TEST',pidUser:'TEST_CUSTOMER',status,serviceCharge:fee,orderType:type,currencyType:'USD',destinationCountry:'NG',shippingPlan:'AIR',shippingPricingVersion:2,shippingRateSnapshot:'10',shippingRateCurrency:'USD',shippingMeasurementUnit:'KG',exchangeRate1:'1500',exchangeRate2:'7',exchangeRate3:'230',orderShippingCost:'25',orderTotalCost:'1186.25',vat:'7.5',orderWeight:'2',shippingCost1:'35',shippingAddress:'Local test address'};
 const prisma={orders:{findUnique:async()=>order},products:{findMany:async()=>[{productQuantity:1,productPrice:1000,productWeight:2,shippingMeasurePerUnit:2}]},country:{findUnique:async()=>({countryName:'Nigeria'})},shippingplan:{findUnique:async()=>({shippingPlanName:'NORMAL_SHIPPING',shippingPlanRate:10,shippingPlanUnit:'KG'})},exchange_rate:{findUnique:async()=>({service_charge:'10',vat:'7.5',exNairaToDollar:'1500',exYuanToDollar:'7',exNairaToYuan:'230',procurementMinimumOrderNgn:50000})},$queryRaw:async()=>[{procurementVatForeign:'0',exGbpPerUsd:'0.8'}]};
 const lifecycleModule=load('lib/procurement/orderLifecycle.ts',{
  './feePolicy':policy,
  './trainingReward':{procurementTrainingReward:async()=>({discounted:reward,blocked:false})},
  './shippingEligibility':{isShippingPlanAllowed:()=>true},
  './deviceShippingSettings':{getDeviceShippingSettings:async()=>({})},
  './deviceShipping':{orderDeviceRates:()=>({}),deviceShippingBreakdown:()=>({totalNgn:0,measurement:2,enabled:false,unclassified:0,otherLines:1})},
  '@/lib/prisma':{prisma},


  './productPricing':load('lib/procurement/productPricing.ts'),
  './destinationVat':{destinationVatPercent:()=>7.5},
  './deliveryAddress':{resolveProcurementDeliveryAddress:()=>({address:'Local test address',usesDefaultPickup:false})},
 });
 return lifecycleModule.getProcurementOrderLifecycle('FEE_TEST');
}
test('customer checkout charges 10% of products only, with VAT on the fee and separate shipping',async()=>{
 const result=await lifecycleFixture();
 assert.equal(result.serviceChargeValueUsd,100);
 assert.equal(result.vatValueUsd,7.5);
 assert.equal(result.grandTotalUsd,1132.5);
 assert.equal(result.serviceChargePercent,10);

});
test('customer checkout applies 7.5% to an eligible new reward without discounting goods or shipping',async()=>{
 const result=await lifecycleFixture({reward:true});
 assert.equal(result.serviceChargeValueUsd,75);
 assert.equal(result.productsTotalUsd,1000);
 assert.equal(result.estimatedShippingCostUsd,25);
 assert.equal(result.serviceChargePercent,7.5);
 assert.equal(result.vatValueUsd,5.625);
});
test('existing paid totals and partner price agreements are not repriced',async()=>{
 const paid=await lifecycleFixture({status:'approved'});
 assert.equal(paid.serviceChargePercent,15);
 assert.equal(paid.grandTotalUsd,1186.25);
 const partner=await lifecycleFixture({type:'PARTNER_API',fee:'13'});
 assert.equal(partner.serviceChargePercent,13);
});
