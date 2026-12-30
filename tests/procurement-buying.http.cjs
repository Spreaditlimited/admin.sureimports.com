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
const db = new PrismaClient();
const base = "http://localhost:3025",
  ids = {
    reviewer: "LOCAL_REVIEWER_PREVIEW",
    buyer: "LOCAL_BUYER_PREVIEW",
    other: "LOCAL_BUYER_SECOND",
  };
async function call(role, path, method = "GET", body) {
  const token = role
    ? jwt.sign({ pidUser: ids[role] }, process.env.JWT_SECRET, {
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
  return { status: r.status, text, json, location: r.headers.get("location") };
}
(async () => {
  for (const path of [
    "/api/procurement/buying",
    "/api/procurement/orders/LOCAL_BUYER_ORDER_0/purchasing",
    "/api/get-data/order-many?status=approved",
  ])
    assert.equal((await call(null, path)).status, 401, path);
  const queue = await call("buyer", "/api/procurement/buying");
  assert.equal(queue.status, 200);
  assert.equal(queue.json.limit, 5);
  const mine = await call("buyer", "/api/procurement/buying?view=mine");
  assert.equal(mine.status, 200);
  assert(mine.json.orders.length >= 2);
  const own = await call(
    "buyer",
    "/api/procurement/orders/LOCAL_BUYER_ORDER_0/purchasing",
  );
  assert.equal(own.status, 200);
  for (const result of [queue, mine, own])
    for (const canary of [
      "private-customer@example.invalid",
      "2348000000022",
      "PRIVATE CUSTOMER ADDRESS",
      "LOCAL_BUYER_CUSTOMER",
      "userEmail",
      "userPhone",
      "shippingAddress",
    ])
      assert(!result.text.includes(canary), canary);
  assert(own.text.includes("[contact hidden]"));
  assert.equal(
    (
      await call(
        "other",
        "/api/procurement/orders/LOCAL_BUYER_ORDER_0/purchasing",
      )
    ).status,
    404,
  );
  for (const id of [6, 7])
    assert.equal(
      (
        await call(
          "buyer",
          `/api/procurement/orders/LOCAL_BUYER_ORDER_${id}/purchasing`,
        )
      ).status,
      404,
    );
  console.log(
    "PASS HTTP: authenticated Buyer projection contains no customer identity, contact or address; other buyers, pending and saved orders are excluded.",
  );
  for (const path of [
    "/api/get-data/order-many?status=pending",
    "/api/get-data/procurement-count",
    "/api/get-data/procurement-product-data?pidOrder=LOCAL_BUYER_ORDER_0",
    "/api/search/global?q=private",
    "/api/get-data/admin",
    "/api/procurement/assistance",
    "/api/crud/admin/permissions?pidUser=LOCAL_BUYER_PREVIEW",
  ])
    assert.equal((await call("buyer", path)).status, 403, path);
  assert.equal(
    (await call("buyer", "/api/status-processing/procurement", "POST", {}))
      .status,
    403,
  );
  assert.equal((await call("buyer", "/dashboard/financials")).status, 307);
  assert.equal((await call("buyer", "/api/admin/profile")).status, 200);
  const reviewerList = await call(
    "reviewer",
    "/api/get-data/order-many?status=approved",
  );
  assert.equal(reviewerList.status, 200);
  assert(reviewerList.text.includes("private-customer@example.invalid"));
  assert(reviewerList.text.includes("orderNumber"));
  console.log(
    "PASS HTTP: legacy direct URLs, global search, customer/admin data and lifecycle mutation denied to Buyer; Reviewer retains full customer/lifecycle data; own profile stays available.",
  );
  const endpoint = "/api/procurement/orders/LOCAL_BUYER_ORDER_4/purchasing";
  const detail = await call("buyer", endpoint);
  const revision = detail.json.purchasing.revision;
  const attempts = await Promise.all([
    call("buyer", endpoint, "POST", { action: "claim", revision }),
    call("other", endpoint, "POST", { action: "claim", revision }),
  ]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
  const refreshed = await call("reviewer", endpoint);
  assert.equal(refreshed.json.purchasing.state, "ACTIVE");
  const release = await call("reviewer", endpoint, "POST", {
    action: "release",
    revision: refreshed.json.purchasing.revision,
    note: "Local HTTP test completed; releasing sample order.",
  });
  assert.equal(release.status, 200);
  const [audit] =
    await db.$queryRaw`SELECT COUNT(*) n FROM admin_activity_requests WHERE route='/api/procurement/orders/[pidOrder]/purchasing' AND actorId IN ('LOCAL_BUYER_PREVIEW','LOCAL_BUYER_SECOND','LOCAL_REVIEWER_PREVIEW')`;
  assert(Number(audit.n) >= 3);
  console.log(
    "PASS HTTP: one winning claim and one conflict through real routes; Reviewer release works; unified activity log records the correct actors.",
  );

  const superadmin = await db.admin.findFirst({
    where: { userStatus: { in: ["L1", "superadmin"] } },
    select: { pidUser: true },
  });
  assert(
    superadmin,
    "The isolated preview must have its existing review super admin.",
  );
  const superToken = jwt.sign(
    { pidUser: superadmin.pidUser },
    process.env.JWT_SECRET,
    { expiresIn: "10m" },
  );
  async function saveBuyer(keys) {
    const r = await fetch(base + "/api/crud/admin/permissions", {
      method: "POST",
      headers: {
        cookie: "token=" + superToken,
        origin: base,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ pidUser: ids.other, serviceKeys: keys }),
    });
    const json = await r.json();
    return { status: r.status, json };
  }
  assert.equal((await saveBuyer(["procurement_buying"])).status, 200);
  assert.equal((await call("other", "/api/procurement/buying")).status, 200);
  assert.equal(
    (await saveBuyer(["procurement_buying", "procurement"])).status,
    400,
  );
  const beforeRevoke = await call("other", endpoint);
  assert.equal(
    (
      await call("other", endpoint, "POST", {
        action: "claim",
        revision: beforeRevoke.json.purchasing.revision,
      })
    ).status,
    200,
  );
  try {
    assert.equal((await saveBuyer([])).status, 200);
    assert.equal((await call("other", "/api/procurement/buying")).status, 403);
    assert.equal(
      (await call("other", "/api/search/global?q=private")).status,
      403,
    );
    assert.equal(
      (await call("other", endpoint, "POST", { action: "claim", revision: 0 }))
        .status,
      403,
    );
    const released = await call("reviewer", endpoint);
    assert.equal(released.json.purchasing.state, "OPEN");
    assert.equal(released.json.purchasing.buyerId, null);
  } finally {
    assert.equal((await saveBuyer(["procurement_buying"])).status, 200);
  }
  console.log(
    "PASS HTTP: super admin assigns/saves Buyer through Manage Admin API; conflicting roles rejected; revocation releases claims and blocks existing sessions immediately.",
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
