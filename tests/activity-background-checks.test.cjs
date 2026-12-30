const { test } = require("node:test");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  ts = require("typescript");
const { AsyncLocalStorage } = require("node:async_hooks");
const { Prisma } = require("@prisma/client");
function load(file, deps = {}) {
  const m = { exports: {} };
  new Function(
    "require",
    "module",
    "exports",
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )((id) => (id in deps ? deps[id] : require(id)), m, m.exports);
  return m.exports;
}
const policy = load("lib/activity/policy.ts");
function assistance({
  expired = false,
  allowed = true,
  auditAvailable = true,
} = {}) {
  const seen = { audits: [], transactions: 0, changes: [] };
  const prisma = {
    procurement_assistance_cases: {
      findMany: async (args) =>
        args.where.expiresAt
          ? expired
            ? [{ pidCase: "case-1", assignedAdminPidUser: "favour" }]
            : []
          : [],
      updateMany: (args) => ({ kind: "cases", args }),
    },
    procurement_assistance_events: {
      findMany: async () => [{ pidCase: "case-1", pidOrder: "order-1" }],
    },
    procurement_assistance_case_orders: { findMany: async () => [] },
    users: { findMany: async () => [] },
    orders: {
      findMany: async () => [],
      updateMany: (args) => ({ kind: "orders", args }),
    },
    $transaction: async (ops) => {
      seen.transactions++;
      return ops.map(() => ({ count: 1 }));
    },
  };
  const route = load("app/api/procurement/assistance/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/prisma": { prisma },
    "@/app/api/_lib/adminAccess": {
      requireAdminServiceAccess: async () =>
        allowed
          ? { ok: true }
          : {
              ok: false,
              response: Response.json({ message: "Denied" }, { status: 403 }),
            },
    },
    "@/lib/activity/route": {
      describeActivity: (value) => seen.changes.push(value),
      withAdminActivity: (route, handler) => async (request) => {
        seen.audits.push(route);
        return auditAvailable
          ? handler(request)
          : Response.json({ message: "Audit unavailable" }, { status: 503 });
      },
    },
  });
  return { route, seen };
}
test("empty assistance polling reads create no activity records or writes", async () => {
  const { route, seen } = assistance();
  for (let i = 0; i < 3; i++)
    assert.equal(
      (
        await route.GET(
          new Request("https://admin.example/api/procurement/assistance"),
        )
      ).status,
      200,
    );
  assert.equal(seen.audits.length, 0);
  assert.equal(seen.transactions, 0);
});
test("expiry remains audited before its transaction and records actual mutation counts", async () => {
  const { route, seen } = assistance({ expired: true });
  assert.equal(
    (
      await route.GET(
        new Request("https://admin.example/api/procurement/assistance"),
      )
    ).status,
    200,
  );
  assert.deepEqual(seen.audits, ["/api/procurement/assistance/expire"]);
  assert.equal(seen.transactions, 1);
  assert.deepEqual(seen.changes[0].caseIds, ["case-1"]);
  assert.equal(seen.changes[0].operations.length, 2);
});
test("denied access and unavailable audit storage block expiry writes", async () => {
  for (const options of [
    { allowed: false, expired: true },
    { auditAvailable: false, expired: true },
  ]) {
    const { route, seen } = assistance(options);
    const response = await route.GET(
      new Request("https://admin.example/api/procurement/assistance"),
    );
    assert.equal(response.status, options.allowed === false ? 403 : 503);
    assert.equal(seen.transactions, 0);
  }
});
function reader() {
  const queries = [];
  const api = load("lib/activity/read.ts", {
    "@prisma/client": { Prisma },
    "./policy": policy,
    "@/lib/prisma": {
      prisma: {
        $queryRaw: async (query) => {
          queries.push(query);
          return query.sql.includes("information_schema")
            ? [
                { name: "admin_activity_requests" },
                { name: "admin_activity_results" },
              ]
            : [];
        },
        admin: { findMany: async () => [] },
      },
    },
  });
  return { api, queries };
}
test("ordinary history hides only the exact background route; explicit inclusion restores it", async () => {
  const { api, queries } = reader();
  await api.readActivity(new URLSearchParams());
  assert.match(queries.at(-1).sql, /NOT \(x.source='Admin action'/);
  assert.match(
    queries.at(-1).sql,
    /COALESCE\(x.route,''\)='\/api\/procurement\/assistance'/,
  );
  await api.readActivity(new URLSearchParams({ background: "1" }));
  assert(!queries.at(-1).sql.includes("NOT (x.source='Admin action'"));
  await api.readActivity(
    new URLSearchParams({ actor: "favour", background: "1" }),
  );
  assert(queries.at(-1).values.includes("favour"));
});
test("concurrent admins are recorded independently from their authenticated session", async () => {
  const actors = new AsyncLocalStorage(),
    begins = [],
    finishes = [];
  const recorder = load("lib/activity/route.ts", {
    "@/app/api/invoicing/_lib/invoicing": {
      requireAdmin: async () => actors.getStore(),
    },
    "./policy": policy,
    "./store": {
      beginActivity: async (actor) => {
        begins.push(actor);
        return "event-" + actor.pidUser;
      },
      finishActivity: async (id) => finishes.push(id),
    },
  });
  const handler = recorder.withAdminActivity(
    "/api/store-sales/devices",
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      return Response.json({ ok: true });
    },
  );
  await Promise.all(
    ["favour", "francis"].map((pidUser) =>
      actors.run(
        {
          pidUser,
          userEmail: pidUser + "@example.invalid",
          userFirstname: pidUser,
        },
        () =>
          handler(
            new Request("https://admin.example/api/store-sales/devices", {
              method: "POST",
            }),
          ),
      ),
    ),
  );
  assert.deepEqual(begins.map((a) => a.pidUser).sort(), ["favour", "francis"]);
  assert.deepEqual(finishes.sort(), ["event-favour", "event-francis"]);
});
