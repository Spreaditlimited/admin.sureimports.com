import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import * as policy from "../lib/vehicles/policy.ts";
const require = createRequire(import.meta.url);
const v = {
  id: "330-km",
  name: "Flagship",
  manufacturerRmb: 67383,
  lengthMm: 4050,
  widthMm: 1758,
  heightMm: 1580,
  priceConfirmed: true,
  specificationsConfirmed: true,
  pricingRates: { markupPercent: 10, ngnPerRmb: 230, ngnPerCbm: 600000 },
  optionals: [
    {
      id: "360-camera",
      name: "360° camera",
      currency: "RMB",
      supplierPrice: 5000,
      priceConfirmed: true,
    },
  ],
};
function harness(ids = ["360-camera"]) {
  const invoices = [],
    orders = [];
  let n = 0;
  const tx = {
    $queryRaw: async () => [],
    vehicle_orders: {
      findUniqueOrThrow: async () => ({
        id: "order",
        pidUser: "customer",
        status: "ENQUIRY",
        modelSlug: "wuling-bingo-pro",
        variantId: v.id,
        vehicleName: "Wuling Bingo Pro",
        quantity: 2,
        selectedOptions: ids.map((id) => ({ id, name: "360° camera" })),
      }),
      update: async (x) => orders.push(x),
    },
    vehicle_models: { findUnique: async () => ({ variants: [v] }) },
    invoices: { create: async (x) => invoices.push(x) },
  };
  const mocks = {
    "@/lib/activity/route": { withAdminActivity: (_path, h) => h },
    "@/lib/vehicles/plans": {
      getVehiclePlan: async () => null,
      getPlanSettings: async () => ({}),
    },
    "@/lib/vehicles/installments": {},
    "@/lib/prisma": { prisma: { $transaction: async (fn) => fn(tx) } },
    "@/lib/vehicles/access": {
      vehicleAdmin: async () => ({ pidUser: "admin" }),
    },
    "@/lib/vehicles/data": {
      vehicleRates: async () => ({
        markupPercent: 20,
        ngnPerRmb: 240,
        ngnPerCbm: 500000,
      }),
    },
    "@/lib/vehicles/events": {
      vehicleId: () => String(++n),
      vehicleEvent: async () => {},
    },
    "@/lib/vehicles/http": {
      sameOrigin: () => {},
      inputText: (v) => String(v || ""),
    },
    "@/lib/vehicles/policy": policy,
  };
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(
        new URL("../app/api/vehicles/orders/[id]/route.ts", import.meta.url),
        "utf8",
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2020,
        },
      },
    ).outputText,
    {
      module,
      exports: module.exports,
      require: (id) => mocks[id] || require(id),
      Date,
      Response,
      Error,
      Number,
      JSON,
    },
  );
  return {
    invoices,
    orders,
    post: () =>
      module.exports.POST(
        new Request("https://admin.sureimports.com/api/vehicles/orders/order", {
          method: "POST",
          body: JSON.stringify({
            action: "quote",
            eta: "Confirmed estimated window",
            notes: "Confirmed configuration and availability",
            validityHours: 24,
          }),
        }),
        { params: Promise.resolve({ id: "order" }) },
      ),
  };
}
test("requested extras become separate invoice lines once per vehicle and use server-owned prices", async () => {
  const h = harness();
  const r = await h.post();
  assert.equal(r.status, 200);
  const i = h.invoices[0].data;
  assert.equal(i.grandTotal, 50125128.4);
  const lines = i.items.create;
  assert.equal(lines.length, 3);
  const extra = lines.find((x) => x.description.includes("optional extra"));
  assert.equal(extra.quantity, 2);
  assert.equal(extra.unitPrice, 1265000);
  assert.equal(extra.lineTotal, 2530000);
  assert.equal(
    Math.round(lines.reduce((s, x) => s + x.lineTotal, 0) * 100),
    Math.round(i.grandTotal * 100),
  );
  const snapshot = h.orders[0].data.priceSnapshot;
  assert.equal(snapshot.markup, 1.1);
  assert.equal(snapshot.rates.ngnPerCbm, 600000);
  assert.equal(snapshot.options[0].unitNgn, 1265000);
});
test("an old order with no extras keeps its base invoice total", async () => {
  const h = harness([]);
  assert.equal((await h.post()).status, 200);
  assert.equal(h.invoices[0].data.grandTotal, 47595128.4);
  assert.equal(h.invoices[0].data.items.create.length, 2);
});
test("removed extras stop invoicing instead of disappearing from the quote", async () => {
  const h = harness(["removed"]);
  assert.equal((await h.post()).status, 400);
  assert.equal(h.invoices.length, 0);
  assert.equal(h.orders.length, 0);
});
