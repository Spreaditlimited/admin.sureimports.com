import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
require("@next/env").loadEnvConfig(process.cwd(), true);
const { PrismaClient } = require("@prisma/client"),
  ts = require("typescript");
const url = new URL(process.env.DATABASE_URL);
if (
  !["127.0.0.1", "localhost"].includes(url.hostname) ||
  url.pathname !== "/sureimports_cms_preview"
)
  throw Error(
    "This backfill is restricted to the isolated local preview. Prepare a separately reviewed production migration at release.",
  );
if (!process.argv.includes("--apply") && !process.argv.includes("--dry-run"))
  throw Error("Use --dry-run or --apply.");
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const result = {};
  cache.set(file, result);
  new Function(
    "exports",
    "require",
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  )(result, (id) =>
    id.startsWith(".")
      ? load(path.resolve(path.dirname(file), id + ".ts"))
      : require(id),
  );
  return result;
}
const { registerApprovedOrder } = load(
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../lib/procurement/purchasing-store.ts",
  ),
);
const db = new PrismaClient();
try {
  const orders =
    await db.$queryRaw`SELECT o.pidOrder,o.createdAt FROM orders o LEFT JOIN procurement_purchasing p ON p.pidOrder=o.pidOrder WHERE o.status='approved' AND p.pidOrder IS NULL ORDER BY o.createdAt ASC,o.id ASC`;
  console.log(
    JSON.stringify({
      mode: process.argv.includes("--apply") ? "apply" : "dry-run",
      approvedOrdersToNumber: orders.length,
      oldest: orders[0]?.createdAt || null,
      newest: orders.at(-1)?.createdAt || null,
    }),
  );
  if (process.argv.includes("--apply"))
    await db.$transaction(
      async (tx) => {
        for (const order of orders) {
          const [locked] =
            await tx.$queryRaw`SELECT status FROM orders WHERE pidOrder=${order.pidOrder} FOR UPDATE`;
          if (locked?.status === "approved")
            await registerApprovedOrder(
              tx,
              order.pidOrder,
              "LOCAL_NUMBER_MIGRATION",
              false,
            );
        }
      },
      { timeout: 30000 },
    );
} finally {
  await db.$disconnect();
}
