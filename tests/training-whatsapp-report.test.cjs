const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  ts = require("typescript");
const { Prisma } = require("@prisma/client");
const m = { exports: {} };
new Function(
  "require",
  "module",
  "exports",
  ts.transpileModule(fs.readFileSync("lib/trainingWhatsAppReport.ts", "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
)(require, m, m.exports);
const policy = m.exports;
test("status URLs preserve registration date and search without accepting arbitrary status input", () => {
  const params = {
    period: "custom",
    start: "2027-01-01",
    end: "2027-01-02",
    q: "A & B",
  };
  const u = new URL(
    policy.whatsappReportHref(params, "read"),
    "https://example.invalid",
  );
  assert.equal(u.searchParams.get("q"), "A & B");
  assert.equal(u.searchParams.get("period"), "custom");
  assert.equal(u.searchParams.get("start"), params.start);
  assert.equal(u.searchParams.get("end"), params.end);
  assert.equal(u.searchParams.get("whatsapp"), "read");
  assert.equal(u.hash, "#training-whatsapp");
  assert.equal(policy.whatsappReportSegment("read' OR 1=1").key, "all");
  assert.equal(policy.whatsappReportSegment("read' OR 1=1").where.sql, "1=1");
  assert(
    !new URL(
      policy.whatsappReportHref(params, "all"),
      "https://example.invalid",
    ).searchParams.has("whatsapp"),
  );
});
test("report applies the selected status before its bounded list and preserves keyboard-accessible scrolling", () => {
  const source = fs.readFileSync(
    "app/(dashboard)/dashboard/training/TrainingWhatsAppReport.tsx",
    "utf8",
  );
  assert.match(source, /AND \$\{segment\.where\} ORDER BY [^`]+ LIMIT 50/);
  assert.match(source, /aria-label="Training WhatsApp message history"/);
  assert.match(source, /tabIndex=\{0\}/);
  assert.match(source, /max-h-\[32rem\][^"\n]+overflow-y-auto/);
  assert.match(source, /prefetch=\{false\}/);
});
if (process.env.RUN_LOCAL_SQL === "1")
  test("real SQL separates read, delivered, awaiting receipt, scheduled and attention states", async () => {
    const { parseEnv } = require("node:util");
    const env = parseEnv(
      fs.readFileSync(
        "/Users/tochukwunkwocha/projects/sureimports.com/.local/database-review-backup/main-1798658152738.env",
        "utf8",
      ),
    );
    process.env.GROUP_BUY_TEST_DATABASE_URL = env.DATABASE_URL;
    require("/Users/tochukwunkwocha/projects/sureimports.com/scripts/group-buy/local-db.cjs");
    const { PrismaClient } = require("@prisma/client"),
      db = new PrismaClient();
    const cases = [
      {
        status: "PENDING",
        delivered: 0,
        wasRead: 0,
        failed: 0,
        replied: 0,
        expect: ["all", "scheduled"],
      },
      {
        status: "SENT",
        delivered: 0,
        wasRead: 0,
        failed: 0,
        replied: 0,
        expect: ["all", "sent"],
      },
      {
        status: "SENT",
        delivered: 1,
        wasRead: 0,
        failed: 0,
        replied: 0,
        expect: ["all", "delivered"],
      },
      {
        status: "SENT",
        delivered: 1,
        wasRead: 1,
        failed: 0,
        replied: 0,
        expect: ["all", "read"],
      },
      {
        status: "SENT",
        delivered: 0,
        wasRead: 1,
        failed: 0,
        replied: 0,
        expect: ["all", "read"],
      },
      {
        status: "SENT",
        delivered: 0,
        wasRead: 0,
        failed: 1,
        replied: 0,
        expect: ["all", "attention"],
      },
      {
        status: "REVIEW",
        delivered: 0,
        wasRead: 0,
        failed: 0,
        replied: 0,
        expect: ["all", "attention"],
      },
      {
        status: "SENT",
        delivered: 1,
        wasRead: 0,
        failed: 0,
        replied: 1,
        expect: ["all", "delivered", "replied"],
      },
    ];
    try {
      for (const row of cases)
        for (const item of policy.whatsappSegments) {
          const predicate = policy.whatsappReportSegment(item.key).where;
          const [result] = await db.$queryRaw(
            Prisma.sql`SELECT (${predicate}) matched FROM (SELECT ${row.status} status) n CROSS JOIN (SELECT ${row.delivered} delivered,${row.wasRead} wasRead,${row.failed} failed,${row.replied} replied) e`,
          );
          assert.equal(
            Boolean(Number(result.matched)),
            row.expect.includes(item.key),
            JSON.stringify({ row, segment: item.key }),
          );
        }
    } finally {
      await db.$disconnect();
    }
  });
