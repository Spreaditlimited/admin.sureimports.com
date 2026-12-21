const { PrismaClient } = require("@prisma/client");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const name = "20261221213000_deliveries_admin_permission",
  url = new URL(process.env.DATABASE_URL);
if (
  !process.argv.includes("--production") &&
  !(
    url.hostname === "127.0.0.1" &&
    url.port === "13317" &&
    url.pathname === "/sureimports_cms_preview"
  )
)
  throw Error(
    "Isolated local preview required; production requires explicit release approval and --production.",
  );
const cert = url.searchParams.get("sslcert");
if (cert && !cert.startsWith("/"))
  url.searchParams.set("sslcert", resolve(cert));
const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
(async () => {
  const sql = readFileSync(
      resolve("prisma/migrations", name, "migration.sql"),
      "utf8",
    ),
    checksum = createHash("sha256").update(sql).digest("hex");
  const rows =
    await db.$queryRaw`SELECT checksum,finished_at,rolled_back_at FROM _prisma_migrations WHERE migration_name=${name}`;
  if (rows.some((r) => r.finished_at && !r.rolled_back_at)) {
    if (
      !rows.some(
        (r) => r.finished_at && !r.rolled_back_at && r.checksum === checksum,
      )
    )
      throw Error("Migration checksum mismatch");
    console.log(
      "Migration already applied; existing Deliveries permissions preserved.",
    );
    return;
  }
  if (rows.some((r) => !r.finished_at && !r.rolled_back_at))
    throw Error("Inspect the unfinished migration first.");
  const [counts] =
    await db.$queryRaw`SELECT COUNT(*) eligible FROM admin_permissions p WHERE p.serviceKey='shipping_only' AND NOT EXISTS(SELECT 1 FROM admin_permissions d WHERE d.pidUser=p.pidUser AND d.serviceKey='deliveries')`;
  if (!process.argv.includes("--apply")) {
    console.log(
      JSON.stringify({
        migration: name,
        eligible: Number(counts.eligible),
        mode: "dry-run",
      }),
    );
    return;
  }
  await db.$transaction(async (tx) => {
    const id = randomUUID(),
      activity = "ACT_" + randomUUID(),
      details = JSON.stringify({
        migration: name,
        eligible: Number(counts.eligible),
        originalPermissionsChanged: false,
      });
    await tx.$executeRaw`INSERT INTO _prisma_migrations(id,checksum,migration_name,started_at,applied_steps_count) VALUES(${id},${checksum},${name},NOW(3),0)`;
    await tx.$executeRawUnsafe(sql);
    await tx.$executeRaw`INSERT INTO admin_activity_requests(id,actorId,actorName,actorEmail,module,action,route,method,targetId,details) VALUES(${activity},'system:permissions-migration','Service permission migration','','admin','Preserve existing delivery access','migration:deliveries-permission','SYSTEM',${name},${details})`;
    await tx.$executeRaw`INSERT INTO admin_activity_results(requestId,outcome,httpStatus,details) VALUES(${activity},'SUCCEEDED',200,${details})`;
    await tx.$executeRaw`UPDATE _prisma_migrations SET finished_at=NOW(3),applied_steps_count=1 WHERE id=${id}`;
  });
  console.log(
    JSON.stringify({
      migration: name,
      applied: true,
      eligible: Number(counts.eligible),
      originalPermissionsChanged: false,
    }),
  );
})()
  .catch((e) => {
    console.error(e.code || e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
