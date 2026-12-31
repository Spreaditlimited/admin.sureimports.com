const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('fs'),
  vm = require('vm'),
  ts = require('typescript');
const exportsPolicy = {};
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync('lib/business-finance/policy.ts', 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
  { exports: exportsPolicy, Date, BigInt },
);
const p = exportsPolicy;
const data = (patch = {}) =>
  p.caseInput({
    sourceType: 'ORDER',
    sourceId: 'QA_ORDER',
    sellRate: '230',
    productMode: 'RMB',
    buyerMode: 'RMB',
    freightMode: 'ALLOCATED',
    netCollected: '300000',
    tax: '0',
    productSales: '230000',
    serviceFee: '23000',
    domesticSales: '10000',
    freightSales: '37000',
    otherSales: '0',
    localProductCost: '0',
    deliveryCost: '0',
    affiliateCost: '0',
    paymentCost: '0',
    otherCost: '0',
    evidence: 'Verified payment and fulfilment reference',
    note: 'Reviewed supplier costs and all direct costs',
    costReview: true,
    ...patch,
  });
const allocated = [
  { role: 'PRODUCT', quantity: '1000', amountNgn: '227000' },
  { role: 'BUYER', quantity: '50', amountNgn: '11350' },
  { role: 'DOMESTIC', quantity: '40', amountNgn: '9080' },
  { role: 'FREIGHT', quantity: '10', amountNgn: '30000' },
];
test('exact arithmetic rejects blanks, exponents, negative money and excess precision', () => {
  for (const value of ['', null, '-1', '1e3', 'NaN', '1.123', '9'.repeat(13)])
    assert.throws(() => p.units(value));
  assert.equal(p.decimal(p.units('123.45')), '123.45');
});
test('shared batch allocation preserves every kobo across small quantities', () => {
  let usedQty = '0',
    usedNgn = '0';
  for (let i = 0; i < 1000; i++) {
    const part = p.allocate('1000', '1.01', usedQty, usedNgn, '1');
    usedQty = String(i + 1);
    usedNgn = p.decimal(p.units(usedNgn) + p.units(part));
  }
  assert.equal(usedNgn, '1.01');
  assert.throws(() => p.allocate('100', '20000', '90', '18000', '11'));
});
test('Nigeria month boundaries handle short months, leap years and December', () => {
  for (const [month, end] of [
    ['2027-01', '2027-01-31T23:00:00.000Z'],
    ['2027-02', '2027-02-28T23:00:00.000Z'],
    ['2028-02', '2028-02-29T23:00:00.000Z'],
    ['2027-12', '2027-12-31T23:00:00.000Z'],
  ])
    assert.equal(p.monthRange(month).to.toISOString(), end);
  assert.throws(() => p.date('2027-02-30T12:00:00Z'));
});
test('procurement contribution separates fee, exchange and freight without duplication', () => {
  const r = p.contribution(data(), allocated, 'PROCUREMENT');
  assert.equal(r.productNgn, '0.00');
  assert.equal(r.exchangeNgn, '3000.00');
  assert.equal(r.feeNgn, '11650.00');
  assert.equal(r.domesticNgn, '920.00');
  assert.equal(r.shippingNgn, '7000.00');
  assert.equal(r.contributionNgn, '22570.00');
});
test('Group Buy keeps its purchasing fee without inventing a buyer deduction', () => {
  const d = data({ buyerMode: 'NONE' });
  const a = allocated.filter((x) => x.role !== 'BUYER');
  const r = p.contribution(d, a, 'GROUP_BUY');
  assert.equal(r.feeNgn, '23000.00');
  assert.throws(() => p.contribution(d, allocated, 'GROUP_BUY'));
});
test('corporate invoice earnings come from actual costs rather than an assumed twenty percent', () => {
  const d = data({
    sourceType: 'INVOICE',
    productMode: 'NGN',
    buyerMode: 'NONE',
    freightMode: 'NONE',
    productSales: '100000',
    serviceFee: '0',
    domesticSales: '0',
    freightSales: '0',
    netCollected: '100000',
    localProductCost: '83000',
  });
  assert.equal(p.contribution(d, [], 'CORPORATE').contributionNgn, '17000.00');
});
test('phone markup and actual delivery costs do not receive an extra exchange gain twice', () => {
  const d = data({
    buyerMode: 'NONE',
    freightMode: 'NONE',
    productSales: '345000',
    serviceFee: '0',
    domesticSales: '0',
    freightSales: '0',
    netCollected: '345000',
    deliveryCost: '34050',
  });
  const r = p.contribution(d, [allocated[0]], 'RETAIL');
  assert.equal(r.productNgn, '115000.00');
  assert.equal(r.exchangeNgn, '3000.00');
  assert.equal(r.contributionNgn, '83950.00');
  assert.equal(p.gadgetExpected('500', '150'), '350.00');
  assert.equal(p.gadgetExpected('750', '200'), '550.00');
});
test('missing allocations, undisclosed local product cost and unbalanced collections block confirmation', () => {
  assert.throws(() => p.contribution(data(), [], 'PROCUREMENT'));
  assert.throws(() =>
    p.contribution(data({ localProductCost: '1' }), allocated, 'PROCUREMENT'),
  );
  assert.throws(() =>
    p.contribution(data({ netCollected: '299999' }), allocated, 'PROCUREMENT'),
  );
  assert.throws(() => data({ costReview: false }));
});
test('fully refunded sale can retain actual costs as a negative contribution', () => {
  const d = data({
    netCollected: '0',
    productSales: '0',
    serviceFee: '0',
    domesticSales: '0',
    freightSales: '0',
  });
  assert.equal(
    p.contribution(d, allocated, 'PROCUREMENT').contributionNgn,
    '-277430.00',
  );
});

test('drafts preserve unknown costs and cannot convert them to confirmed zeros', () => {
  const input = {
    ...data(),
    deliveryCost: '',
    affiliateCost: '',
    costReview: false,
  };
  const draft = p.caseInput(input, false);
  assert.equal(draft.deliveryCost, '');
  assert.equal(draft.affiliateCost, '');
  assert.throws(() => p.caseInput(draft), /missing direct costs/);
});
