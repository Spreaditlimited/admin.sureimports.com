import { Prisma } from "@prisma/client";
import { readGroupBody } from "@/lib/group-buy/request-body";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { groupBuyAccess } from "@/lib/group-buy/access";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { validPublicFormOrigin } from "@/lib/security/publicFormOrigin";
import { withAdminActivity, describeActivity } from "@/lib/activity/route";
import {
  campaigns,
  board,
  settings,
  campaign,
  saveCampaign,
  adminAction,
  fulfil,
  event,
  queue,
  jsonSafe,
} from "@/lib/group-buy/store";
import { GroupBuyError } from "@/lib/group-buy/policy";
export const dynamic = "force-dynamic";
const uuid = z.string().uuid();
function failure(e: unknown) {
  if (e instanceof GroupBuyError)
    return Response.json({ error: e.message }, { status: e.status });
  if (e instanceof z.ZodError)
    return Response.json({ error: e.issues[0]?.message }, { status: 400 });
  console.error("Group Buy admin unavailable", {
    code: (e as any)?.code || "READ_FAILED",
  });
  return Response.json(
    { error: "Group Buy could not complete this request. Please retry." },
    { status: 503 },
  );
}
export async function GET(request: Request) {
  const access = await groupBuyAccess();
  if (!access.ok) return access.response;
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (id) {
      const page = Math.max(
        1,
        Math.min(
          100000,
          Number.parseInt(
            new URL(request.url).searchParams.get("page") || "1",
            10,
          ) || 1,
        ),
      );
      const c = await campaign(uuid.parse(id), true);
      if (!c) throw new GroupBuyError("Campaign not found.", 404);
      const [orders, events, admins, allocations, emails] = await Promise.all([
        prisma.$queryRaw`SELECT p.*,u.userFirstname,u.userLastname,u.userEmail FROM group_buy_purchases p JOIN users u ON u.pidUser=p.pidUser WHERE p.campaignId=${id} ORDER BY p.createdAt DESC LIMIT 50 OFFSET ${(page - 1) * 50}`,
        prisma.$queryRaw`SELECT e.id,e.kind,e.actorId,e.createdAt,e.details,a.userFirstname,a.userLastname FROM group_buy_events e LEFT JOIN admin a ON a.pidUser=e.actorId WHERE e.campaignId=${id} ORDER BY e.createdAt DESC LIMIT 100`,
        prisma.$queryRaw`SELECT a.pidUser,a.userFirstname,a.userLastname FROM admin a WHERE a.userStatus IN ('superadmin','L1') ORDER BY a.userFirstname`,
        prisma.$queryRaw`SELECT variant,SUM(quantity) quantity FROM group_buy_purchases WHERE campaignId=${id} AND status IN ('PAID','READY','COLLECTED','DELIVERED') GROUP BY variant ORDER BY variant`,
        prisma.$queryRaw`SELECT kind,status,COUNT(*) total FROM group_buy_outbox WHERE campaignId=${id} GROUP BY kind,status`,
      ]);
      return Response.json(
        jsonSafe({
          campaign: c,
          allocations,
          emails,
          orders,
          events,
          admins,
          page,
          pages: Math.max(1, Math.ceil(Number(c.totalOrders) / 50)),
        }),
      );
    }
    const [list, ideas, config, edit, refunds] = await Promise.all([
      campaigns(true),
      board(null, true),
      settings(),
      groupBuyAccess(true),
      requireAdminServiceAccess("refunds", "edit"),
    ]);
    return Response.json(
      jsonSafe({
        campaigns: list,
        ideas,
        settings: config,
        canEdit: edit.ok,
        canRefund: refunds.ok,
      }),
    );
  } catch (e) {
    return failure(e);
  }
}
async function mutate(request: Request) {
  const access = await groupBuyAccess(true);
  if (!access.ok) return access.response;
  if (!request.headers.get("origin") || !validPublicFormOrigin(request))
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    const body = await readGroupBody(request),
      action = z.string().max(30).parse(body.action);
    let result: any;
    if (action === "settings") {
      const v = z
        .object({
          enabled: z.boolean(),
          minimumParticipationMinor: z.number().int().min(0).max(1000000000),
        })
        .parse(body);
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`UPDATE group_buy_settings SET enabled=${v.enabled},minimumParticipationMinor=${v.minimumParticipationMinor},updatedAt=NOW(3) WHERE id=1`;
        await event(tx, null, access.admin.pidUser, "SETTINGS", v);
      });
      result = {};
    } else if (action === "save")
      result = await saveCampaign(
        access.admin.pidUser,
        body.campaign,
        body.id ? uuid.parse(body.id) : null,
        z
          .number()
          .int()
          .min(0)
          .parse(body.revision || 0),
      );
    else if (action === "moderate") {
      const v = z
        .object({
          id: uuid,
          status: z.enum(["VISIBLE", "HIDDEN"]),
          note: z.string().trim().max(500),
        })
        .parse(body);
      await prisma.$transaction(async (tx) => {
        const [s] = await tx.$queryRaw<
          any[]
        >`SELECT * FROM group_buy_suggestions WHERE id=${v.id} FOR UPDATE`;
        if (!s) throw new GroupBuyError("Suggestion not found.", 404);
        if (s.status === "SELECTED")
          throw new GroupBuyError("This idea is already linked to a campaign.");
        await tx.$executeRaw`UPDATE group_buy_suggestions SET status=${v.status},adminNote=${v.note},updatedAt=NOW(3) WHERE id=${v.id}`;
        await event(tx, null, access.admin.pidUser, "IDEA_" + v.status, {
          suggestionId: v.id,
        });
      });
      result = {};
    } else if (action === "fulfil") {
      const v = z
        .object({
          purchaseId: uuid,
          status: z.enum(["COLLECTED", "DELIVERED"]),
          note: z.string().trim().min(3).max(500),
        })
        .parse(body);
      result = await fulfil(
        access.admin.pidUser,
        v.purchaseId,
        v.status,
        v.note,
      );
    } else if (action === "invite") {
      const v = z
        .object({
          id: uuid,
          emails: z.array(z.string().email()).max(100).optional(),
          supporters: z.boolean().optional(),
        })
        .parse(body);
      result = await prisma.$transaction(async (tx) => {
        const [c] = await tx.$queryRaw<
          any[]
        >`SELECT * FROM group_buy_campaigns WHERE id=${v.id} FOR UPDATE`;
        if (!c || c.status !== "OPEN")
          throw new GroupBuyError("Invite customers only to an open campaign.");
        let queued = 0;
        if (v.supporters) {
          if (!c.suggestionId)
            throw new GroupBuyError(
              "This campaign is not linked to a product idea.",
            );
          queued =
            await tx.$executeRaw`INSERT IGNORE INTO group_buy_outbox(id,pidUser,campaignId,purchaseId,eventKey,kind) SELECT UUID(),u.pidUser,${v.id},NULL,CONCAT(${v.id},':invite:',u.pidUser),'INVITATION' FROM group_buy_support s JOIN users u ON u.pidUser=s.pidUser JOIN marketing_contacts m ON m.email=u.userEmail WHERE s.suggestionId=${c.suggestionId} AND u.userStatus='AL1' AND m.status='ACTIVE' AND m.unsubscribedAt IS NULL AND m.bouncedAt IS NULL AND m.complainedAt IS NULL AND m.consentStatus NOT IN ('UNSUBSCRIBED','OPTED_OUT')`;
          await event(tx, v.id, access.admin.pidUser, "INVITED_SUPPORTERS", {
            queued,
          });
          return { queued };
        }
        if (!v.emails?.length)
          throw new GroupBuyError("Add at least one customer email.", 400);
        const emails = [...new Set(v.emails.map((e) => e.toLowerCase()))];
        queued = await tx.$executeRaw(
          Prisma.sql`INSERT IGNORE INTO group_buy_outbox(id,pidUser,campaignId,purchaseId,eventKey,kind) SELECT UUID(),u.pidUser,${v.id},NULL,CONCAT(${v.id},':invite:',u.pidUser),'INVITATION' FROM users u JOIN marketing_contacts m ON m.email=u.userEmail WHERE u.userEmail IN (${Prisma.join(emails)}) AND u.userStatus='AL1' AND m.status='ACTIVE' AND m.unsubscribedAt IS NULL AND m.bouncedAt IS NULL AND m.complainedAt IS NULL AND m.consentStatus NOT IN ('UNSUBSCRIBED','OPTED_OUT')`,
        );
        await event(tx, v.id, access.admin.pidUser, "INVITED", {
          eligible: queued,
        });
        return { queued };
      });
    } else {
      const id = uuid.parse(body.id),
        revision = z.number().int().min(0).parse(body.revision);
      if (action === "cancel") {
        const finance = await requireAdminServiceAccess("refunds", "edit");
        if (!finance.ok) return finance.response;
      }
      result = await adminAction(access.admin.pidUser, id, action, {
        ...body,
        revision,
      });
    }
    describeActivity({ action, ...result });
    return Response.json({ ok: true, data: jsonSafe(result || {}) });
  } catch (e) {
    return failure(e);
  }
}
export const POST = withAdminActivity("/api/group-buy", mutate);
