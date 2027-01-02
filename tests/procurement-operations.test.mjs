import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url),
  ts = require("typescript"),
  out = {};
new Function(
  "exports",
  ts.transpileModule(
    readFileSync(
      new URL("../lib/procurement/operations-policy.ts", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
)(out);
const source = [
    { id: "P1", quantity: "2" },
    { id: "P2", quantity: "3" },
  ],
  draft = {
    lines: [
      { productId: "P1", unitPrice: "100", currency: "CNY" },
      { productId: "P2", unitPrice: "10", currency: "USD" },
    ],
    domestic: [
      {
        id: "DELIVERY1",
        supplier: "Free supplier delivery",
        amount: "0",
        currency: "CNY",
      },
    ],
    note: "",
  };
test("mixed currencies convert to RMB and 5% applies only to products", () => {
  assert.deepEqual(out.calculateBudget(source, draft, "7"), {
    productsRmb: "410.00",
    domesticRmb: "0.00",
    buyerFeeRmb: "20.50",
    totalRmb: "430.50",
  });
  const b = out.calculateBudget(
    source,
    {
      ...draft,
      domestic: [{ ...draft.domestic[0], amount: "10", currency: "USD" }],
    },
    "7",
  );
  assert.equal(b.domesticRmb, "70.00");
  assert.equal(b.buyerFeeRmb, "20.50");
  assert.equal(b.totalRmb, "500.50");
});
test("fractional unit prices and FX use decimal rounding without floating-point drift", () => {
  const result = out.calculateBudget(
    [{ id: "P", quantity: "3" }],
    {
      lines: [{ productId: "P", unitPrice: "0.035", currency: "USD" }],
      domestic: [{ id: "D", supplier: "Free", amount: "0", currency: "CNY" }],
      note: "",
    },
    "7.125",
  );
  assert.equal(result.productsRmb, "0.75");
  assert.equal(result.buyerFeeRmb, "0.04");
  assert.equal(result.totalRmb, "0.79");
});
test("invalid and duplicate actuals never silently become zero", () => {
  for (const amount of ["-1", "NaN", "1e3", "1.00001"])
    assert.throws(() =>
      out.calculateBudget(
        source,
        {
          ...draft,
          lines: [{ ...draft.lines[0], unitPrice: amount }, draft.lines[1]],
        },
        "7",
      ),
    );
  assert.throws(
    () => out.calculateBudget(source, { ...draft, domestic: [] }, "7"),
    /explicit zero/,
  );
  assert.throws(
    () =>
      out.calculateBudget(
        source,
        { ...draft, lines: [draft.lines[0], draft.lines[0]] },
        "7",
      ),
    /exactly once/,
  );
  assert.throws(() => out.calculateBudget(source, draft, "0"));
});
test("funding balances distinguish top-ups from money to recover", () => {
  const doc = {
    budgets: [{ version: 1, totalRmb: "100.00" }],
    currentVersion: 1,
    budgetState: "APPROVED",
  };
  assert.equal(out.fundingState(doc, BigInt(9000)), "AWAITING_FUNDS");
  assert.equal(out.fundingState(doc, BigInt(10000)), "FUNDED");
  assert.equal(out.fundingState(doc, BigInt(11000)), "RETURN_DUE");
  assert.equal(
    out.canChangeBuyer({ shipments: [], budgetState: "DRAFT" }, 1),
    false,
  );
});

test("product-linked deliveries cover every product and shared delivery is counted once", () => {
  const products = source.map((p, i) => ({ ...p, name: `Product ${i + 1}` }));
  const seeded = out.initialDomesticCharges(products);
  assert.deepEqual(
    seeded.map((c) => c.productIds),
    [["P1"], ["P2"]],
  );
  const shared = {
    ...draft,
    domestic: [
      {
        id: "SHARED",
        supplier: "One parcel from the same supplier",
        productIds: ["P1", "P2"],
        amount: "12.50",
        currency: "CNY",
      },
    ],
  };
  const total = out.calculateBudget(source, shared, "7");
  assert.equal(total.domesticRmb, "12.50");
  assert.equal(total.totalRmb, "443.00");
  assert.equal(total.buyerFeeRmb, "20.50");
  assert.throws(
    () =>
      out.calculateBudget(
        source,
        {
          ...shared,
          domestic: [{ ...shared.domestic[0], productIds: ["P1"] }],
        },
        "7",
      ),
    /every product/,
  );
  assert.throws(
    () =>
      out.calculateBudget(
        source,
        {
          ...shared,
          domestic: [{ ...shared.domestic[0], productIds: ["P1", "UNKNOWN"] }],
        },
        "7",
      ),
    /ordered products/,
  );
  assert.throws(
    () =>
      out.calculateBudget(
        source,
        {
          ...shared,
          domestic: [{ ...shared.domestic[0], productIds: ["P1", "P1", "P2"] }],
        },
        "7",
      ),
    /ordered products/,
  );
});
test("extra shipping charges require an individual reason and a positive exact RMB amount", () => {
  const extra = out.cleanExtraCharges([
    {
      id: "PACK",
      reason: "Customer-requested protective packaging",
      amountRmb: "10.25",
    },
    { id: "CRATE", reason: "Additional wooden crate", amountRmb: "20" },
  ]);
  assert.equal(out.extraChargesTotal(extra), "30.25");
  for (const row of [
    { id: "A", reason: "", amountRmb: "10" },
    { id: "A", reason: "Crate", amountRmb: "0" },
    { id: "A", reason: "Crate", amountRmb: "1.234" },
  ])
    assert.throws(() => out.cleanExtraCharges([row]));
  assert.throws(() => out.cleanExtraCharges([extra[0], extra[0]]), /duplicate/);
});

test('customer cost comparison shows product quantity and domestic delivery differences independently', () => {
  const original = [
    { id: 'P1', name: 'Bottles', quantity: '60', estimatedUnit: '3.2', currency: 'USD' },
    { id: 'P2', name: 'Boxes', quantity: '40', estimatedUnit: '4.5', currency: 'USD' },
  ];
  const costs = {
    lines: [{ productId: 'P1', unitPrice: '3.1', currency: 'USD' }, { productId: 'P2', unitPrice: '32', currency: 'CNY' }],
    domestic: [{ id: 'D', supplier: 'Delivery', amount: '55', currency: 'CNY' }], note: '',
  };
  const result = out.compareCustomerCosts(original, '5.00', costs, '7');
  assert.equal(result.products[0].differenceRmb, '-42.00');
  assert.equal(result.products[1].differenceRmb, '20.00');
  assert.deepEqual(result.productTotal, { estimatedRmb: '2604.00', actualRmb: '2582.00', differenceRmb: '-22.00' });
  assert.deepEqual(result.domestic, { estimatedRmb: '35.00', actualRmb: '55.00', differenceRmb: '20.00' });
  assert.deepEqual(result.total, { estimatedRmb: '2639.00', actualRmb: '2637.00', differenceRmb: '-2.00' });
  assert.notEqual(result.total.actualRmb, out.calculateBudget(original, costs, '7').totalRmb);
});
test('comparison uses decimal rounding, recognizes RMB and preserves free delivery and no-change values', () => {
  const source = [{ id: 'P', name: 'Product', quantity: '3', estimatedUnit: '0.035', currency: 'USD' }];
  const costs = { lines: [{ productId: 'P', unitPrice: '0.035', currency: 'USD' }], domestic: [{ id: 'D', supplier: 'Free', amount: '0', currency: 'CNY' }], note: '' };
  assert.equal(out.compareCustomerCosts(source, '0', costs, '7.125').total.differenceRmb, '0.00');
  const rmb = [{ ...source[0], estimatedUnit: '2.5', currency: 'RMB' }];
  const actual = { ...costs, lines: [{ productId: 'P', unitPrice: '2.5', currency: 'CNY' }] };
  assert.equal(out.compareCustomerCosts(rmb, '5', actual, '7').total.differenceRmb, '-35.00');
});
test('missing or unsupported original prices and incomplete actuals never display a misleading zero difference', () => {
  const source = [{ id: 'P', name: 'Product', quantity: '1', estimatedUnit: '5', currency: 'USD' }];
  const costs = { lines: [{ productId: 'P', unitPrice: '6', currency: 'USD' }], domestic: [{ id: 'D', supplier: 'Delivery', amount: '5', currency: 'USD' }], note: '' };
  assert.equal(out.compareCustomerCosts(source, '5', costs, '7').total.differenceRmb, '7.00');
  for (const bad of [{ ...source[0], estimatedUnit: null }, { ...source[0], currency: 'NGN' }])
    assert.throws(() => out.compareCustomerCosts([bad], '5', costs, '7'));
  assert.throws(() => out.compareCustomerCosts(source, '5', { ...costs, lines: [{ ...costs.lines[0], unitPrice: '' }] }, '7'));
});
