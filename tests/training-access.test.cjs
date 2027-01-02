const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  ts = require("typescript");
function load(file, modules = {}) {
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
  )(
    (name) => {
      if (name in modules) return modules[name];
      throw Error("Unexpected dependency " + name);
    },
    m,
    m.exports,
  );
  return m.exports;
}
const access = load("lib/accessControl.ts");
test("Training remains registered independently and preserves the existing super-admin restriction", () => {
  assert(access.ADMIN_SERVICE_OPTIONS.some((s) => s.key === "training"));
  assert.equal(
    access.getRequiredServiceForPath("/dashboard/training"),
    "training",
  );
  assert.equal(access.getFirstAllowedDashboardRoute("L2", ["training"]), null);
  assert(access.hasServiceAccess("training", "superadmin", []));
  assert.equal(access.hasServiceAccess("training", "L2", ["training"]), false);
  assert.equal(access.hasServiceAccess("training", "L2", []), false);
  assert.equal(
    access.hasServiceAccess("training", "L2", ["consultations"]),
    false,
  );
});
test("Training action rejects read-only and revoked admins before accessing data", async () => {
  for (const granted of [false]) {
    let mutations = 0;
    const actions = load("app/(dashboard)/dashboard/training/actions.ts", {
      "node:crypto": require("node:crypto"),
      "next/cache": { revalidatePath() {} },
      "@/lib/trainingAccess": { trainingAccess: async () => ({ ok: granted }) },
      "@/lib/activity/action": {
        runAdminAction: async (_route, _input, work) => work(),
      },
      "@/lib/prisma": {
        prisma: {
          $transaction: async () => {
            mutations++;
          },
        },
      },
    });
    const form = new FormData();
    form.set("action", "open");
    await assert.rejects(() => actions.trainingAction(form), /permission/);
    assert.equal(mutations, 0);
  }
});
test("Training read access may come from view or edit, without granting mutation rights", async () => {
  for (const grants of [new Set(["view"]), new Set(["edit"]), new Set()]) {
    const helper = load("lib/trainingAccess.ts", {
      "@/app/api/_lib/adminAccess": {
        requireAdminServiceAccess: async (key, action) => ({
          ok: key === "training" && grants.has(action),
        }),
      },
    });
    assert.equal((await helper.trainingAccess()).ok, grants.size > 0);
    assert.equal((await helper.trainingAccess(true)).ok, grants.has("edit"));
  }
});
