const fs = require("fs"),
  assert = require("assert/strict"),
  crypto = require("crypto");
const root = require("node:path").resolve(__dirname, "../.."),
  ts = require(root + "/node_modules/typescript");
require.extensions[".ts"] = (m, f) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(f, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    f,
  );
require(root + "/node_modules/@next/env").loadEnvConfig(root, true);
const u = new URL(process.env.DATABASE_URL);
assert.equal(u.hostname, "127.0.0.1");
assert.equal(u.port, "13317");
assert.equal(u.pathname, "/sureimports_cms_preview");
const { PrismaClient } = require(root + "/node_modules/@prisma/client"),
  db = new PrismaClient();
const { readPaidVolumes, paidVolumeQuery } = require(
  root + "/lib/financials/payment-volume.ts",
);
const now = new Date("2026-12-18T12:00:00Z"),
  day = 86400000,
  tag = "REPORTTEST-" + crypto.randomBytes(6).toString("hex"),
  rollback = new Error("ROLLBACK_VERIFIED_REPORT_FIXTURES");
let report;
(async () => {
  fs.mkdirSync(root + "/deliverables/payment-reporting", { recursive: true });
  try {
    await db.$transaction(
      async (tx) => {
        await tx.exchange_rate.upsert({
          where: { id: 1 },
          update: { exNairaToDollar: "1000", exYuanToDollar: "5" },
          create: {
            id: 1,
            status: "active",
            exNairaToDollar: "1000",
            exYuanToDollar: "5",
          },
        });
        const before = await readPaidVolumes(tx, now);
        await tx.users.create({
          data: {
            pidUser: tag,
            userFirstname: "Local reporting",
            userLastname: "test",
            userEmail: tag + "@example.test",
            userCid: "VERIFIED",
            userStatus: "AL1",
          },
        });
        const invoice = tag + "-INVOICE";
        await tx.invoices.create({
          data: {
            pidInvoice: invoice,
            invoiceNumber: invoice,
            pidUser: tag,
            subtotal: 0,
            grandTotal: 0,
            balanceDue: 0,
          },
        });
        const legacy = async (
          age,
          amount,
          status = "PAID",
          txID = crypto.randomUUID(),
        ) =>
          tx.payments.create({
            data: {
              pidPayment: crypto.randomUUID(),
              pidUser: tag,
              payerName: "Local reporting test - not a real payment",
              txID,
              txRef: crypto.randomUUID(),
              amount,
              currency: "NGN",
              paymentStatus: status,
              createdAt: new Date(+now - age * day),
            },
          });
        for (const [age, amount] of [
          [1, 1000],
          [10, 2000],
          [40, 3000],
          [70, 4000],
          [110, 5000],
        ])
          await legacy(age, amount);
        await legacy(
          (+now - +new Date("2026-01-05T12:00Z")) / day,
          6000,
          "COMPLETED",
        );
        await legacy((+now - +new Date("2025-12-20T12:00Z")) / day, 7000);
        await legacy(7, 8000, " success ");
        await legacy(1, 99000, "PENDING");
        await legacy(1, 99000, "FAILED");
        await legacy(1, 99000, "REFUNDED");
        const ip = async (amount, currency) =>
          tx.invoice_payments.create({
            data: {
              pidInvoicePayment: crypto.randomUUID(),
              pidInvoice: invoice,
              pidUser: tag,
              amount,
              currency,
              paymentMethod: "LOCAL_TEST",
              paidAt: new Date(+now - day),
            },
          });
        await ip(2, "USD");
        await ip(10, "CNY");
        const mirror = await ip(500000, "NGN");
        await legacy(40, 500000, "PAID", mirror.pidInvoicePayment);
        for (const [amount, settled] of [
          [10, 9000],
          [100, 0],
        ])
          await tx.payment_ledger_entries.create({
            data: {
              pidLedgerEntry: crypto.randomUUID(),
              sourceSystem: "LINESCOUT",
              sourcePaymentType: "LOCAL_TEST",
              sourcePaymentId: crypto.randomUUID(),
              purpose: "PROJECT_PAYMENT",
              status: "COMPLETED",
              originalCurrency: "USD",
              originalAmount: amount,
              eligibleAmount: amount,
              settlementCurrency: "NGN",
              settlementAmount: settled,
              occurredAt: new Date(+now - day),
            },
          });
        let reportQueries = 0;
        const observed = {
          $queryRaw: async (q) => {
            reportQueries++;
            return tx.$queryRaw(q);
          },
        };
        const after = await readPaidVolumes(observed, now);
        assert.equal(reportQueries, 1);
        const expected = {
          "7d": 22000,
          "30d": 24000,
          "60d": 527000,
          "90d": 531000,
          ytd: 542000,
          all: 549000,
        };
        for (const [k, total] of Object.entries(expected)) {
          assert.equal(
            after.periods[k].totalNgn - before.periods[k].totalNgn,
            total,
            k + " gross total",
          );
        }
        const q = paidVolumeQuery(now),
          explain = await tx.$queryRawUnsafe("EXPLAIN " + q.sql, ...q.values);
        fs.writeFileSync(
          root + "/deliverables/payment-reporting/query-plan.json",
          JSON.stringify(
            explain,
            (_, v) => (typeof v === "bigint" ? String(v) : v),
            2,
          ),
        );
        await ip(1, "EUR");
        const unknown = await readPaidVolumes(tx, now);
        assert.equal(unknown.periods["7d"].totalNgn, null);
        assert.equal(
          unknown.periods["7d"].unconverted,
          before.periods["7d"].unconverted + 1,
        );
        report = {
          localOnly: true,
          fixturesRolledBack: true,
          allSixBucketsReconciled: true,
          reportQueries,
          globalMirrorDeduplication: true,
          recordedZeroSettlementPreserved: true,
          unsupportedCurrencyExplicit: true,
        };
        throw rollback;
      },
      { timeout: 30000 },
    );
  } catch (e) {
    if (e !== rollback && e.message !== rollback.message) throw e;
  }
  assert.equal(await db.users.count({ where: { pidUser: tag } }), 0);
  fs.writeFileSync(
    root + "/deliverables/payment-reporting/db-result.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report));
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
