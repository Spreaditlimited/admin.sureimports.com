// Integration checks use an isolated preview database; mail/provider calls are stubbed.
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto'),
  { parseEnv } = require('node:util');
const root = path.resolve(__dirname, '..'),
  main = path.resolve(root, '../sureimports.com');
const env = parseEnv(fs.readFileSync(root + '/.env.development.local', 'utf8')),
  url = new URL(env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.port, '13317');
assert.equal(url.pathname, '/sureimports_cms_preview');
const { PrismaClient, Prisma } = require(root + '/node_modules/@prisma/client'),
  db = new PrismaClient({ datasources: { db: { url: url.href } } }),
  ts = require(root + '/node_modules/typescript'),
  { NextRequest, NextResponse } = require(root + '/node_modules/next/server');
const prefix = 'QA_INV_SHOP_' + randomUUID().slice(0, 8),
  customer = prefix + '_USER',
  phone = prefix + '_PHONE',
  laptop = prefix + '_LAPTOP',
  hidden = prefix + '_HIDDEN';
let allowed = true,
  mailCount = 0,
  checks = 0;
const pass = (label) => {
  checks++;
  console.log('PASS', label);
};
const utils = {
  requireAdmin: async () => ({ pidUser: 'QA_ADMIN', userStatus: 'superadmin' }),
  unauthorized: () =>
    NextResponse.json({ message: 'Unauthorized' }, { status: 401 }),
  generatePid: (p) => prefix + '_' + p + '_' + randomUUID().slice(0, 8),
  createUniqueInvoiceNumber: async () =>
    prefix + '_' + randomUUID().slice(0, 8),
  createUniqueReceiptNumber: async () =>
    prefix + '_RCT_' + randomUUID().slice(0, 8),
  toMoneyInput: (n) => Number(n).toFixed(2),
  derivePaymentStatus: (paid, total) =>
    paid >= total ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'ISSUED',
  INVOICE_STATUSES: [
    'DRAFT',
    'ISSUED',
    'PAID',
    'CANCELLED',
    'PARTIALLY_PAID',
    'OVERDUE',
  ],
  canAdminAccessInvoiceCreatedBy: async () => true,
  canTransitionStatus: () => true,
  createOrGetInvoiceAccessToken: async () => ({ accessToken: 'LOCAL_ONLY' }),
  writeAuditLog: async () => {},
  getSuperAdminPidUsers: async () => [],
  isSuperAdmin: () => true,
};
let slowNextTransaction = false;
const paymentDb = new Proxy(db, {
  get(target, key) {
    if (key !== '$transaction') return Reflect.get(target, key);
    return (callback, options) =>
      target.$transaction(async (tx) => {
        const result = await callback(tx);
        if (slowNextTransaction) {
          slowNextTransaction = false;
          await new Promise((resolve) => setTimeout(resolve, 5100));
        }
        return result;
      }, options);
  },
});
const modules = {
  '@/lib/partner-core/shipping-invoice': { validatePartnerShippingInvoice: async () => { throw Error('Unexpected partner shipping fixture'); }, savePartnerShippingQuantity: async () => { throw Error('Unexpected partner shipping fixture'); }, partnerShippingBasis: async () => null },
  'node:crypto': require('node:crypto'),
  'next/server': { NextRequest, NextResponse },
  '@prisma/client': { Prisma },
  '@/lib/prisma': { prisma: paymentDb },
  '@/app/api/_lib/adminAccess': {
    requireAdminServiceAccess: async () =>
      allowed
        ? { ok: true }
        : {
            ok: false,
            response: NextResponse.json(
              { message: 'Forbidden' },
              { status: 403 },
            ),
          },
  },
  '@/lib/activity/route': {
    withAdminActivity: (_p, fn) => fn,
    describeActivity: () => {},
  },
  '@/lib/userBusinessName': {
    getUserBusinessName: async () => null,
    getUserBusinessNameMap: async () => new Map(),
    appendBusinessName: (n) => n,
  },
  '@/lib/affiliate/shippingCommissions': {
    createShippingCommissionSnapshot: async () => {},
    recordPaidShippingCommission: async () => null,
  },
  '@/lib/affiliate/emailNotifications': {
    sendAffiliateAccountNotification: async () => {},
  },
  '@/lib/notifications/invoicing': {
    sendReceiptNotification: async () => {
      mailCount++;
    },
  },
  '@/lib/wholesaleCartonLifecycle': { markWholesaleCartonPaid: async () => {} },
  '@/lib/invoicing/documentSearch': {},
  '@/lib/invoicing/invoiceCustomer': {},
  '@/lib/affiliate/reversals': {},
  '@/lib/vehicles/planFinance': {},
  '@/lib/vehicles/access': {},
  '@/lib/vehicles/events': {},
  '@/lib/vehicles/http': {},
  '@/lib/vehicles/installments': {
    moneyMinor: (n) => Math.round(Number(n) * 100),
    moneyDecimal: (n) => (n / 100).toFixed(2),
  },
};
function load(file, source = fs.readFileSync(file, 'utf8')) {
  const context = {
    exports: {},
    require: (id) => {
      if (id.endsWith('/_lib/invoicing')) return utils;
      if (id.endsWith('/_lib/customerInvoiceBaseUrl'))
        return {
          getCustomerInvoiceBaseUrl: () => 'http://localhost:3024/invoice',
        };
      if (!modules[id]) throw Error('Unmocked import ' + id);
      return modules[id];
    },
    Response,
    Request,
    URL,
    Buffer,
    Date,
    console,
    process: { env: {} },
  };
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    context,
  );
  return context.exports;
}
modules['@/lib/warranty/snapshot.mjs'] = load(
  root + '/lib/warranty/snapshot.mjs',
);
modules['@/lib/invoiceLinkedService'] = load(
  root + '/lib/invoiceLinkedService.ts',
);
const helpers = (modules['@/lib/invoicing/shop-products'] = load(
  root + '/lib/invoicing/shop-products.ts',
));
const create = load(root + '/app/api/invoicing/invoices/route.ts').POST,
  edit = load(root + '/app/api/invoicing/invoices/[pidInvoice]/route.ts').PATCH,
  pay = load(
    root + '/app/api/invoicing/invoices/[pidInvoice]/payments/route.ts',
  ).POST,
  approve = load(
    root + '/app/api/invoicing/payment-claims/[pidClaim]/approve/route.ts',
  ).POST;
