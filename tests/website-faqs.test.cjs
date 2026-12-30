const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  ts = require("typescript");
const root = path.resolve(__dirname, "..");
function load(file, deps = {}) {
  const exports = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(exports, (id) => {
    if (id in deps) return deps[id];
    throw Error(id);
  });
  return exports;
}
const access = load("lib/accessControl.ts"),
  policy = load("lib/faqs/policy.ts"),
  store = load("lib/faqs/store.ts", { "./policy": policy });
function routeSetup(permissions = ["view", "edit"]) {
  const calls = [];
  const data = {
    draft: { title: "FAQs", intro: "Answers", sections: [] },
    revision: 1,
  };
  const route = load("app/api/website-faqs/route.ts", {
    "@/app/api/_lib/adminAccess": {
      requireAdminServiceAccess: async (service, action) => {
        assert.equal(service, "website_faqs");
        return permissions.includes(action)
          ? { ok: true, admin: { pidUser: "EDITOR" } }
          : {
              ok: false,
              response: Response.json(
                { message: "Forbidden" },
                { status: 403 },
              ),
            };
      },
    },
    "@/lib/prisma": { prisma: {} },
    "@/lib/activity/route": {
      withAdminActivity: (_, fn) => fn,
      describeActivity: () => {},
    },
    "@/lib/faqs/store": {
      ...store,
      faqStore: () => ({
        read: async () => data,
        save: async (...args) => {
          calls.push(args);
          return data;
        },
      }),
    },
    "@/lib/faqs/policy": policy,
  });
  return { ...route, calls };
}
function request(body, origin = "https://admin.sureimports.com") {
  return new Request("https://admin.sureimports.com/api/website-faqs", {
    method: "PUT",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
test("FAQ service is independently assignable and both admin forms use the shared service list", () => {
  assert.ok(
    access.ADMIN_SERVICES.some(
      (s) =>
        s.key === "website_faqs" &&
        s.defaultRoute === "/dashboard/website-faqs",
    ),
  );
  assert.equal(
    access.getRequiredServiceForPath("/dashboard/website-faqs"),
    "website_faqs",
  );
  assert.equal(
    access.hasServiceAccess("website_faqs", "L2", ["blog_management"]),
    false,
  );
  for (const f of [
    "app/(dashboard)/dashboard/admin/add/components/AdminForm.tsx",
    "app/(dashboard)/dashboard/admin/view/components/AdminTable.tsx",
  ])
    assert.match(
      fs.readFileSync(path.join(root, f), "utf8"),
      /SERVICE_OPTIONS = ADMIN_SERVICE_OPTIONS/,
    );
});
test("super admin can grant, persist and revoke FAQ access through the existing permission-saving endpoint", async () => {
  let actor = "OWNER",
    grants = [];
  const db = {
    admin: {
      findUnique: async ({ where }) => ({
        pidUser: where.pidUser,
        userStatus: where.pidUser === "OWNER" ? "L1" : "L2",
      }),
    },
    admin_permissions: {
      findFirst: async (args) =>
        grants.find(
          (p) =>
            p.pidUser === args.where.pidUser &&
            args.where.serviceKey.in.includes(p.serviceKey),
        ) || null,
      deleteMany: async () => {
        grants = [];
      },
      createMany: async ({ data }) => {
        grants = data;
      },
    },
    $transaction: (fn) => fn(db),
  };
  const auth = load("app/api/_lib/adminAccess.ts", {
    "next/headers": {
      cookies: async () => ({ get: () => ({ value: "TEST_TOKEN" }) }),
    },
    "next/server": { NextResponse: Response },
    "@/lib/jwt": { verifyToken: () => ({ pidUser: actor }) },
    "@/lib/prisma": { prisma: db },
  });
  const endpoint = load("app/api/crud/admin/permissions/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/prisma": { prisma: db },
    "@/lib/accessControl": access,
    "@/app/api/_lib/adminAccess": auth,
    "@/lib/activity/route": { withAdminActivity: (_, fn) => fn },
  });
  async function assign(serviceKeys) {
    return endpoint.POST(
      new Request("https://admin.sureimports.com/api/crud/admin/permissions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pidUser: "SUBJECT", serviceKeys }),
      }),
    );
  }
  assert.equal(
    (await auth.requireAdminServiceAccess("website_faqs", "edit")).ok,
    true,
  );
  assert.equal((await assign(["procurement", "website_faqs"])).status, 200);
  assert.equal(grants.length, 2);
  actor = "SUBJECT";
  assert.equal(
    (await auth.requireAdminServiceAccess("website_faqs", "view")).ok,
    true,
  );
  assert.equal(
    (await auth.requireAdminServiceAccess("website_faqs", "edit")).ok,
    true,
  );
  actor = "OWNER";
  assert.equal((await assign(["procurement"])).status, 200);
  actor = "SUBJECT";
  assert.equal(
    (await auth.requireAdminServiceAccess("website_faqs", "view")).response
      .status,
    403,
  );
  assert.equal(
    (await auth.requireAdminServiceAccess("website_faqs", "edit")).response
      .status,
    403,
  );
  assert.equal(
    (await auth.requireAdminServiceAccess("procurement", "view")).ok,
    true,
  );
});
test("read and edit permissions are enforced before content access or writes", async () => {
  const denied = routeSetup([]);
  assert.equal((await denied.GET()).status, 403);
  assert.equal((await denied.PUT(request({}))).status, 403);
  assert.equal(denied.calls.length, 0);
  const read = routeSetup(["view"]);
  const result = await (await read.GET()).json();
  assert.equal(result.canEdit, false);
  assert.equal((await read.PUT(request({}))).status, 403);
  assert.equal(read.calls.length, 0);
});
test("cross-origin and oversized saves cannot reach the FAQ store", async () => {
  const route = routeSetup();
  assert.equal((await route.PUT(request({}, "https://evil.com"))).status, 403);
  assert.equal(
    (await route.PUT(request({ document: "x".repeat(350001) }))).status,
    413,
  );
  assert.equal(route.calls.length, 0);
  const ok = await route.PUT(
    request({ document: { title: "Test" }, revision: 2, action: "save" }),
  );
  assert.equal(ok.status, 200);
  assert.equal(route.calls[0][3], "EDITOR");
});
test("published content remains separate, revision conflicts return 409, and the mutation joins the activity log", async () => {
  const source = fs.readFileSync(
    path.join(root, "app/api/website-faqs/route.ts"),
    "utf8",
  );
  assert.match(
    source,
    /withAdminActivity\(\s*["']\/api\/website-faqs["'],\s*activityPUT\s*,?\s*\)/,
  );
  assert.match(source, /describeActivity/);
  const route = load("app/api/website-faqs/route.ts", {
    "@/app/api/_lib/adminAccess": {
      requireAdminServiceAccess: async () => ({
        ok: true,
        admin: { pidUser: "EDITOR" },
      }),
    },
    "@/lib/prisma": { prisma: {} },
    "@/lib/activity/route": {
      withAdminActivity: (_, fn) => fn,
      describeActivity: () => {},
    },
    "@/lib/faqs/store": {
      ...store,
      faqStore: () => ({
        save: async () => {
          throw new store.FaqConflict();
        },
      }),
    },
    "@/lib/faqs/policy": policy,
  });
  assert.equal(
    (await route.PUT(request({ document: {}, revision: 0, action: "publish" })))
      .status,
    409,
  );
});

test('FAQ actions appear in the website-content activity category with a clear label',()=>{const policy=load('lib/activity/policy.ts');assert.equal(policy.activityModule('/api/website-faqs'),'content');assert.equal(policy.activityLabel('/api/website-faqs','PUT'),'Update website FAQs');});
