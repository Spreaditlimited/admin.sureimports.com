const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript");
const prior = require.extensions[".ts"];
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
const {
  paymentRange,
  normalizedPaymentStatus,
  summarizePaidVolume,
  createSnapshotCache,
} = require("../lib/financials/payment-policy.ts");
test("day presets and WAT calendar periods have precise, exclusive boundaries", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  for (const n of [7, 30, 60, 90]) {
    const r = paymentRange(n + "d", now);
    assert.equal(+r.to, +now);
    assert.equal(+now - +r.from, n * 86400000);
  }
  assert.equal(
    paymentRange("today", now).from.toISOString(),
    "2026-12-17T23:00:00.000Z",
  );
  assert.equal(
    paymentRange("ytd", now).from.toISOString(),
    "2025-12-31T23:00:00.000Z",
  );
  const newYear = paymentRange("ytd", new Date("2026-12-31T23:30:00Z"));
  assert.equal(newYear.from.toISOString(), "2026-12-31T23:00:00.000Z");
  const custom = paymentRange("custom", now, "2026-12-01", "2026-12-18");
  assert.equal(custom.from.toISOString(), "2026-11-30T23:00:00.000Z");
  assert.equal(custom.to.toISOString(), "2026-12-18T23:00:00.000Z");
  assert.deepEqual(paymentRange("all", now), { from: null, to: null });
});
test("invalid and incomplete custom ranges are rejected before database work", () => {
  for (const [a, b] of [
    ["2026-02-30", "2026-03-01"],
    ["2026-12-18", "2026-12-01"],
    ["2026-12-01", null],
    ["bad", "2026-12-18"],
  ])
    assert.throws(() => paymentRange("custom", new Date(), a, b));
  assert.throws(() => paymentRange("unknown"));
});
test("gross received total excludes refund payouts and unfinished/failed/reversed records", () => {
  const rates = { ngnPerUsd: 1000, cnyPerUsd: 5 };
  const r = summarizePaidVolume(
    [
      { status: "PAID", amount: 1000, currency: "NGN" },
      { status: "success", amount: 2, currency: "USD" },
      { status: "COMPLETED", amount: 10, currency: "RMB" },
      {
        status: "COMPLETED",
        amount: 10,
        currency: "USD",
        settlementAmount: 9000,
        settlementCurrency: "NGN",
      },
      {
        status: "COMPLETED",
        amount: 100,
        currency: "USD",
        settlementAmount: 0,
        settlementCurrency: "NGN",
      },
      { status: "COMPLETED", direction: "OUT", amount: -500, currency: "NGN" },
      ...[
        "PENDING",
        "FAILED",
        "REFUNDED",
        "REVERSED",
        "DISPUTED",
        "CHARGEBACK",
      ].map((status) => ({ status, amount: 1e6, currency: "NGN" })),
    ],
    rates,
  );
  assert.equal(r.totalNgn, 14000);
  assert.equal(r.count, 5);
  assert.equal(r.byCurrency.NGN, 10000);
  assert.equal(r.byCurrency.USD, 2);
  assert.equal(r.byCurrency.RMB, 10);
  assert.equal(normalizedPaymentStatus(" completed "), "COMPLETED");
});
test("unsupported currencies and missing FX never become invented naira totals", () => {
  const r = summarizePaidVolume(
    [
      { status: "PAID", amount: 100, currency: "EUR" },
      { status: "PAID", amount: 1000, currency: "NGN" },
    ],
    { ngnPerUsd: 1000, cnyPerUsd: 5 },
  );
  assert.equal(r.totalNgn, null);
  assert.equal(r.byCurrency.EUR, 100);
  assert.equal(r.unconverted, 1);
  assert.equal(
    summarizePaidVolume([{ status: "PAID", amount: 1, currency: "USD" }], {
      ngnPerUsd: 0,
      cnyPerUsd: 5,
    }).totalNgn,
    null,
  );
});
test("snapshot cache coalesces concurrent requests, expires and does not cache failures", async () => {
  let now = 0,
    calls = 0;
  const cache = createSnapshotCache(30000, () => now),
    load = async () => {
      calls++;
      await Promise.resolve();
      return { calls };
    };
  const [a, b] = await Promise.all([cache(load), cache(load)]);
  assert.equal(a, b);
  assert.equal(calls, 1);
  now = 29999;
  await cache(load);
  assert.equal(calls, 1);
  now = 30000;
  await cache(load);
  assert.equal(calls, 2);
  now = 60000;
  await assert.rejects(
    cache(async () => {
      throw Error("unavailable");
    }),
  );
  await cache(load);
  assert.equal(calls, 3);
});
