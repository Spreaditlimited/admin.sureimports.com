const fs = require("node:fs"),
  assert = require("node:assert/strict");
require("@next/env").loadEnvConfig(process.cwd(), true);
const u = new URL(process.env.DATABASE_URL);
assert.equal(u.hostname, "127.0.0.1", "Local preview only");
assert.equal(u.port, "13317");
assert.equal(u.pathname, "/sureimports_cms_preview");
const { PrismaClient } = require("@prisma/client"),
  db = new PrismaClient();
const targets = [
  ["payments", "payments_createdAt_idx", ["createdAt"]],
  ["payments", "payments_txID_idx", ["txID"]],
  [
    "payment_ledger_entries",
    "payment_ledger_entries_sourceSystem_occurredAt_idx",
    ["sourceSystem", "occurredAt"],
  ],
  [
    "invoice_payment_claims",
    "invoice_payment_claims_status_claimedAt_idx",
    ["status", "claimedAt"],
  ],
];
(async () => {
  const rows =
    await db.$queryRaw`SELECT TABLE_NAME tableName,INDEX_NAME indexName,GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) columnsList FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=DATABASE() GROUP BY TABLE_NAME,INDEX_NAME`;
  const planned = targets.filter(
    ([table, , cols]) =>
      !rows.some(
        (r) =>
          r.tableName === table &&
          (r.columnsList === cols.join(",") ||
            r.columnsList.startsWith(cols.join(",") + ",")),
      ),
  );
  for (const [table, name, cols] of planned) {
    const sql =
      "CREATE INDEX `" +
      name +
      "` ON `" +
      table +
      "` (" +
      cols.map((c) => "`" + c + "`").join(",") +
      ")";
    console.log(sql + ";");
    if (process.argv.includes("--apply-local")) await db.$executeRawUnsafe(sql);
  }
  console.log(
    (process.argv.includes("--apply-local") ? "Applied " : "Planned ") +
      planned.length +
      " additive reporting indexes; local database only.",
  );
})()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
