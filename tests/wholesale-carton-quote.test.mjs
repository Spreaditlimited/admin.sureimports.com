import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCartonQuote } from '../lib/wholesaleCartonQuote.ts';

const input = {
  lines: [
    { offerId: 'A', model: 'Phone A', ramStorage: '4/64', color: 'Black', quantity: 12 },
    { offerId: 'B', model: 'Phone B', ramStorage: '8/256', color: 'Blue', quantity: 8 },
  ],
  supplierUsd: ['100', '150'], rateNgnPerUsd: 1500,
  allowanceNgn: 20000, markupNgn: 25000, deliveryNgn: 15000,
};

test('mixed 20-phone carton uses supplier cost, allowance, markup and delivery', () => {
  const quote = calculateCartonQuote(input);
  assert.equal(quote.lines[0].unitNgn, 195000);
  assert.equal(quote.lines[1].unitNgn, 270000);
  assert.equal(quote.phoneTotalNgn, 4500000);
  assert.equal(quote.grandTotalNgn, 4515000);
});

test('supplier revision changes customer price while preserving the mix', () => {
  const revised = calculateCartonQuote({ ...input, supplierUsd: ['90', '150'] });
  assert.equal(revised.lines[0].quantity, 12);
  assert.equal(revised.grandTotalNgn, 4335000);
});

test('fractional supplier costs and exchange rates use exact kobo rounding', () => {
  const quote = calculateCartonQuote({ ...input, supplierUsd: ['100.25', '150'], rateNgnPerUsd: 1500.25 });
  assert.equal(quote.lines[0].unitNgn, 195400.06);
  assert.equal(quote.lines[0].totalNgn, 2344800.72);
});

test('a carton with fewer than 20 phones or invalid costs cannot be quoted', () => {
  assert.throws(() => calculateCartonQuote({ ...input, lines: [{ ...input.lines[0], quantity: 11 }, input.lines[1]] }), /Invalid carton/);
  assert.throws(() => calculateCartonQuote({ ...input, supplierUsd: ['-1', '150'] }), /Invalid supplier/);
});
