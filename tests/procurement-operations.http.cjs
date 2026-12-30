process.chdir(require("node:path").resolve(__dirname, ".."));
const { createRequire } = require("node:module"),
  req = createRequire(process.cwd() + "/package.json");
req("@next/env").loadEnvConfig(process.cwd(), true);
const assert = require("node:assert/strict"),
  jwt = req("jsonwebtoken"),
  { PrismaClient } = req("@prisma/client");
const u = new URL(process.env.DATABASE_URL);
assert(
  u.hostname === "127.0.0.1" &&
    u.port === "13317" &&
    u.pathname === "/sureimports_cms_preview",
);
const db = new PrismaClient(),
  base = "http://localhost:3025",
  ids = {
    buyer: "LOCAL_BUYER_PREVIEW",
    reviewer: "LOCAL_REVIEWER_PREVIEW",
    warehouse: "LOCAL_WAREHOUSE_PREVIEW",
    funding: "LOCAL_FUNDING_PREVIEW",
    other: "LOCAL_BUYER_SECOND",
  };
async function call(role, path, method = "GET", body) {
  const token = role
    ? jwt.sign({ pidUser: ids[role] || role }, process.env.JWT_SECRET, {
        expiresIn: "10m",
      })
    : "";
  const r = await fetch(base + path, {
    method,
    redirect: "manual",
    headers: {
      ...(token ? { cookie: "token=" + token } : {}),
      origin: base,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: r.status, json, text };
}
const endpoint = "/api/procurement/orders/LOCAL_BUYER_ORDER_2/operations";
const temp = "QA_OPS_HTTP_ADMIN";
(async () => {
  assert.equal((await call(null, endpoint)).status, 401);
  const all = {};
  for (const role of ["buyer", "reviewer", "warehouse", "funding"]) {
    all[role] = await call(role, endpoint);
    assert.equal(all[role].status, 200, all[role].text);
  }
  for (const role of ["buyer", "warehouse", "funding"])
    for (const canary of [
      "private-customer@example.invalid",
      "2348000000022",
      "LOCAL_BUYER_CUSTOMER",
      "PRIVATE CUSTOMER ADDRESS",
      "userEmail",
      "userPhone",
      "shippingAddress",
    ])
      assert(!all[role].text.includes(canary), `${role}: ${canary}`);
  assert.equal(all.warehouse.json.budget, null);
  assert.equal(all.warehouse.json.funding.payments.length, 0);
  assert(!all.warehouse.text.includes("LOCAL_DEMO_ONLY_NO_TRANSFER_2015"));
  assert.equal(all.buyer.json.budget.buyerFeeRmb, "31.25");
  assert.equal(all.buyer.json.budget.domesticRmb, "0.00");
  assert.equal(all.buyer.json.funding.state, "FUNDED");
  assert.equal((await call("other", endpoint)).status, 404);
  for (const role of ["buyer", "warehouse", "funding"])
    for (const path of [
      "/api/search/global?q=private",
      "/api/get-data/order-many?status=pending",
      "/api/get-data/admin",
      "/api/procurement/assistance",
    ])
      assert.equal((await call(role, path)).status, 403, `${role} ${path}`);
  for (const [role, action] of [
    ["buyer", "verify_warehouse"],
    ["reviewer", "verify_warehouse"],
    ["funding", "receive_items"],
    ["warehouse", "approve_costs"],
    ["buyer", "record_funding"],
    ["reviewer", "record_funding"],
  ])
    assert.equal(
      (
        await call(role, endpoint, "POST", {
          action,
          revision: all[role].json.revision,
          confirmed: true,
        })
      ).status,
      403,
      `${role} ${action}`,
    );
  console.log(
    "PASS HTTP: customer data never reaches Buyer/Warehouse/Funding projections; warehouse bank references are excluded; each mutation requires its own assigned role.",
  );
  const warehouseQueue = await call(
    "warehouse",
    "/api/procurement/operations?q=2015",
  );
  assert.equal(warehouseQueue.status, 200);
  assert.equal(warehouseQueue.json.orders.length, 1);
  assert.equal(warehouseQueue.json.orders[0].orderNumber, 2015);
  const [superadmin] =
    await db.$queryRaw`SELECT pidUser FROM admin WHERE userStatus IN ('L1','superadmin') LIMIT 1`;
  assert(superadmin);
  await db.admin.create({
    data: {
      pidUser: temp,
      userEmail: "qa-ops-http@example.invalid",
      userFirstname: "Local",
      userLastname: "Role test",
      userStatus: "L2",
    },
  });
  async function assign(keys) {
    return call(superadmin.pidUser, "/api/crud/admin/permissions", "POST", {
      pidUser: temp,
      serviceKeys: keys,
    });
  }
  assert.equal((await assign(["procurement_warehouse"])).status, 200);
  assert.equal((await call(temp, endpoint)).status, 200);
  assert.equal(
    (await assign(["procurement_warehouse", "procurement"])).status,
    400,
  );
  assert.equal(
    (await assign(["procurement_warehouse", "procurement_buying"])).status,
    400,
  );
  assert.equal((await assign(["procurement_funding"])).status, 200);
  assert.equal((await call(temp, endpoint)).json.roles.canFund, true);
  assert.equal((await call(temp, "/api/search/global?q=private")).status, 403);
  assert.equal(
    (await assign(["procurement", "procurement_funding"])).status,
    200,
  );
  const combined = await call(temp, endpoint);
  assert.equal(combined.json.roles.reviewer, true);
  assert.equal(combined.json.roles.canFund, true);
  assert.equal((await assign([])).status, 200);
  assert.equal((await call(temp, endpoint)).status, 403);
  console.log(
    "PASS HTTP: super admin assigns and saves Warehouse/Funding independently, rejects mixed warehouse/buyer/reviewer access, allows Reviewer+Funding and revokes existing sessions immediately.",
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.admin_permissions.deleteMany({ where: { pidUser: temp } });
    await db.admin.deleteMany({ where: { pidUser: temp } });
    await db.$disconnect();
  });
