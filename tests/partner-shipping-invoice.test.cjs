const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  ts = require('typescript');
const cache = new Map();
class InvoiceShopError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file).exports;
  const m = { exports: {} };
  cache.set(file, m);
  new Function(
    'require',
    'module',
    'exports',
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(
    (id) =>
      id === '@/lib/invoicing/shop-products'
        ? { InvoiceShopError }
        : id.startsWith('.')
          ? load(path.resolve(path.dirname(file), id + '.ts'))
          : require(id),
    m,
    m.exports,
  );
  return m.exports;
}
const policy = load('lib/partner-core/shipping-invoice-policy.ts'),
  api = load('lib/partner-core/shipping-invoice.ts');
const quote = {
  currency: 'NGN',
  snapshot: {
    unit: 'CBM',
    quantity: '0.1234',
    shippingRate: 450000,
    shippingRateCurrency: 'NGN',
  },
};
test('four-decimal CBM measurements retain exact rate and round only the final money amount', () => {
  const basis = policy.shippingBasis(quote),
    line = policy.shippingLine(basis, '0.1234');
  assert.equal(line.quantity, 1);
  assert.equal(line.unitPrice, 55530);
  assert.match(line.description, /0.1234 CBM/);
  assert.equal(
    policy.shippingLine({ ...basis, rateMinor: 1 }, '0.5').unitPrice,
    0.01,
  );
});
test('invalid or missing quantities and incompatible pricing snapshots fail closed', () => {
  for (const q of ['', undefined, '0', '-1', '1e3', '0.12345'])
    assert.throws(() => policy.shippingLine(policy.shippingBasis(quote), q));
  assert.throws(() => policy.shippingBasis({ ...quote, currency: 'USD' }));
  assert.throws(() =>
    policy.shippingBasis({
      ...quote,
      snapshot: { ...quote.snapshot, shippingRate: 0 },
    }),
  );
});
function fixture(partner = true) {
  let queries = 0;
  return {
    shipping_only: {
      findUnique: async () => ({
        pidUser: 'OWNER',
        ext2: partner ? 'PARTNER_API' : null,
      }),
    },
    $queryRaw: async () => {
      queries++;
      return [{ quote, payload: { invoiceMeasurements: { INV: '0.2345' } } }];
    },
    queries: () => queries,
  };
}
test('ordinary shipping invoices add no partner lookup and preserve their existing pricing', async () => {
  const db = fixture(false);
  assert.equal(await api.partnerShippingBasis(db, 'SHIP', 'OWNER'), null);
  assert.equal(db.queries(), 0);
});
test('invoice basis uses stored final measurement and rejects cross-customer ownership', async () => {
  const db = fixture();
  assert.equal(
    (await api.partnerShippingBasis(db, 'SHIP', 'OWNER', 'INV')).quantity,
    '0.2345',
  );
  await assert.rejects(
    () => api.partnerShippingBasis(db, 'SHIP', 'OTHER'),
    /customer do not match/,
  );
});
test('invoice validation preserves the frozen net rate through create, edit and issue', async () => {
  const db = fixture(),
    basis = policy.shippingBasis(quote, '0.2345'),
    line = policy.shippingLine(basis, '0.2345');
  const input = {
    id: 'SHIP',
    pidUser: 'OWNER',
    pidInvoice: 'INV',
    currency: 'NGN',
    items: [{ lineNo: 1, ...line }],
  };
  assert.equal(
    (await api.validatePartnerShippingInvoice(db, input)).quantity,
    '0.2345',
  );
  await assert.rejects(() =>
    api.validatePartnerShippingInvoice(db, { ...input, currency: 'USD' }),
  );
  await assert.rejects(() =>
    api.validatePartnerShippingInvoice(db, {
      ...input,
      items: [{ ...line, unitPrice: 1 }],
    }),
  );
  await assert.rejects(() =>
    api.validatePartnerShippingInvoice(db, {
      ...input,
      items: [{ ...line, quantity: 2 }],
    }),
  );
});
