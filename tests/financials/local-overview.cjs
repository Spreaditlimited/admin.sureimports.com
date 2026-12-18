const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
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
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "13317");
assert.equal(url.pathname, "/sureimports_cms_preview");
const { PrismaClient } = require(root + "/node_modules/@prisma/client"),
  db = new PrismaClient();
const { readOverviewActivity } = require(
  root + "/lib/financials/overview-activity.ts",
);
const { volumePeriods, paymentRange } = require(
  root + "/lib/financials/payment-policy.ts",
);
const now = new Date("2026-12-18T12:00:00Z"),
  day = 86400000,
  tag = "OVERVIEWTEST-" + crypto.randomBytes(6).toString("hex"),
  rollback = new Error("ROLLBACK_OVERVIEW_TEST");
(async () => {
  try {
    await db.$transaction(
      async (tx) => {
        const before = await readOverviewActivity(tx, now);
        await tx.users.create({
          data: {
            pidUser: tag,
            userEmail: tag + "@example.test",
            userCid: "VERIFIED",
            createdAt: new Date(+now - 7 * day),
          },
        });
        await tx.users.create({
          data: {
            pidUser: tag + "-future",
            userEmail: tag + "-future@example.test",
            createdAt: new Date(+now + day),
          },
        });
        await tx.users.create({
          data: {
            pidUser: tag + "-undated",
            userEmail: tag + "-undated@example.test",
            createdAt: null,
          },
        });
        for (const [age, status] of [
          [7, "pending"],
          [40, "pending"],
          [1, "delivered"],
        ])
          await tx.orders.create({
            data: {
              pidOrder: tag + "-" + age,
              pidUser: tag,
              createdAt: new Date(+now - age * day),
              status,
            },
          });
        await tx.invoices.create({
          data: {
            pidInvoice: tag,
            invoiceNumber: tag,
            pidUser: tag,
            subtotal: 0,
            grandTotal: 0,
            balanceDue: 0,
            createdAt: new Date(+now - 110 * day),
            issuedAt: new Date(+now - day),
          },
        });
        let queries = 0;
        const observed = {
          $queryRaw: (q) => {
            queries++;
            return tx.$queryRaw(q);
          },
        };
        const after = await readOverviewActivity(observed, now);
        assert.equal(queries, 1);
        assert.equal(
          after.periods["7d"].customers - before.periods["7d"].customers,
          1,
          "inclusive lower boundary, future/undated excluded",
        );
        assert.equal(
          after.periods.all.customers - before.periods.all.customers,
          3,
          "all-time preserves undated records",
        );
        assert.equal(
          after.periods["7d"].orders - before.periods["7d"].orders,
          2,
        );
        assert.equal(
          after.periods["7d"].activeOrders - before.periods["7d"].activeOrders,
          1,
          "current status within created cohort",
        );
        assert.equal(
          after.periods["60d"].activeOrders -
            before.periods["60d"].activeOrders,
          2,
        );
        assert.equal(
          after.periods["7d"].invoices - before.periods["7d"].invoices,
          1,
          "invoice uses issue time, not creation time",
        );
        for (const period of volumePeriods) {
          const r = paymentRange(period, now),
            dates = r.from ? { gte: r.from, lt: r.to } : undefined;
          const cases = [
            ["customers", "users", "createdAt", {}],
            [
              "verifiedCustomers",
              "users",
              "createdAt",
              { userCid: "VERIFIED" },
            ],
            ["orders", "orders", "createdAt", {}],
            [
              "activeOrders",
              "orders",
              "createdAt",
              {
                status: {
                  in: [
                    "pending",
                    "approved",
                    "pay-for-shipping",
                    "in-transit",
                    "ready-for-pickup",
                  ],
                },
              },
            ],
            [
              "invoices",
              "invoices",
              "issuedAt",
              { issuedAt: { not: null, ...dates } },
            ],
            ["affiliates", "affiliate_accounts", "createdAt", {}],
            ["plans", "paysmallsmall", "createdAt", {}],
            [
              "completedPlans",
              "paysmallsmall",
              "createdAt",
              { status: "COMPLETED" },
            ],
            ["products", "store", "createdAt", {}],
            [
              "pendingClaims",
              "invoice_payment_claims",
              "claimedAt",
              { status: "PENDING_CONFIRMATION" },
            ],
          ];
          for (const [key, model, field, extra] of cases) {
            const where = { ...(dates ? { [field]: dates } : {}), ...extra };
            assert.equal(
              after.periods[period][key],
              await tx[model].count({ where }),
              period + " " + key,
            );
          }
        }
        assert.equal(
          after.liveProducts,
          await tx.store.count({ where: { productVisibility: true } }),
        );
        throw rollback;
      },
      { timeout: 30000 },
    );
  } catch (e) {
    if (e !== rollback && e.message !== rollback.message) throw e;
  }
  assert.equal(
    await db.users.count({ where: { pidUser: { startsWith: tag } } }),
    0,
  );
  console.log(
    "PASS all six activity periods reconcile with source counts; one aggregate; issue dates, rolling boundaries, current cohort status and undated records verified; all fixtures rolled back.",
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
