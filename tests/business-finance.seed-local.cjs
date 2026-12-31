// Isolated database integration test. Never sends email, books delivery or transfers funds.
const path = require('path'),
  fs = require('fs'),
  crypto = require('crypto'),
  assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'),
  main = path.resolve(root, '../sureimports.com');
const previousDirectory=process.cwd();process.chdir(main);
const { url } = require(main + '/scripts/group-buy/local-db.cjs');
process.chdir(previousDirectory);
const { PrismaClient } = require(root + '/node_modules/@prisma/client');
const db = new PrismaClient({ datasources: { db: { url } } });
const ts = require(root + '/node_modules/typescript'),
  cache = new Map();
function load(file) {
  const full = path.resolve(root, file);
  if (cache.has(full)) return cache.get(full).exports;
  const m = { exports: {} };
  cache.set(full, m);
  new Function(
    'require',
    'module',
    'exports',
    ts.transpileModule(fs.readFileSync(full, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
  )(
    (name) => {
      if (name === '@/lib/prisma') return { prisma: db };
      if (name === '@prisma/client')
        return require(root + '/node_modules/@prisma/client');
      if (name.startsWith('@/'))
        return load(name.slice(2) + (path.extname(name) ? '' : '.ts'));
      if (name.startsWith('.'))
        return load(
          path.resolve(path.dirname(full), name) +
            (path.extname(name) ? '' : '.ts'),
        );
      return require(name);
    },
    m,
    m.exports,
  );
  return m.exports;
}

const { mutateFinance, previewFinance } = load('lib/business-finance/store.ts');
const actor = { pidUser: 'FINANCE_REVIEW_ADMIN', userStatus: 'L1' };
const send = (action, data) =>
  mutateFinance(actor, { action, data, requestKey: crypto.randomUUID() });
const at = '2026-12-20T12:00:00Z';
async function confirm(id) {
  const preview = await previewFinance(id);
  assert.equal(preview.ready, true, preview.missing);
  return send('confirm', {
    id,
    revision: preview.revision,
    reviewHash: preview.reviewHash,
  });
}
(async () => {
  const [prior] =
    await db.$queryRaw`SELECT COUNT(*) n FROM finance_records WHERE recordedBy=${actor.pidUser}`;
  if (Number(prior.n)) {
    console.log('Finance review examples already exist; not overwriting.');
    return;
  }
  const evidence =
    'Synthetic local review example. This is not a real customer payment or supplier expense.';
  const fixed = {
    sourceType: 'INVOICE',
    effectiveAt: at,
    sellRate: '230',
    productMode: 'RMB',
    buyerMode: 'NONE',
    freightMode: 'NONE',
    tax: '0',
    productSales: '0',
    serviceFee: '0',
    domesticSales: '0',
    freightSales: '0',
    otherSales: '0',
    localProductCost: '0',
    deliveryCost: '0',
    affiliateCost: '0',
    paymentCost: '0',
    otherCost: '0',
    evidence,
    note: 'All amounts are illustrative local review figures; no customer funds moved.',
    costReview: true,
  };
  for (const [type, rate, currency] of [
    ['RMB', '227', 'NGN'],
    ['AIR', '7.50', 'USD'],
    ['SEA', '450000', 'NGN'],
  ])
    await send('rate', {
      type,
      rate,
      currency,
      provider: 'Review example provider',
      route: 'China → Lagos',
      minimum: '0',
      surcharge: '0',
      clearing: true,
      effectiveAt: at,
      notes: evidence,
    });
  const rmb = await send('batch', {
    type: 'RMB',
    provider: 'Review RMB purchase',
    reference: 'REVIEW-RMB-01',
    quantity: '10000',
    amountNgn: '2270000',
    currency: 'NGN',
    originalAmount: '2270000',
    effectiveAt: at,
    notes: evidence,
  });
  const freight = await send('batch', {
    type: 'AIR',
    provider: 'Review freight bill',
    reference: 'REVIEW-FREIGHT-01',
    quantity: '30',
    amountNgn: '300000',
    currency: 'NGN',
    originalAmount: '300000',
    effectiveAt: at,
    route: 'China → Lagos',
    clearing: true,
    notes: evidence,
  });
  const examples = [
    [
      'CORPORATE',
      'Corporate supply',
      '1200000',
      {
        productMode: 'NGN',
        localProductCost: '900000',
        productSales: '1200000',
        freightMode: 'ALLOCATED',
        otherCost: '8000',
      },
      [['FREIGHT', '6', freight.id]],
    ],
    [
      'RETAIL',
      'Phone sale',
      '345000',
      { productSales: '345000', deliveryCost: '34050' },
      [['PRODUCT', '1000', rmb.id]],
    ],
    [
      'RETAIL',
      'Laptop sale',
      '678500',
      { productSales: '678500', deliveryCost: '45400' },
      [['PRODUCT', '2200', rmb.id]],
    ],
    [
      'GROUP_BUY',
      'Group Buy purchase',
      '303000',
      {
        productSales: '230000',
        serviceFee: '23000',
        freightSales: '50000',
        freightMode: 'ALLOCATED',
      },
      [
        ['PRODUCT', '1000', rmb.id],
        ['FREIGHT', '5', freight.id],
      ],
    ],
    [
      'PROCUREMENT',
      'Procurement order',
      '300000',
      {
        productSales: '230000',
        serviceFee: '23000',
        domesticSales: '10000',
        freightSales: '37000',
        buyerMode: 'RMB',
        freightMode: 'ALLOCATED',
      },
      [
        ['PRODUCT', '1000', rmb.id],
        ['BUYER', '50', rmb.id],
        ['DOMESTIC', '40', rmb.id],
        ['FREIGHT', '3', freight.id],
      ],
    ],
  ];
  let n = 0;
  for (const [category, label, amount, parts, allocations] of examples) {
    n++;
    const sourceId = 'FINANCE_REVIEW_INVOICE_' + n;
    await db.invoices.upsert({
      where: { pidInvoice: sourceId },
      create: {
        pidInvoice: sourceId,
        invoiceNumber: 'Review · ' + label,
        pidUser: 'GROUP_BUY_PREVIEW_USER',
        currency: 'NGN',
        subtotal: amount,
        grandTotal: amount,
        amountPaid: amount,
        balanceDue: '0',
        status: 'PAID',
        paidAt: new Date(at),
        notes: evidence,
      },
      update: {},
    });
    const c = await send('case', {
      ...fixed,
      ...parts,
      category,
      sourceId,
      netCollected: amount,
    });
    for (const [role, quantity, batchId] of allocations)
      await send('allocate', {
        caseId: c.id,
        role,
        quantity,
        batchId,
        note: evidence,
      });
    await confirm(c.id);
  }
  await send('expense', {
    title: 'Review · Operating expense',
    reference: 'REVIEW-EXPENSE-01',
    amountNgn: '60000',
    effectiveAt: at,
    evidence,
  });
  // A genuinely incomplete draft demonstrates that unknown direct costs do not become zero-profit facts.
  const sourceId = 'FINANCE_REVIEW_INVOICE_DRAFT';
  await db.invoices.upsert({
    where: { pidInvoice: sourceId },
    create: {
      pidInvoice: sourceId,
      invoiceNumber: 'Review · Awaiting supplier costs',
      pidUser: 'GROUP_BUY_PREVIEW_USER',
      currency: 'NGN',
      subtotal: '200000',
      grandTotal: '200000',
      amountPaid: '200000',
      balanceDue: '0',
      status: 'PAID',
      paidAt: new Date(at),
      notes: evidence,
    },
    update: {},
  });
  await send('case', {
    ...fixed,
    sourceId,
    category: 'CORPORATE',
    netCollected: '200000',
    productSales: '200000',
    deliveryCost: '',
    affiliateCost: '',
    paymentCost: '',
    otherCost: '',
    costReview: false,
  });
  console.log(
    'Seeded five reconciled examples, one incomplete draft, supplier-rate history, shared actual-cost batches and an operating expense in the isolated preview only. No real payments or emails.',
  );
})()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
