import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url),
  ts = require("typescript");
const out = {};
new Function(
  "exports",
  ts.transpileModule(
    readFileSync(
      new URL("../lib/procurement/buyer-policy.ts", import.meta.url),
      "utf8",
    ),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
)(out);
test("Buyer is exclusive; reviewer and super admin keep their own scope", () => {
  assert.equal(out.isBuyerOnly("L2", ["procurement_buying"]), true);
  assert.equal(out.isBuyerOnly("L1", ["procurement_buying"]), false);
  assert.equal(
    out.validProcurementServices(["procurement_buying", "procurement"]),
    false,
  );
  assert.equal(
    out.validProcurementServices(["procurement_buying", "corporate_gifts"]),
    false,
  );
  assert.equal(out.validProcurementServices(["procurement", "refunds"]), true);
  assert.deepEqual(
    out.toggleProcurementService(
      ["procurement", "refunds"],
      "procurement_buying",
    ),
    ["procurement_buying"],
  );
  assert.deepEqual(
    out.toggleProcurementService(["procurement_buying"], "procurement"),
    ["procurement"],
  );
});
test("Buyer route boundary denies legacy customer, payment, export, search and lifecycle endpoints", () => {
  for (const path of [
    "/api/get-data/order-many",
    "/api/get-data/procurement-product-data",
    "/api/search/global",
    "/api/crud/admin/permissions",
    "/api/procurement/cancellation",
    "/dashboard/financials",
    "/dashboard/customer-accounts/customers",
    "/api/procurement/orders/ABC/purchasing/export",
  ])
    assert.equal(out.buyerRequestAllowed(path, "GET"), false, path);
  assert.equal(
    out.buyerRequestAllowed("/api/procurement/orders/ABC/purchasing", "POST"),
    true,
  );
  assert.equal(
    out.buyerRequestAllowed("/api/procurement/orders/ABC/purchasing", "DELETE"),
    false,
  );
  assert.equal(out.buyerRequestAllowed("/api/procurement/buying", "GET"), true);
});
test("Contact-like text in product instructions and internal updates is redacted", () => {
  const value = out.buyerText(
    "Two black, XL. Customer: person@example.com, +234 806 612 8842 or 08066128842. https://wa.me/2348066128842",
  );
  assert.match(value, /Two black, XL/);
  assert(!value.includes("example.com"));
  assert(!value.includes("806"));
  assert(!value.includes("wa.me"));
});
