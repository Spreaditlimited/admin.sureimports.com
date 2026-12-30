import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ACTIVITY_MODULES, safeActivityDetails } from "./policy";
export type ActivityRow = {
  key: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  module: string;
  action: string;
  targetId: string | null;
  outcome: string;
  createdAt: Date;
  finishedAt: Date | null;
  source: string;
  details: unknown;
  route: string | null;
  method: string | null;
  httpStatus: number | null;
};
const sources = [
  {
    table: "shop_phone_device_events",
    name: "Phone identifier history",
    sql: Prisma.sql`SELECT CONCAT('imei:',d.id) AS eventKey,d.actorId,NULL actorName,NULL actorEmail,'shop' module,'Phone identifiers changed' action,COALESCE(NULLIF(s.ext1,''),d.saleId) targetId,'RECORDED' outcome,d.createdAt,NULL finishedAt,'Phone identifier history' source,JSON_OBJECT('orderItem',d.saleId,'before',d.beforeData,'after',d.afterData) details,NULL route,NULL method,NULL httpStatus FROM shop_phone_device_events d LEFT JOIN store_sales s ON s.pidStore=d.saleId`,
  },
  {
    table: "invoice_audit_logs",
    name: "Invoice history",
    sql: Prisma.sql`SELECT CONCAT('invoice:',pidAuditLog) eventKey,pidUser actorId,NULL actorName,NULL actorEmail,'invoicing' module,action,pidInvoice targetId,'RECORDED' outcome,createdAt,NULL finishedAt,'Invoice history' source,JSON_OBJECT('beforeStatus',oldStatus,'afterStatus',newStatus,'metadata',metadata) details,NULL route,NULL method,NULL httpStatus FROM invoice_audit_logs`,
  },
  {
    table: "warranty_events",
    name: "Warranty history",
    sql: Prisma.sql`SELECT CONCAT('warranty:',id) eventKey,actorId,NULL actorName,NULL actorEmail,'warranty' module,kind action,claimId targetId,'RECORDED' outcome,createdAt,NULL finishedAt,'Warranty history' source,JSON_OBJECT('stage',stage,'note',body) details,NULL route,NULL method,NULL httpStatus FROM warranty_events WHERE actorKind='ADMIN'`,
  },
  {
    table: "refund_events",
    name: "Refund history",
    sql: Prisma.sql`SELECT CONCAT('refund:',id) eventKey,actorPid actorId,NULL actorName,NULL actorEmail,'payments' module,eventType action,refundId targetId,'RECORDED' outcome,createdAt,NULL finishedAt,'Refund history' source,JSON_OBJECT('details',detailsJson) details,NULL route,NULL method,NULL httpStatus FROM refund_events`,
  },
  {
    table: "vehicle_events",
    name: "Vehicle history",
    sql: Prisma.sql`SELECT CONCAT('vehicle:',v.id) eventKey,v.actor actorId,NULL actorName,NULL actorEmail,'vehicles' module,v.type action,v.orderId targetId,'RECORDED' outcome,v.createdAt,NULL finishedAt,'Vehicle history' source,JSON_OBJECT('note',v.message) details,NULL route,NULL method,NULL httpStatus FROM vehicle_events v WHERE EXISTS(SELECT 1 FROM admin a WHERE a.pidUser=v.actor)`,
  },
  {
    table: "wholesale_carton_events",
    name: "Wholesale history",
    sql: Prisma.sql`SELECT CONCAT('wholesale:',id) eventKey,actorId,NULL actorName,NULL actorEmail,'shop' module,eventType action,requestId targetId,'RECORDED' outcome,createdAt,NULL finishedAt,'Wholesale history' source,detail details,NULL route,NULL method,NULL httpStatus FROM wholesale_carton_events WHERE actorType='ADMIN'`,
  },
];
let availability: { until: number; tables: Set<string> } | undefined;
async function availableTables() {
  if (availability && availability.until > Date.now())
    return availability.tables;
  const names = [
    "admin_activity_requests",
    "admin_activity_results",
    ...sources.map((s) => s.table),
  ];
  const rows = await prisma.$queryRaw<Array<{ name: string }>>(
    Prisma.sql`SELECT TABLE_NAME name FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (${Prisma.join(names)})`,
  );
  const tables = new Set(rows.map((r) => r.name));
  availability = { until: Date.now() + 60000, tables };
  return tables;
}
function decoded(value: unknown): unknown {
  if (typeof value === "string" && /^[\[{]/.test(value)) {
    try {
      return decoded(JSON.parse(value));
    } catch {
      return "Unstructured historical details omitted";
    }
  }
  if (Array.isArray(value)) return value.map(decoded);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, decoded(v)]),
    );
  return value;
}
export async function readActivity(params: URLSearchParams) {
  const tables = await availableTables();
  if (
    !tables.has("admin_activity_requests") ||
    !tables.has("admin_activity_results")
  )
    throw Error("ACTIVITY_MIGRATION_REQUIRED");
  const now = new Date();
  const defaultFrom = new Date(now.getTime() - 30 * 86400000);
  const date = (key: string, fallback: Date, end = false) => {
    const text = params.get(key);
    if (!text) return fallback;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw Error("INVALID_FILTER");
    const d = new Date(`${text}T00:00:00+01:00`);
    if (
      !Number.isFinite(d.getTime()) ||
      new Date(d.getTime() + 3600000).toISOString().slice(0, 10) !== text
    )
      throw Error("INVALID_FILTER");
    return new Date(d.getTime() + (end ? 86400000 : 0));
  };
  const from = date("from", defaultFrom),
    to = date("to", now, true);
  if (from >= to) throw Error("INVALID_FILTER");
  const area = params.get("module") || "",
    actor = params.get("actor") || "",
    search = (params.get("q") || "").trim().slice(0, 120),
    outcome = params.get("outcome") || "",
    source = params.get("source") || "";
  if (
    (area && !(area in ACTIVITY_MODULES)) ||
    (outcome &&
      ![
        "SUCCEEDED",
        "FAILED",
        "DENIED",
        "PENDING",
        "REDIRECTED",
        "RECORDED",
      ].includes(outcome))
  )
    throw Error("INVALID_FILTER");
  const conditions = [Prisma.sql`x.createdAt>=${from} AND x.createdAt<${to}`];
  // Preserve historical polling records, but do not let routine refreshes bury
  // operational activity. Real expiry changes use a distinct audited route.
  if (params.get("background") !== "1")
    conditions.push(
      Prisma.sql`NOT (x.source='Admin action' AND COALESCE(x.route,'')='/api/procurement/assistance' AND COALESCE(x.method,'')='GET')`,
    );
  if (area) conditions.push(Prisma.sql`x.module=${area}`);
  if (actor) conditions.push(Prisma.sql`x.actorId=${actor}`);
  if (outcome) conditions.push(Prisma.sql`x.outcome=${outcome}`);
  if (source) conditions.push(Prisma.sql`x.source=${source}`);
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(
      Prisma.sql`(x.action LIKE ${like} OR x.targetId LIKE ${like} OR x.actorId LIKE ${like} OR x.actorName LIKE ${like} OR x.actorEmail LIKE ${like})`,
    );
  }
  if (params.get("cursor")) {
    try {
      const c = JSON.parse(
        Buffer.from(params.get("cursor")!, "base64url").toString("utf8"),
      );
      const time = new Date(c.time);
      if (
        !Number.isFinite(time.getTime()) ||
        typeof c.key !== "string" ||
        c.key.length > 240
      )
        throw Error();
      conditions.push(
        Prisma.sql`(x.createdAt<${time} OR (x.createdAt=${time} AND x.eventKey<${c.key}))`,
      );
    } catch {
      throw Error("INVALID_FILTER");
    }
  }
  const native = Prisma.sql`SELECT CONCAT('activity:',r.id) eventKey,r.actorId,r.actorName,r.actorEmail,r.module,r.action,COALESCE(r.targetId,JSON_UNQUOTE(JSON_EXTRACT(s.details,'$.changes.pidProduct'))) targetId,COALESCE(s.outcome,'PENDING') outcome,r.createdAt,s.createdAt finishedAt,'Admin action' source,JSON_OBJECT('request',r.details,'result',s.details) details,r.route,r.method,s.httpStatus FROM admin_activity_requests r LEFT JOIN admin_activity_results s ON s.requestId=r.id`;
  const active = sources.filter((s) => tables.has(s.table));
  const selects = [native, ...active.map((s) => s.sql)].map(
    (sql) =>
      Prisma.sql`(SELECT * FROM (${sql}) x WHERE ${Prisma.join(conditions, " AND ")} ORDER BY x.createdAt DESC,x.eventKey DESC LIMIT 51)`,
  );
  const rows = await prisma.$queryRaw<
    Array<ActivityRow & { eventKey: string }>
  >(
    Prisma.sql`SELECT e.*,COALESCE(e.actorName,NULLIF(TRIM(CONCAT(COALESCE(a.userFirstname,''),' ',COALESCE(a.userLastname,''))),''),a.userEmail) resolvedName FROM (${Prisma.join(selects, " UNION ALL ")}) e LEFT JOIN admin a ON a.pidUser=e.actorId ORDER BY e.createdAt DESC,e.eventKey DESC LIMIT 51`,
  );
  const page = rows.slice(0, 50).map((r) => ({
    ...r,
    key: r.eventKey,
    actorName: (r as typeof r & { resolvedName: string | null }).resolvedName,
    details: safeActivityDetails(decoded(r.details)),
  }));
  const last = page.at(-1);
  const nextCursor =
    rows.length > 50 && last
      ? Buffer.from(
          JSON.stringify({ time: last.createdAt.toISOString(), key: last.key }),
        ).toString("base64url")
      : null;
  const actors =
    params.get("options") === "1"
      ? await prisma.admin.findMany({
          select: {
            pidUser: true,
            userFirstname: true,
            userLastname: true,
            userEmail: true,
          },
          orderBy: { userFirstname: "asc" },
        })
      : undefined;
  return {
    events: page,
    nextCursor,
    actors,
    modules: ACTIVITY_MODULES,
    sources: ["Admin action", ...active.map((s) => s.name)],
    missingSources: sources
      .filter((s) => !tables.has(s.table))
      .map((s) => s.name),
    asOf: now.toISOString(),
  };
}