modules['./devices'] = { phoneUnits: async () => [] };
modules['./device-policy'] = load(root + '/lib/shop/device-policy.ts');
const receipts = load(root + '/lib/shop/receipts.ts');
const request = (body, method = 'POST') =>
  new NextRequest('http://localhost:3024/api/invoicing/invoices', {
    method,
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3024',
    },
    body: JSON.stringify(body),
  });
const productItems = () => [
  {
    shopProductId: phone,
    description: 'Example phone 256GB · Dual SIM',
    quantity: 2,
    unitPrice: 100000,
  },
  {
    shopProductId: laptop,
    description: 'Example laptop 16GB / 512GB',
    quantity: 1,
    unitPrice: 150000,
  },
  { description: 'Delivery and setup', quantity: 1, unitPrice: 5000 },
];
async function invoice(items = productItems(), more = {}) {
  const r = await create(
    request({
      pidUser: customer,
      items,
      discountTotal: 1000,
      taxTotal: 500,
      ...more,
    }),
  );
  const j = await r.json();
  assert.equal(r.status, 201, JSON.stringify(j));
  return j.data;
}
async function paid(pidInvoice, amount, reference) {
  return pay(request({ amount, paymentMethod: 'BANK_TRANSFER', reference }), {
    params: Promise.resolve({ pidInvoice }),
  });
}
(async () => {
  await db.users.create({
    data: {
      pidUser: customer,
      userEmail: prefix.toLowerCase() + '@example.test',
      userFirstname: 'Local invoice preview',
    },
  });
  for (const [id, name, category, price, visible] of [
    [phone, 'Example phone 256GB Dual SIM', 'phone', 100000, true],
    [laptop, 'Example laptop 16GB 512GB', 'laptop', 150000, true],
    [hidden, 'Hidden preview phone', 'phone', 100000, false],
  ])
    await db.store.create({
      data: {
        pidProduct: id,
        productName: name,
        productPrice: price,
        productCategory: category,
        productVisibility: visible,
        productStatus: 'available',
        productCondition: 'PRE_OWNED',
        warrantyPeriod: 'MONTHS12',
      },
    });
  const routeFile =
    root + '/app/api/invoicing/invoices/[pidInvoice]/payments/route.ts';
  const currentSource = fs.readFileSync(routeFile, 'utf8');
  const oldSource = currentSource.replace(
    /, \{\s*\/\/ Payment, linked shop orders[\s\S]*?timeout: 30000,\s*\}\);/,
    ');',
  );
  assert.notEqual(
    oldSource,
    currentSource,
    'Timeout regression must exercise the old five-second transaction',
  );
  const oldPay = load(routeFile, oldSource).POST;
  const slowInvoice = await invoice();
  await db.invoices.update({
    where: { pidInvoice: slowInvoice.pidInvoice },
    data: { status: 'ISSUED' },
  });
  slowNextTransaction = true;
  let failed = await oldPay(
    request({ amount: 354500, paymentMethod: 'BANK_TRANSFER' }),
    { params: Promise.resolve({ pidInvoice: slowInvoice.pidInvoice }) },
  );
  const failedBody = await failed.json();
  assert.equal(failed.status, 500, JSON.stringify(failedBody));
  assert.match(failedBody.error, /expired|closed|timeout/i);
  assert.equal(
    await db.invoice_payments.count({
      where: { pidInvoice: slowInvoice.pidInvoice },
    }),
    0,
  );
  assert.equal(
    await db.payments.count({ where: { serviceID: slowInvoice.pidInvoice } }),
    0,
  );
  assert.equal(
    await db.store_sales.count({ where: { ext1: slowInvoice.pidInvoice } }),
    0,
  );
  assert.equal(
    await db.receipts.count({ where: { pidInvoice: slowInvoice.pidInvoice } }),
    0,
  );
  assert.equal(
    Number(
      (
        await db.invoices.findUnique({
          where: { pidInvoice: slowInvoice.pidInvoice },
        })
      ).amountPaid,
    ),
    0,
  );
  pass(
    'reproduced old five-second timeout: payment, receipt and shop orders all roll back',
  );
  slowNextTransaction = true;
  const recovered = await paid(
    slowInvoice.pidInvoice,
    354500,
    prefix + '_SLOW',
  );
  assert.equal(
    recovered.status,
    201,
    JSON.stringify(await recovered.clone().json()),
  );
  assert.equal(
    await db.invoice_payments.count({
      where: { pidInvoice: slowInvoice.pidInvoice },
    }),
    1,
  );
  assert.equal(
    await db.payments.count({ where: { serviceID: slowInvoice.pidInvoice } }),
    1,
  );
  assert.equal(
    await db.store_sales.count({ where: { ext1: slowInvoice.pidInvoice } }),
    2,
  );
  assert.equal(
    await db.receipts.count({ where: { pidInvoice: slowInvoice.pidInvoice } }),
    1,
  );
  pass(
    'same delayed transaction succeeds with one payment, one receipt and two linked shop lines',
  );
  const repeated = await paid(slowInvoice.pidInvoice, 354500, prefix + '_SLOW');
  assert.equal(repeated.status, 400);
  assert.equal(
    await db.invoice_payments.count({
      where: { pidInvoice: slowInvoice.pidInvoice },
    }),
    1,
  );
  pass('retry after success cannot duplicate the completed payment');
  // Remove only this test fixture so the remaining integration counts stay scoped.
  await db.store_sales.deleteMany({ where: { ext1: slowInvoice.pidInvoice } });
  await db.invoice_shop_orders.deleteMany({
    where: { pidInvoice: slowInvoice.pidInvoice },
  });
  await db.receipts.deleteMany({
    where: { pidInvoice: slowInvoice.pidInvoice },
  });
  await db.invoice_audit_logs.deleteMany({
    where: { pidInvoice: slowInvoice.pidInvoice },
  });
  await db.invoice_payments.deleteMany({
    where: { pidInvoice: slowInvoice.pidInvoice },
  });
  await db.payments.deleteMany({
    where: { serviceID: slowInvoice.pidInvoice },
  });
  await db.invoices.delete({ where: { pidInvoice: slowInvoice.pidInvoice } });
  const inv = await invoice();
  assert.equal(inv.items.length, 3);
  assert.equal(inv.items[0].shopSnapshot.warrantySnapshot.months, 12);
  assert.equal(Number(inv.grandTotal), 354500);
  pass(
    'draft stores exact product and warranty snapshots alongside custom items',
  );
  for (const [items, currency, status] of [
    [productItems(), 'USD', 400],
    [[{ ...productItems()[0], quantity: 1.5 }], 'NGN', 400],
    [[{ ...productItems()[0], shopProductId: hidden }], 'NGN', 409],
  ]) {
    const r = await create(request({ pidUser: customer, currency, items }));
    assert.equal(r.status, status);
  }
  allowed = false;
  assert.equal(
    (await create(request({ pidUser: customer, items: productItems() })))
      .status,
    403,
  );
  allowed = true;
  pass(
    'unavailable products, fractional units, foreign currency and unassigned admins rejected',
  );
  const draftEdit = await edit(
    request({ items: inv.items, discountTotal: 500, taxTotal: 0 }, 'PATCH'),
    { params: Promise.resolve({ pidInvoice: inv.pidInvoice }) },
  );
  assert.equal(
    draftEdit.status,
    200,
    JSON.stringify(await draftEdit.clone().json()),
  );
  const updated = await db.invoices.findUniqueOrThrow({
    where: { pidInvoice: inv.pidInvoice },
    include: { items: true },
  });
  assert.equal(updated.items[0].pidInvoiceItem, inv.items[0].pidInvoiceItem);
  assert.equal(Number(updated.grandTotal), 354500);
  pass('draft edits preserve stable product links and item identities');
  await db.invoices.update({
    where: { pidInvoice: inv.pidInvoice },
    data: { status: 'ISSUED' },
  });
  let r = await paid(inv.pidInvoice, 100000, prefix + '_P1');
  assert.equal(r.status, 201, JSON.stringify(await r.clone().json()));
  assert.equal(await db.store_sales.count({ where: { pidUser: customer } }), 0);
  assert.equal(await db.payments.count({ where: { pidUser: customer } }), 1);
  pass('part payment records money once and creates no shop fulfilment');
  assert.equal(
    (
      await edit(request({ items: inv.items }, 'PATCH'), {
        params: Promise.resolve({ pidInvoice: inv.pidInvoice }),
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await edit(request({ status: 'PAID' }, 'PATCH'), {
        params: Promise.resolve({ pidInvoice: inv.pidInvoice }),
      })
    ).status,
    400,
  );
  pass('paid item edits and unpaid manual status shortcuts are blocked');
  r = await paid(inv.pidInvoice, 254500, prefix + '_P2');
  assert.equal(r.status, 201, JSON.stringify(await r.clone().json()));
  let sales = await db.store_sales.findMany({ where: { pidUser: customer } });
  assert.equal(sales.length, 2);
  assert.ok(
    sales.every(
      (s) =>
        s.ext1 === inv.pidInvoice &&
        s.ext2 === 'INVOICE_PAID' &&
        s.status === 'PAID',
    ),
  );
  assert.equal(await db.payments.count({ where: { pidUser: customer } }), 2);
  assert.equal(
    await db.invoice_payments.count({ where: { pidUser: customer } }),
    2,
  );
  pass(
    'final payment atomically creates only shop lines under one invoice order without another payment',
  );
  await db.store_sales.update({
    where: { pidStore: sales[0].pidStore },
    data: { status: 'PROCESSING' },
  });
  await Promise.all(
    Array.from({ length: 5 }, () =>
      db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM invoices WHERE pidInvoice=${inv.pidInvoice} FOR UPDATE`;
        return helpers.fulfilPaidInvoiceShopItems(tx, inv.pidInvoice);
      }),
    ),
  );
  assert.equal(await db.store_sales.count({ where: { pidUser: customer } }), 2);
  assert.equal(
    (
      await db.store_sales.findUnique({
        where: { pidStore: sales[0].pidStore },
      })
    ).status,
    'PROCESSING',
  );
  assert.equal(await db.payments.count({ where: { pidUser: customer } }), 2);
  pass(
    'concurrent repeated conversion keeps one order and preserves fulfilment progress',
  );
  const receipt = await receipts.ensureShopReceipt(
    db,
    sales[0].pidStore,
    customer,
  );
  assert.equal(receipt.totalMinor, 35450000);
  assert.equal(receipt.invoiceBreakdown.otherItems.length, 1);
  assert.equal(receipt.invoiceBreakdown.discountMinor, 50000);
  assert.equal(receipt.paymentReferences.length, 2);
  pass(
    'mixed-invoice receipt reconciles products, custom items, discounts and original payments',
  );
  const claimInvoice = await invoice([{ ...productItems()[0], quantity: 1 }], {
    discountTotal: 0,
    taxTotal: 0,
  });
  await db.invoices.update({
    where: { pidInvoice: claimInvoice.pidInvoice },
    data: { status: 'ISSUED' },
  });
  const pidClaim = prefix + '_CLAIM';
  await db.invoice_payment_claims.create({
    data: {
      pidClaim,
      pidInvoice: claimInvoice.pidInvoice,
      pidUser: customer,
      claimedAmount: 100000,
      currency: 'NGN',
    },
  });
  const before = await db.payments.count({ where: { pidUser: customer } });
  r = await approve(request({}), { params: Promise.resolve({ pidClaim }) });
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  await approve(request({}), { params: Promise.resolve({ pidClaim }) });
  assert.equal(
    await db.payments.count({ where: { pidUser: customer } }),
    before + 1,
  );
  assert.equal(
    await db.store_sales.count({ where: { ext1: claimInvoice.pidInvoice } }),
    1,
  );
  pass(
    'bank-claim approval and replay create one payment and one linked shop order',
  );
  const ordinary = await invoice(
    [{ description: 'Ordinary service', quantity: 1, unitPrice: 10000 }],
    { discountTotal: 0, taxTotal: 0 },
  );
  await db.invoices.update({
    where: { pidInvoice: ordinary.pidInvoice },
    data: { status: 'ISSUED' },
  });
  assert.equal(
    (await paid(ordinary.pidInvoice, 10000, prefix + '_OTHER')).status,
    201,
  );
  assert.equal(
    await db.store_sales.count({ where: { ext1: ordinary.pidInvoice } }),
    0,
  );
  pass('ordinary invoices continue working without shop orders');
  await db.store.update({
    where: { pidProduct: phone },
    data: {
      productName: 'Changed catalogue title',
      productVisibility: false,
      warrantyPeriod: 'MONTHS3',
    },
  });
  const snap = (
    await db.invoice_items.findMany({
      where: { pidInvoice: inv.pidInvoice, shopProductId: phone },
    })
  )[0];
  assert.equal(snap.shopSnapshot.warrantySnapshot.months, 12);
  pass(
    'later catalogue changes do not rewrite sold variant or warranty snapshots',
  );
  console.log(
    JSON.stringify({
      checks,
      mailCallsStubbed: mailCount,
      productionTouched: false,
    }),
  );
})()
  .catch((e) => {
    console.error(e.stack || e.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$executeRaw`DELETE FROM shop_order_receipts WHERE customerId=${customer}`;
    await db.store_sales.deleteMany({ where: { pidUser: customer } });
    await db.invoice_shop_orders.deleteMany({ where: { pidUser: customer } });
    await db.receipts.deleteMany({ where: { invoice: { pidUser: customer } } });
    await db.invoice_payment_claims.deleteMany({
      where: { pidUser: customer },
    });
    await db.invoice_audit_logs.deleteMany({
      where: { invoice: { pidUser: customer } },
    });
    await db.invoice_payments.deleteMany({ where: { pidUser: customer } });
    await db.payments.deleteMany({ where: { pidUser: customer } });
    await db.invoices.deleteMany({ where: { pidUser: customer } });
    await db.store.deleteMany({
      where: { pidProduct: { in: [phone, laptop, hidden] } },
    });
    await db.users.deleteMany({ where: { pidUser: customer } });
    await db.$disconnect();
  });
