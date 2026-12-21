const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  util = require("node:util");
const root = path.resolve(__dirname, "..");
const env = util.parseEnv(
  fs.readFileSync(root + "/.env.development.local", "utf8"),
);
Object.assign(process.env, env);
const url = new URL(env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "13317");
assert.equal(url.pathname, "/sureimports_cms_preview");
const { PrismaClient } = require(root + "/node_modules/@prisma/client"),
  jwt = require(root + "/node_modules/jsonwebtoken"),
  db = new PrismaClient();
const ids = [
    "QA_SERVICE_SUPER",
    "QA_SERVICE_OPERATOR",
    "QA_SERVICE_SHIPPING",
    "QA_SERVICE_DENIED",
  ],
  base = "http://localhost:3024";
const token = (id) =>
  jwt.sign({ pidUser: id }, env.JWT_SECRET, { expiresIn: "20m" });
async function request(id, route, init = {}) {
  const r = await fetch(base + route, {
    ...init,
    headers: {
      cookie: "token=" + token(id),
      origin: base,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(45000),
  });
  let data;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  return { status: r.status, data };
}
async function clean() {
  await db.admin.deleteMany({ where: { pidUser: { in: ids } } });
}
(async () => {
  if (process.argv.includes("--cleanup")) {
    await clean();
    console.log("Removed only synthetic permission preview admins.");
    return;
  }
  await clean();
  for (const [i, id] of ids.entries())
    await db.admin.create({
      data: {
        pidUser: id,
        userFirstname: i === 1 ? "Local permission preview" : "Permission QA",
        userLastname: id.split("_").pop(),
        userEmail: id.toLowerCase() + "@example.invalid",
        userStatus: i === 0 ? "L1" : "L2",
        userPassword: null,
      },
    });
  await db.admin_permissions.createMany({
    data: [
      {
        pidPermission: "QA_SERVICE_SHIPPING_RIGHT",
        pidUser: ids[2],
        serviceKey: "shipping_only",
        canView: true,
        canEdit: false,
      },
      {
        pidPermission: "QA_SERVICE_DENIED_SHIPPING",
        pidUser: ids[3],
        serviceKey: "shipping_only",
        canView: true,
        canEdit: true,
      },
      {
        pidPermission: "QA_SERVICE_DENIED_EXPLICIT",
        pidUser: ids[3],
        serviceKey: "deliveries",
        canView: false,
        canEdit: false,
      },
    ],
  });
  const sql = fs.readFileSync(
    path.join(
      root,
      "prisma/migrations/20261221213000_deliveries_admin_permission/migration.sql",
    ),
    "utf8",
  );
  await db.$executeRawUnsafe(sql);
  const inherited = await db.admin_permissions.findUnique({
    where: {
      pidUser_serviceKey: { pidUser: ids[2], serviceKey: "deliveries" },
    },
  });
  assert(inherited.canView);
  assert(!inherited.canEdit);
  const denied = await db.admin_permissions.findUnique({
    where: {
      pidUser_serviceKey: { pidUser: ids[3], serviceKey: "deliveries" },
    },
  });
  assert(!denied.canView && !denied.canEdit);
  await db.$executeRawUnsafe(sql);
  assert.deepEqual(
    await db.admin_permissions.findUnique({
      where: {
        pidUser_serviceKey: { pidUser: ids[3], serviceKey: "deliveries" },
      },
    }),
    denied,
  );
  assert.equal((await request(ids[1], "/api/deliveries")).status, 403);
  const save = await request(ids[0], "/api/crud/admin/permissions", {
    method: "POST",
    body: JSON.stringify({ pidUser: ids[1], serviceKeys: ["deliveries"] }),
  });
  assert.equal(save.status, 200);
  assert.equal(save.data.statusx, "SUCCESS");
  const saved = await request(
    ids[0],
    "/api/crud/admin/permissions?pidUser=" + ids[1],
  );
  assert(
    saved.data.permissions.some(
      (p) => p.serviceKey === "deliveries" && p.canView && p.canEdit,
    ),
  );
  const listing = await request(ids[1], "/api/deliveries");
  assert.equal(listing.status, 200);
  assert.equal(listing.data.canCreate, true);
  assert.equal(
    (await request(ids[1], "/api/deliveries/orders?type=PROCUREMENT&q=phone"))
      .status,
    403,
  );
  assert.equal(
    (
      await request(ids[1], "/api/crud/admin/permissions", {
        method: "POST",
        body: JSON.stringify({ pidUser: ids[1], serviceKeys: ["dashboard"] }),
      })
    ).status,
    403,
  );
  const revoke = await request(ids[0], "/api/crud/admin/permissions", {
    method: "POST",
    body: JSON.stringify({ pidUser: ids[1], serviceKeys: [] }),
  });
  assert.equal(revoke.data.statusx, "SUCCESS");
  assert.equal((await request(ids[1], "/api/deliveries")).status, 403);
  console.log(
    JSON.stringify({
      assignmentPersisted: true,
      revocationEnforced: true,
      selfEscalationDenied: true,
      linkedOrderIsolationPassed: true,
      viewOnlyMigrationPreserved: true,
      explicitRevocationPreserved: true,
      repeatMigrationSafe: true,
      realBookings: 0,
      productionChanges: 0,
    }),
  );
  if (!process.argv.includes("--keep-visual")) await clean();
  else
    console.log(
      "Synthetic disabled-login admins retained temporarily for visual checks.",
    );
})()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
    return clean();
  })
  .finally(() => db.$disconnect());
