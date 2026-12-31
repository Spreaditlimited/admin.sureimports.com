// Isolated database integration test. Never sends email, books delivery or transfers funds.
const path = require('path'),
  fs = require('fs'),
  crypto = require('crypto'),
  assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'),
  main = path.resolve(root, '../sureimports.com');
const previousDirectory = process.cwd();
process.chdir(main);
const { url } = require(main + '/scripts/group-buy/local-db.cjs');
process.chdir(previousDirectory);
const { PrismaClient } = require(root + '/node_modules/@prisma/client');
const db = new PrismaClient({
  datasources: { db: { url } },
  log: [{ emit: 'event', level: 'query' }],
});
let queryCount = 0;
db.$on('query', () => queryCount++);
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
const { mutateFinance, sourceInfo, previewFinance } = load(
    'lib/business-finance/store.ts',
  ),
  { readFinance } = load('lib/business-finance/read.ts'),
  { exportFinance, csvCell } = load('lib/business-finance/export.ts');
const actor = { pidUser: 'QA_FINANCE_OPERATOR', userStatus: 'L1' },
  marker = 'QA_FINANCE_' + crypto.randomUUID().slice(0, 8),
  ids = [];
const send = (action, data, key = crypto.randomUUID()) =>
  mutateFinance(actor, { action, data, requestKey: key });
