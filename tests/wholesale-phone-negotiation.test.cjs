const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const research = require('../lib/wholesale-phone-retail-research.json');
const offers = require('../lib/wholesale-phone-offers.json');

const code = ts.transpileModule(fs.readFileSync('lib/wholesale-phone-negotiation.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const loaded = { exports: {} };
new Function('require', 'module', 'exports', code)(
  name => name === './wholesale-phone-retail-research.json' ? research : require(name), loaded, loaded.exports,
);
const { reviewWholesaleRetailPrice } = loaded.exports;
const now = new Date('2026-12-16T12:00:00Z');

function review(offerId, wholesaleNgn, extra = {}) {
  const offer = offers.find(item => item.offerId === offerId);
  return reviewWholesaleRetailPrice({ offerId, wholesaleNgn, ramStorage: offer.ramStorage,
    variantConfirmationRequired: offer.variantConfirmationRequired, now, ...extra });
}

test('an exact retail listing below wholesale flags supplier negotiation with evidence caveat', () => {
  const result = review('LT-10', 651000);
  assert.equal(result.flag, 'negotiate');
  assert.equal(result.evidence, 'single_listing');
  assert.equal(result.lowestRetailNgn, 640000);
  assert.equal(result.gapNgn, -11000);
});

test('category references alone request verification; matched listings with room are competitive', () => {
  assert.equal(review('LT-05', 222000).flag, 'verify');
  assert.equal(review('LT-05', 222000).evidence, 'category_only');
  assert.equal(review('LT-58', 1020000).flag, 'competitive');
  assert.equal(review('LT-58', 1020000).evidence, 'matched');
});

test('pending variants and stale observations cannot become definitive price comparisons', () => {
  assert.equal(review('LT-43', 190500).flag, 'variant');
  assert.equal(review('LT-58', 1020000, { now: new Date('2027-01-20T12:00:00Z') }).flag, 'no_match');
});

test('a newer admin benchmark is used only for the matching memory variant', () => {
  const benchmark = { amountNgn: '390000', retailer: 'SLOT',
    sourceUrl: 'https://slot.ng/products/redmi-note-17-6gb-128gb',
    checkedAt: '2026-12-16T12:00:00.000Z', ramStorage: '6+128GB' };
  assert.equal(review('LT-25', 324000, { savedBenchmark: benchmark }).sources.find(source => source.retailer === 'SLOT').amountNgn, 390000);
  assert.equal(review('LT-25', 324000, { savedBenchmark: { ...benchmark, ramStorage: '8+256GB' } }).sources.find(source => source.retailer === 'SLOT').amountNgn, 379200);
});
