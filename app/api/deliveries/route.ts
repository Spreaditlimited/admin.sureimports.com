import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { withAdminActivity, describeActivity } from "@/lib/activity/route";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  const general = await requireAdminServiceAccess("shipping_only", "view"),
    store = await requireAdminServiceAccess("store_mgt", "view");
  if (!general.ok && !store.ok) return general.response;
  if (process.env.FEZ_DELIVERIES_ENABLED !== "1")
    return Response.json(
      { message: "Delivery booking is not enabled." },
      { status: 404, headers },
    );
  try {
    const rows = await prisma.$queryRaw<
      {
        orderId: string;
        relatedReference: string | null;
        kind: string;
        createdAt: Date;
      }[]
    >(
      Prisma.sql`SELECT reference orderId,relatedReference,'GENERAL' kind,createdAt FROM fez_deliveries WHERE ${general.ok ? 1 : 0}=1 UNION ALL SELECT orderId,NULL relatedReference,'STORE' kind,MAX(createdAt) createdAt FROM shop_fez_jobs WHERE ${store.ok ? 1 : 0}=1 AND orderId NOT LIKE 'DELIVERY-%' GROUP BY orderId ORDER BY createdAt DESC LIMIT 50`,
    );
    const jobs = rows.length
      ? await prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT j.orderId,j.status,j.trackingId,j.providerStatus FROM shop_fez_jobs j WHERE j.orderId IN (${Prisma.join(rows.map((r) => r.orderId))}) AND NOT EXISTS (SELECT 1 FROM shop_fez_jobs newer WHERE newer.orderId=j.orderId AND (newer.createdAt>j.createdAt OR (newer.createdAt=j.createdAt AND newer.id>j.id)))`,
        )
      : [];
    const latest = new Map(jobs.map((j) => [j.orderId, j]));
    const edit = await requireAdminServiceAccess("shipping_only", "edit");
    return Response.json(
      {
        deliveries: rows.map((r) => ({ ...r, ...latest.get(r.orderId) })),
        canCreate: edit.ok,
      },
      { headers },
    );
  } catch {
    return Response.json(
      { message: "Could not load deliveries. Please retry." },
      { status: 503, headers },
    );
  }
}
async function activityPOST(request: Request) {
  const access = await requireAdminServiceAccess("shipping_only", "edit");
  if (!access.ok) return access.response;
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json(
      { message: "Use the delivery workspace." },
      { status: 403, headers },
    );
  if (process.env.FEZ_DELIVERIES_ENABLED !== "1")
    return Response.json(
      { message: "Delivery booking is not enabled." },
      { status: 404, headers },
    );
  try {
    const reader = request.body?.getReader();
    let text = "",
      size = 0;
    if (reader)
      try {
        while (true) {
          const p = await reader.read();
          if (p.done) break;
          size += p.value.length;
          if (size > 2000) {
            await reader.cancel();
            return Response.json(
              { message: "Shorten the reference." },
              { status: 413, headers },
            );
          }
          text += new TextDecoder().decode(p.value, { stream: true });
        }
      } finally {
        reader.releaseLock();
      }
    const input = JSON.parse(text || "{}"),
      relatedReference = String(input.relatedReference || "").trim();
    if (relatedReference.length > 191 || /[\x00-\x1f]/.test(relatedReference))
      return Response.json(
        { message: "Enter a valid related reference." },
        { status: 400, headers },
      );
    const id = randomUUID(),
      reference = "DELIVERY-" + id;
    await prisma.$executeRaw`INSERT INTO fez_deliveries(id,reference,relatedReference,createdBy) VALUES(${id},${reference},${relatedReference || null},${access.admin.pidUser})`;
    describeActivity({
      reference,
      relatedReference: relatedReference || null,
      action:
        "Created a standalone delivery draft; no carrier booking or charge",
    });
    return Response.json({ reference }, { headers });
  } catch {
    return Response.json(
      { message: "Could not create the delivery draft. Please retry." },
      { status: 400, headers },
    );
  }
}
export const POST = withAdminActivity("/api/deliveries", activityPOST);