const at = '2026-11-15T12:00:00Z';
const base = {
  sourceType: 'INVOICE',
  sourceId: '',
  category: 'PROCUREMENT',
  effectiveAt: at,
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
  evidence: 'Synthetic local settlement and fulfilment evidence',
  note: 'All direct costs reviewed; this is a disposable local test.',
  costReview: true,
};
async function invoice(suffix, amount = '300000', linkedRequestId = null) {
  const id = marker + suffix;
  await db.invoices.create({
    data: {
      pidInvoice: id,
      invoiceNumber: id,
      pidUser: 'GROUP_BUY_PREVIEW_USER',
      currency: 'NGN',
      subtotal: amount,
      grandTotal: amount,
      amountPaid: amount,
      balanceDue: '0',
      status: 'PAID',
      paidAt: new Date(at),
      linkedRequestId,
    },
  });
  ids.push(id);
  return id;
}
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
  const before = {
    payments: await db.payments.count(),
    refunds: await db.refund_records.count(),
    wallets: await db.wallet.count().catch(() => null),
  };
  const priorPeriods =
    await db.$queryRaw`SELECT * FROM finance_periods WHERE month IN ('2026-11','2026-12')`;
  try {
    await db.$executeRaw`DELETE FROM finance_periods WHERE month IN ('2026-11','2026-12')`;
    const orderId = marker + '_ORDER';
    await db.orders.create({
      data: {
        pidOrder: orderId,
        pidUser: 'GROUP_BUY_PREVIEW_USER',
        status: 'pending',
        orderName: 'Synthetic finance QA order',
      },
    });
    ids.push(orderId);
    const inv = await invoice('_INV', '300000', orderId),
      data = { ...base, sourceId: inv };
    const caseA = await send('case', data);
    const replayKey = crypto.randomUUID();
    const r1 = await send(
        'rate',
        {
          type: 'RMB',
          currency: 'NGN',
          provider: marker,
          rate: '227',
          effectiveAt: at,
          notes: 'Synthetic local rate',
        },
        replayKey,
      ),
      r2 = await send(
        'rate',
        {
          type: 'RMB',
          currency: 'NGN',
          provider: marker,
          rate: '227',
          effectiveAt: at,
          notes: 'Synthetic local rate',
        },
        replayKey,
      );
    assert.equal(r1.id, r2.id);
    assert.equal(r2.replayed, true);
    await assert.rejects(
      send(
        'rate',
        {
          type: 'RMB',
          currency: 'NGN',
          provider: marker,
          rate: '228',
          effectiveAt: at,
          notes: 'Different payload',
        },
        replayKey,
      ),
      /already used/,
    );
    await assert.rejects(
      send('case', { ...data, sourceType: 'ORDER', sourceId: orderId }),
      /already has a reconciliation/,
    );
    await assert.rejects(
      send('confirm', { id: caseA.id, revision: 0 }),
      /review|costs|collections/i,
    );
    const batch = await send('batch', {
      type: 'RMB',
      provider: marker,
      reference: marker + '_RMB',
      quantity: '2000',
      amountNgn: '454000',
      currency: 'NGN',
      originalAmount: '454000',
      effectiveAt: at,
      notes: 'Synthetic settled RMB purchase',
    });
    const freight = await send('batch', {
      type: 'AIR',
      provider: marker,
      reference: marker + '_FREIGHT',
      quantity: '30',
      amountNgn: '90000',
      currency: 'NGN',
      originalAmount: '90000',
      effectiveAt: at,
      route: 'China to Lagos',
      clearing: true,
      notes: 'Synthetic freight and clearing bill',
    });
    for (const [role, quantity, batchId] of [
      ['PRODUCT', '1000', batch.id],
      ['BUYER', '50', batch.id],
      ['DOMESTIC', '40', batch.id],
      ['FREIGHT', '10', freight.id],
    ])
      await send('allocate', {
        caseId: caseA.id,
        batchId,
        role,
        quantity,
        note: 'Synthetic allocation',
      });
    const competing = await Promise.allSettled([
      send('allocate', {
        caseId: caseA.id,
        batchId: batch.id,
        role: 'PRODUCT',
        quantity: '600',
        note: 'Concurrency test A',
      }),
      send('allocate', {
        caseId: caseA.id,
        batchId: batch.id,
        role: 'PRODUCT',
        quantity: '600',
        note: 'Concurrency test B',
      }),
    ]);
    assert.equal(competing.filter((x) => x.status === 'fulfilled').length, 1);
    const winner = competing.find((x) => x.status === 'fulfilled').value;
    await send('void', {
      id: winner.id,
      revision: 0,
      reason: 'Withdraw disposable concurrency allocation',
      effectiveAt: at,
    });
    const stale = await previewFinance(caseA.id);
    assert.equal(stale.ready, true);
    await db.invoices.update({
      where: { pidInvoice: inv },
      data: { amountPaid: '300001' },
    });
    await assert.rejects(
      send('confirm', {
        id: caseA.id,
        revision: stale.revision,
        reviewHash: stale.reviewHash,
      }),
      /changed.*Review/i,
    );
    await db.invoices.update({
      where: { pidInvoice: inv },
      data: { amountPaid: '300000' },
    });
    await confirm(caseA.id);
    const [journal] =
      await db.$queryRaw`SELECT * FROM finance_journal WHERE recordId=${caseA.id}`;
    assert.equal(journal.contributionNgn.toFixed(2), '22570.00');
    assert.equal(journal.exchangeNgn.toFixed(2), '3000.00');
    await assert.rejects(
      send('confirm', { id: caseA.id, revision: 0 }),
      /changed/,
    );
    const snapshot = JSON.stringify(journal);
    await send('rate', {
      type: 'RMB',
      currency: 'NGN',
      provider: marker,
      rate: '225',
      effectiveAt: '2026-12-01T12:00:00Z',
      notes: 'New rate does not rewrite old sales',
    });
    assert.equal(
      JSON.stringify(
        (
          await db.$queryRaw`SELECT * FROM finance_journal WHERE recordId=${caseA.id}`
        )[0],
      ),
      snapshot,
    );
    const foreignInvoice = await invoice('_INV_USD', '1000');
    await db.invoices.update({
      where: { pidInvoice: foreignInvoice },
      data: { currency: 'USD' },
    });
    const foreignData = {
      ...base,
      sourceId: foreignInvoice,
      productMode: 'NONE',
      buyerMode: 'NONE',
      freightMode: 'NONE',
      productSales: '0',
      serviceFee: '0',
      domesticSales: '0',
      freightSales: '0',
      otherSales: '300000',
    };
    const foreignCase = await send('case', foreignData);
    const unavailable = await previewFinance(foreignCase.id);
    assert.equal(unavailable.ready, false);
    assert.match(unavailable.missing, /actual gross NGN/);
    await send('case', {
      ...foreignData,
      id: foreignCase.id,
      revision: unavailable.revision,
      grossSettlementNgn: '300000',
      settlementEvidence:
        'Synthetic bank receipt: USD settled into actual NGN receipts',
    });
    await confirm(foreignCase.id);
    const [foreignJournal] =
      await db.$queryRaw`SELECT contributionNgn FROM finance_journal WHERE recordId=${foreignCase.id}`;
    assert.equal(foreignJournal.contributionNgn.toFixed(2), '300000.00');
    const refundedInvoice = await invoice('_INV_REFUNDED', '0');
    const refunded = await send('case', {
      ...base,
      sourceId: refundedInvoice,
      productMode: 'NGN',
      buyerMode: 'NONE',
      freightMode: 'NONE',
      netCollected: '0',
      productSales: '0',
      serviceFee: '0',
      domesticSales: '0',
      freightSales: '0',
      localProductCost: '100',
      note: 'Fully refunded synthetic sale; actual unrecovered product cost remains.',
    });
    await confirm(refunded.id);
    const [refundedJournal] =
      await db.$queryRaw`SELECT contributionNgn FROM finance_journal WHERE recordId=${refunded.id}`;
    assert.equal(refundedJournal.contributionNgn.toFixed(2), '-100.00');
    assert.equal(csvCell('=SUM(A1:A2)'), '"\'=SUM(A1:A2)"');
    assert.equal(csvCell('-100.00'), '"-100.00"');
    await send('expense', {
      title: marker,
      reference: marker + '_EXPENSE',
      amountNgn: '1000',
      effectiveAt: at,
      evidence: 'Synthetic local expense evidence',
    });
    const expense = (
      await db.$queryRaw`SELECT id FROM finance_records WHERE referenceKey=${marker + '_EXPENSE'}`
    )[0];
    await send('close', {
      month: '2026-11',
      reason: 'Local test scope: synthetic reviewed records only',
      scopeReviewed: true,
    });
    await assert.rejects(
      send('expense', {
        title: marker,
        reference: marker + '_CLOSED',
        amountNgn: '1',
        effectiveAt: at,
        evidence: 'Must be denied',
      }),
      /closed/,
    );
    await assert.rejects(
      mutateFinance(
        { pidUser: actor.pidUser, userStatus: 'L2' },
        {
          action: 'reopen',
          requestKey: crypto.randomUUID(),
          data: { month: '2026-11', reason: 'Must be denied' },
        },
      ),
      /super admin/,
    );
    // Reverse in an open later month without rewriting the closed November journal.
    await send('void', {
      id: caseA.id,
      revision: (
        await db.$queryRaw`SELECT revision FROM finance_records WHERE id=${caseA.id}`
      )[0].revision,
      reason: 'Synthetic later-period correction',
      effectiveAt: '2026-12-15T12:00:00Z',
    });
    const replacement = await send('case', {
      ...data,
      effectiveAt: '2026-12-15T12:00:00Z',
    });
    await confirm(replacement.id);
    const [replacementJournal] =
      await db.$queryRaw`SELECT contributionNgn FROM finance_journal WHERE recordId=${replacement.id}`;
    assert.equal(replacementJournal.contributionNgn.toFixed(2), '22570.00');
    // Original costs are inherited, not allocated a second time out of inventory.
    const [used] =
      await db.$queryRaw`SELECT SUM(quantity) quantity FROM finance_records WHERE kind='ALLOCATION' AND parentId=${batch.id} AND status='POSTED'`;
    assert.equal(used.quantity.toFixed(6), '1090.000000');
    await send('reopen', {
      month: '2026-11',
      reason: 'Synthetic permission test reopening',
    });
    const [originalAllocation] =
      await db.$queryRaw`SELECT id,revision FROM finance_records WHERE caseId=${caseA.id} AND kind='ALLOCATION' AND status='POSTED' LIMIT 1`;
    await assert.rejects(
      send('void', {
        id: originalAllocation.id,
        revision: originalAllocation.revision,
        reason: 'Must not change confirmed replacement costs',
        effectiveAt: '2026-12-15T12:00:00Z',
      }),
      /Reverse the confirmed sale/,
    );
    const queryCounts = {};
    for (const view of [
      'overview',
      'rates',
      'batches',
      'reconcile',
      'growth',
      'close',
    ]) {
      queryCount = 0;
      const result = await readFinance({ view, period: 'all' });
      queryCounts[view] = queryCount;
      assert(queryCount <= 10, `${view} used ${queryCount} queries`);
      if (view === 'overview') {
        assert(result.summary);
        assert(result.counts.length);
      }
    }
    console.log('Bounded report query counts:', JSON.stringify(queryCounts));
    const csv = await exportFinance({ period: 'all' });
    assert(csv.includes('contributionNgn'));
    assert(csv.includes('Synthetic later-period correction'));
    const after = {
      payments: await db.payments.count(),
      refunds: await db.refund_records.count(),
      wallets: await db.wallet.count().catch(() => null),
    };
    assert.deepEqual(after, before);
    console.log(
      'PASS: decimal allocation, duplicate requests, source deduplication, concurrent balance protection, immutable rate snapshots, posting, later-period corrections, inherited costs, period close/reopen access, all report views and journal export. Existing payments, refunds and wallets unchanged.',
    );
  } finally {
    await db.$executeRaw`DELETE FROM finance_periods WHERE month IN ('2026-11','2026-12')`;
    for (const p of priorPeriods)
      await db.$executeRaw`INSERT INTO finance_periods(month,status,closedBy,reason,updatedAt) VALUES(${p.month},${p.status},${p.closedBy},${p.reason},${p.updatedAt})`;
    const rows =
      await db.$queryRaw`SELECT id FROM finance_records WHERE recordedBy=${actor.pidUser}`;
    const recordIds = rows.map((r) => r.id);
    // Only this test's actor is used; no real or preview customer financial records are removed.
    await db.$executeRaw`DELETE FROM finance_events WHERE actorId=${actor.pidUser}`;
    await db.$executeRaw`UPDATE finance_records SET parentId=NULL,caseId=NULL WHERE recordedBy=${actor.pidUser}`;
    await db.$executeRaw`DELETE l FROM finance_sale_links l JOIN finance_records r ON r.id=l.caseId WHERE r.recordedBy=${actor.pidUser}`;
    await db.$executeRaw`DELETE j FROM finance_journal j JOIN finance_records r ON r.id=j.recordId WHERE r.recordedBy=${actor.pidUser} AND j.reversalOf IS NOT NULL`;
    await db.$executeRaw`DELETE j FROM finance_journal j JOIN finance_records r ON r.id=j.recordId WHERE r.recordedBy=${actor.pidUser}`;
    await db.$executeRaw`DELETE FROM finance_records WHERE recordedBy=${actor.pidUser}`;
    for (const id of ids.filter((x) => x.includes('_INV')))
      await db.invoices.delete({ where: { pidInvoice: id } });
    for (const id of ids.filter((x) => x.includes('_ORDER')))
      await db.orders.delete({ where: { pidOrder: id } });
  }
})()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
