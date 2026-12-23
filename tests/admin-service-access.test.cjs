const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript");
const root = path.resolve(__dirname, "..");
function load(relative, modules = {}) {
  const m = { exports: {} };
  const text = fs.readFileSync(path.join(root, relative), "utf8");
  const code = ts.transpileModule(text, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  new Function("require", "module", "exports", code)(
    (id) => {
      if (id in modules) return modules[id];
      throw Error("Unexpected import " + id);
    },
    m,
    m.exports,
  );
  return m.exports;
}
const access = load("lib/accessControl.ts");
test("each registered service is assignable and has a working initial route", () => {
  const keys = access.ADMIN_SERVICES.map((s) => s.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(access.ALL_SERVICE_KEYS, keys);
  assert.deepEqual(
    access.ADMIN_SERVICE_OPTIONS.map((s) => s.key),
    keys,
  );
  for (const s of access.ADMIN_SERVICES) {
    assert(s.label.trim());
    assert(s.defaultRoute.startsWith("/dashboard"));
    assert.equal(
      access.getFirstAllowedDashboardRoute("L2", [s.key]),
      s.defaultRoute,
    );
    assert(access.hasServiceAccess(s.key, "L2", [s.key]));
    assert(access.hasServiceAccess(s.key, "superadmin", []));
  }
});
test("Deliveries is independent from Shipping Only and revocation removes workspace access", () => {
  const route = "/dashboard/shipping-only/deliveries";
  assert.equal(access.getRequiredServiceForPath(route), "deliveries");
  assert.equal(
    access.getRequiredServiceForPath(route + "/anything"),
    "deliveries",
  );
  assert.equal(
    access.getRequiredServiceForPath("/dashboard/shipping-only?status=paid"),
    "shipping_only",
  );
  assert.equal(
    access.getFirstAllowedDashboardRoute("L2", ["deliveries"]),
    route,
  );
  assert(!access.hasServiceAccess("deliveries", "L2", ["shipping_only"]));
  assert(!access.hasServiceAccess("shipping_only", "L2", ["deliveries"]));
  assert(!access.hasServiceAccess("deliveries", "L2", []));
  assert(!access.hasServiceAccess("dashboard", "L2", ["deliveries"]));
});
test("server service guards cannot introduce unregistered literal service keys", () => {
  const keys = new Set(access.ALL_SERVICE_KEYS);
  function walk(dir) {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((d) =>
        d.isDirectory()
          ? walk(path.join(dir, d.name))
          : [path.join(dir, d.name)],
      );
  }
  for (const file of walk(path.join(root, "app"))
    .concat(walk(path.join(root, "lib")))
    .filter((f) => /\.tsx?$/.test(f))) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(
      /requireAdminServiceAccess\(\s*['"]([^'"]+)['"]/g,
    ))
      assert(keys.has(match[1]), path.relative(root, file) + ": " + match[1]);
  }
});
function dependencies(allowed, db = {}, store = {}) {
  db = {$queryRaw:async()=>[],...db};db.$transaction ??= async fn=>fn(db);
  return {
    "@/lib/prisma": { prisma: db },
    "@/app/api/_lib/adminAccess": {
      requireAdminServiceAccess: async (key, action) =>
        allowed.has(key + ":" + action)
          ? { ok: true, admin: { pidUser: "QA_ADMIN" } }
          : {
              ok: false,
              response: Response.json(
                { message: "Forbidden" },
                { status: 403 },
              ),
            },
    },
    "@/lib/activity/route": {
      withAdminActivity: (_route, fn) => fn,
      describeActivity: () => {},
    },
    "@/lib/fez/linked-orders": {
      deliverySourceService: (type) =>
        ({
          SHIPPING_ONLY: "shipping_only",
          PROCUREMENT: "procurement",
          STORE: "store_mgt",
        })[type] || "unsupported",
    },
    "@/lib/fez/shop-store": { shopDeliveryStore: () => store },
    "@/lib/fez/shop-policy": { ShopDeliveryError: class extends Error {} },
    "@/lib/fez/http": { kickFezJob: () => {} },
    "@/lib/fez/quote-guard": {lockDeliveryAdmin:async()=>{}},
    "next/server": { after: () => {} },
    "node:crypto": require("node:crypto"),
    "@prisma/client": {
      Prisma: {
        sql: (strings, ...values) => ({ strings, values }),
        join: (x) => x,
      },
    },
  };
}
test("a shipping-only grant cannot read or create standalone deliveries", async () => {
  const route = load(
    "app/api/deliveries/route.ts",
    dependencies(new Set(["shipping_only:view", "shipping_only:edit"])),
  );
  assert.equal((await route.GET()).status, 403);
  assert.equal(
    (
      await route.POST(
        new Request("http://local/api/deliveries", { method: "POST" }),
      )
    ).status,
    403,
  );
});
test("delivery-only grant opens direct drafts but not linked order searches", async () => {
  let inserted = false;
  const deps = dependencies(new Set(["deliveries:view", "deliveries:edit"]), {
    $executeRaw: async () => {
      inserted = true;
    },
  });
  const route = load("app/api/deliveries/route.ts", deps);
  const prior = process.env.FEZ_DELIVERIES_ENABLED;
  process.env.FEZ_DELIVERIES_ENABLED = "1";
  try {
    const response = await route.POST(
      new Request("http://local/api/deliveries", {
        method: "POST",
        headers: { origin: "http://local" },
        body: JSON.stringify({ sourceType: "DIRECT" }),
      }),
    );
    assert.equal(response.status, 200);
    assert(inserted);
    const picker = load("app/api/deliveries/orders/route.ts", deps);
    assert.equal(
      (
        await picker.GET(
          new Request(
            "http://local/api/deliveries/orders?type=PROCUREMENT&q=phone",
          ),
        )
      ).status,
      403,
    );
  } finally {
    if (prior === undefined) delete process.env.FEZ_DELIVERIES_ENABLED;
    else process.env.FEZ_DELIVERIES_ENABLED = prior;
  }
});
test("linked order picker needs both Deliveries and source permissions", async () => {
  for (const allowed of [
    new Set(["procurement:view"]),
    new Set(["deliveries:view"]),
  ]) {
    const route = load(
      "app/api/deliveries/orders/route.ts",
      dependencies(allowed),
    );
    assert.equal(
      (
        await route.GET(
          new Request(
            "http://local/api/deliveries/orders?type=PROCUREMENT&q=phone",
          ),
        )
      ).status,
      403,
    );
  }
  const route = load(
    "app/api/deliveries/orders/route.ts",
    dependencies(new Set(["deliveries:view", "procurement:view"]), {
      $queryRaw: async () => [],
    }),
  );
  assert.equal(
    (
      await route.GET(
        new Request(
          "http://local/api/deliveries/orders?type=PROCUREMENT&q=phone",
        ),
      )
    ).status,
    200,
  );
});
test("general delivery reads respect source permissions and delegated charge approval", async () => {
  const allowed = new Set(["deliveries:view", "deliveries:edit"]);
  const route = load(
    "app/api/deliveries/request/route.ts",
    dependencies(
      allowed,
      { $queryRaw: async () => [{ sourceType: null }] },
      { read: async () => ({ orderId: "DELIVERY-QA" }) },
    ),
  );
  const r = await route.GET(
    new Request("http://local/api/deliveries/request?orderId=DELIVERY-QA"),
  );
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.equal(data.canEdit, true);
  assert.equal(data.canBook, true);
  const linked = load(
    "app/api/deliveries/request/route.ts",
    dependencies(allowed, {
      $queryRaw: async () => [{ sourceType: "PROCUREMENT" }],
    }),
  );
  assert.equal(
    (
      await linked.GET(
        new Request("http://local/api/deliveries/request?orderId=DELIVERY-QA"),
      )
    ).status,
    403,
  );
});
test("read-only and revoked Deliveries access cannot change delivery details", async () => {
  for (const allowed of [new Set(["deliveries:view"]), new Set()]) {
    const route = load(
      "app/api/deliveries/request/route.ts",
      dependencies(allowed),
    );
    const r = await route.POST(
      new Request("http://local/api/deliveries/request", {
        method: "POST",
        headers: { origin: "http://local" },
        body: JSON.stringify({ orderId: "DELIVERY-QA", action: "save" }),
      }),
    );
    assert.equal(r.status, 403);
  }
});

test('Partner Platform is assignable, independent and revoked with its own permission',()=>{
 assert.equal(access.getRequiredServiceForPath('/dashboard/partners'),'partner_platform');
 assert.equal(access.isSuperAdminOnlyPath('/dashboard/partners'),false);
 assert.equal(access.getFirstAllowedDashboardRoute('L2',['partner_platform']),'/dashboard/partners');
 assert.equal(access.hasServiceAccess('partner_platform','L2',[]),false);
 assert.equal(access.hasServiceAccess('partner_platform','L2',['customer_accounts']),false);
});
test('Partner API configuration denies missing grants and preserves read-only access',async()=>{
 let calls=[];const perms=new Set();const modules={...dependencies(perms),'zod':require('zod'),'@/lib/partner-core/client':{partnerCore:async(op,actor,input)=>{calls.push({op,actor,input});return op==='accounts'||op==='plans'?[]:{id:'plan',revision:1}}}};
 const route=load('app/api/partner-core/route.ts',modules);
 assert.equal((await route.GET()).status,403);
 perms.add('partner_platform:view');assert.equal((await route.GET()).status,200);assert.equal(calls.length,2);
 const request=(operation)=>new Request('https://admin.sureimports.com/api/partner-core',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://admin.sureimports.com',Host:'admin.sureimports.com'},body:JSON.stringify({operation,input:{}})});
 assert.equal((await route.POST(request('publish-plan'))).status,403);
 perms.add('partner_platform:edit');assert.equal((await route.POST(request('publish-plan'))).status,200);
 assert.equal(calls.at(-1).actor,'QA_ADMIN');perms.delete('partner_platform:edit');assert.equal((await route.POST(request('update-account'))).status,403);
});
