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
