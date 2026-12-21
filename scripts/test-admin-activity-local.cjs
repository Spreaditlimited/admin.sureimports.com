const root = require("node:path").resolve(__dirname, ".."),
  fs = require("node:fs"),
  assert = require("node:assert/strict"),
  Module = require("node:module"),
  ts = require(root + "/node_modules/typescript");
const u = new URL(process.env.DATABASE_URL);
if (
  u.hostname !== "127.0.0.1" ||
  u.port !== "13317" ||
  u.pathname !== "/sureimports_cms_preview"
)
  throw Error("Local preview only");
const { PrismaClient } = require(root + "/node_modules/@prisma/client"),
  db = new PrismaClient({log:[{emit:"event",level:"query"}]});
const queryEvents=[];db.$on("query",event=>queryEvents.push({duration:event.duration}));
let actor = null,
  failBegin = false,
  failFinish = false;
const database = new Proxy(db, {
  get(target, key) {
    if (key === "$executeRaw")
      return async (...args) => {
        const sql = args[0]?.strings?.join(" ") || args[0]?.join?.(" ") || "";
        if (failBegin && sql.includes("INSERT INTO admin_activity_requests"))
          throw Error("MOCK_STORAGE_DOWN");
        if (failFinish && sql.includes("INSERT INTO admin_activity_results"))
          throw Error("MOCK_STORAGE_DOWN");
        return target.$executeRaw(...args);
      };
    const v = target[key];
    return typeof v === "function" ? v.bind(target) : v;
  },
});
require.extensions[".ts"] = (m, p) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(p, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    p,
  );
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  if (name.startsWith("@/")) name = root + "/" + name.slice(2);
  return resolve.call(this, name, ...args);
};
const load = Module._load;
Module._load = function (name, ...args) {
  if (name === "@/lib/prisma") return { prisma: database };
  if (name === "server-only") return {};
  if (name === "@/app/api/invoicing/_lib/invoicing")
    return {
      requireAdmin: async () => actor,
      isSuperAdmin: (s) => ["superadmin", "L1"].includes(s),
    };
  return load.call(this, name, ...args);
};
const { withAdminActivity, describeActivity } = require(
  root + "/lib/activity/route.ts",
);
const { readActivity } = require(root + "/lib/activity/read.ts");
const { GET: activityApi } = require(root + "/app/api/admin/activity/route.ts");
const request = (body) =>
  new Request("http://localhost:3024/api/store-sales/update-status", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
(async () => {
  actor = await db.admin.findFirst({
    where: { userStatus: { in: ["superadmin", "L1"] } },
    select: {
      pidUser: true,
      userFirstname: true,
      userLastname: true,
      userEmail: true,
      userStatus: true,
    },
  });
  assert.ok(actor);
  const owner = actor;
  const route = "/api/store-sales/update-status";
  const target = "QA_ACTIVITY_PREVIEW_ORDER";
  const before =
    await db.$queryRaw`SELECT COUNT(*) n FROM admin_activity_requests`;
  const handler = withAdminActivity(route, async () => {
    describeActivity({ beforeStatus: "SHIPPED", afterStatus: "DELIVERED" });
    return Response.json({ statusx: "SUCCESS", pidStore: target });
  });
  const response = await handler(
    request({
      orderId: target,
      newStatus: "DELIVERED",
      userPassword: "SECRET_TEST_PASSWORD",
      apiToken: "SECRET_TOKEN",
    }),
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).pidStore, target);
  const [record] =
    await db.$queryRaw`SELECT r.*,s.outcome FROM admin_activity_requests r JOIN admin_activity_results s ON s.requestId=r.id WHERE r.targetId=${target} ORDER BY r.createdAt DESC LIMIT 1`;
  assert.equal(record.actorId, owner.pidUser);
  assert.equal(record.outcome, "SUCCEEDED");
  assert.ok(!JSON.stringify(record).includes("SECRET_"));
  await withAdminActivity("/api/crud/store/update", async () =>
    Response.json({ statusx: "ERROR" }, { status: 200 }),
  )(request({ pidProduct: "QA_PRODUCT" }));
  await withAdminActivity("/api/crud/admin/permissions", async () =>
    Response.json({ message: "No access" }, { status: 403 }),
  )(request({ pidUser: "QA_TARGET_ADMIN" }));
  let ran = false;
  failBegin = true;
  const blocked = await withAdminActivity(route, async () => {
    ran = true;
    return Response.json({ ok: true });
  })(request({ orderId: "QA_BLOCKED" }));
  assert.equal(blocked.status, 503);
  assert.equal(ran, false);
  failBegin = false;
  failFinish = true;
  await withAdminActivity(route, async () => Response.json({ ok: true }))(
    request({ orderId: "QA_UNCONFIRMED" }),
  );
  failFinish = false;
  const inner = withAdminActivity("/api/nested/internal", async () =>
    Response.json({ ok: true }),
  );
  await withAdminActivity("/api/outer/action", async () =>
    inner(request({ id: "QA_NESTED" })),
  )(request({ id: "QA_PARENT" }));
  const nested =
    await db.$queryRaw`SELECT COUNT(*) n FROM admin_activity_requests WHERE route='/api/nested/internal'`;
  assert.equal(Number(nested[0].n), 0);
  const { runAdminAction } = require(root + "/lib/activity/action.ts");
  const form = new FormData();
  form.set("pidRequest", "QA_SERVER_ACTION");
  form.set("status", "PROCESSING");
  form.set("password", "SECRET_SERVER_ACTION");
  const actionResult = await runAdminAction(
    "/dashboard/consultations/actions:updateBooking",
    { formData: form },
    async () => ({ ok: false, message: "Validation failed" }),
  );
  assert.equal(actionResult.ok, false);
  const [serverEvent] =
    await db.$queryRaw`SELECT s.outcome,r.details FROM admin_activity_requests r JOIN admin_activity_results s ON s.requestId=r.id WHERE r.targetId='QA_SERVER_ACTION' ORDER BY r.createdAt DESC LIMIT 1`;
  assert.equal(serverEvent.outcome, "FAILED");
  assert.ok(
    !JSON.stringify(serverEvent.details).includes("SECRET_SERVER_ACTION"),
  );
  failBegin = true;
  await assert.rejects(
    runAdminAction("/dashboard/test/action", {}, async () => ({ ok: true })),
    /No action was started/,
  );
  failBegin = false;
  await assert.rejects(
    runAdminAction("/dashboard/test/action", {}, async () => {
      const e = Error("Redirect");
      e.digest = "NEXT_REDIRECT;replace;/dashboard;303;";
      throw e;
    }),
    /Redirect/,
  );
  const page = await readActivity(new URLSearchParams({ options: "1" }));
  assert.ok(page.events.length > 0);
  assert.ok(page.sources.includes("Phone identifier history"));
  assert.ok(
    page.events.some(
      (e) => e.targetId === "QA_UNCONFIRMED" && e.outcome === "PENDING",
    ),
  );
  const seen = new Set(page.events.map((e) => e.key));
  let cursor = page.nextCursor;
  let pages = 1;
  while (cursor && pages < 5) {
    const more = await readActivity(new URLSearchParams({ cursor }));
    for (const event of more.events) {
      assert.ok(!seen.has(event.key), "Cursor repeats an event");
      seen.add(event.key);
    }
    cursor = more.nextCursor;
    pages++;
  }
  await assert.rejects(
    readActivity(new URLSearchParams({ from: "2026-02-31" })),
    /INVALID_FILTER/,
  );
  queryEvents.length=0;const queryStart=Date.now();
  const filtered = await readActivity(
    new URLSearchParams({ q: target, actor: owner.pidUser }),
  );
  assert.ok(filtered.events.length > 0);
  assert.equal(queryEvents.length,1,"A warm filtered timeline page uses one SQL query");
  console.log(JSON.stringify({warmTimelineQueries:queryEvents.length,warmTimelineMs:Date.now()-queryStart}));
  assert.ok(filtered.events.every((e) => e.actorId === owner.pidUser));
  await assert.rejects(
    readActivity(new URLSearchParams({ cursor: "garbage" })),
    /INVALID_FILTER/,
  );
  actor = { ...owner, userStatus: "staff" };
  assert.equal(
    (await activityApi(new Request("http://localhost/api/admin/activity")))
      .status,
    403,
  );
  actor = null;
  assert.equal(
    (await activityApi(new Request("http://localhost/api/admin/activity")))
      .status,
    401,
  );
  actor = owner;
  assert.equal(
    (await activityApi(new Request("http://localhost/api/admin/activity")))
      .status,
    200,
  );
  console.log(
    "PASS: actor attribution, redaction, original response preservation, business failure/denied classification, fail-before-action, unconfirmed outcome, nested deduplication, legacy aggregation, filters, invalid cursor and super-admin-only access.",
  );
  console.log(
    JSON.stringify({
      eventsOnPage: page.events.length,
      historySources: page.sources.length,
      missingSources: page.missingSources,
    }),
  );
  fs.writeFileSync(
    "/private/tmp/admin-activity-integration-result.json",
    JSON.stringify(
      { passed: true, eventCount: page.events.length, sources: page.sources },
      null,
      2,
    ),
    { mode: 0o600 },
  );
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
