import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as policy from "../lib/vehicles/policy.ts";
function harness(allowed = true) {
  const writes = [];
  const mocks = {
    "@/lib/activity/route": { withAdminActivity: (_path, fn) => fn },
    "@/lib/prisma": {
      prisma: {
        exchange_rate: {
          update: async (x) => {
            writes.push(x);
            return x;
          },
        },
      },
    },
    "@/lib/vehicles/access": {
      vehicleAdmin: async () => (allowed ? { pidUser: "test" } : null),
    },
    "@/lib/vehicles/http": { sameOrigin: () => {} },
    "@/lib/vehicles/policy": policy,
  };
  const module = { exports: {} };
  const code = ts.transpileModule(
    fs.readFileSync(
      new URL("../app/api/vehicles/settings/route.ts", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    },
  ).outputText;
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: (id) => mocks[id],
    Response,
    Error,
    Number,
  });
  return {
    writes,
    post: (body) =>
      module.exports.POST(
        new Request("https://admin.sureimports.com/api/vehicles/settings", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      ),
  };
}
const body = {
  markupPercent: 10,
  electricNgnPerCbm: 800000,
  conventionalNgnPerCbm: 500000,
};
test("saves vehicle rates and markup without modifying FX or procurement shipping", async () => {
  const h = harness();
  assert.equal(
    (await h.post({ ...body, quotationSeaRateNgnPerCbm: 1 })).status,
    200,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(h.writes[0])), {
    where: { id: 1 },
    data: {
      vehicleMarkupPercent: 10,
      vehicleElectricSeaRateNgnPerCbm: 800000,
      vehicleConventionalSeaRateNgnPerCbm: 500000,
    },
  });
});
test("revoked pricing access cannot save rates", async () => {
  const h = harness(false);
  assert.equal((await h.post(body)).status, 403);
  assert.equal(h.writes.length, 0);
});
test("invalid or incomplete rates never reach persistence", async () => {
  for (const patch of [
    { electricNgnPerCbm: 0 },
    { conventionalNgnPerCbm: -1 },
    { electricNgnPerCbm: "800000" },
    { electricNgnPerCbm: 800000.001 },
    { markupPercent: -1 },
  ]) {
    const h = harness();
    assert.equal((await h.post({ ...body, ...patch })).status, 400);
    assert.equal(h.writes.length, 0);
  }
});
