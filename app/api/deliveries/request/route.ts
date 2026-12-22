import { deliverySourceService } from "@/lib/fez/linked-orders";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { withAdminActivity, describeActivity } from "@/lib/activity/route";
import { shopDeliveryStore } from "@/lib/fez/shop-store";
import { ShopDeliveryError } from "@/lib/fez/shop-policy";
import { kickFezJob } from "@/lib/fez/http";
export const maxDuration = 60;
// Delivery operators can approve courier charges without wider payment access.
async function canApproveCourierCharge() {
  const deliveries = await requireAdminServiceAccess("deliveries", "edit");
  if (deliveries.ok) return true;
  const payments = await requireAdminServiceAccess("dashboard", "edit");
  return payments.ok;
}
const headers = { "Cache-Control": "private, no-store" };
const store = shopDeliveryStore(prisma);
function failure(e: unknown) {
  return Response.json(
    {
      message:
        e instanceof ShopDeliveryError
          ? e.message
          : "Delivery details are unavailable. Please try again.",
    },
    { status: e instanceof ShopDeliveryError ? e.status : 503, headers },
  );
}
async function configuration() {
  try {
    const base = new URL(
      process.env.FEZ_SERVICE_URL || "https://www.sureimports.com",
    );
    const local =
      process.env.NODE_ENV === "development" &&
      base.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(base.hostname);
    if (
      !local &&
      (base.origin !== "https://www.sureimports.com" || base.pathname !== "/")
    )
      throw Error();
    if (!process.env.FEZ_INTERNAL_SECRET) throw Error();
    const r = await fetch(new URL("/api/internal/fez/shop-config", base), {
      headers: { authorization: "Bearer " + process.env.FEZ_INTERNAL_SECRET },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) throw Error();
    return await r.json();
  } catch {
    return {
      available: false,
      ...(process.env.NODE_ENV === "development"
        ? {
            pickup: {
              name: process.env.FEZ_RETURN_CONTACT_NAME || "",
              phone: process.env.FEZ_RETURN_CONTACT_PHONE || "",
              email: process.env.FEZ_RETURN_CONTACT_EMAIL || "",
              address: process.env.FEZ_RETURN_ADDRESS || "",
              city: process.env.FEZ_RETURN_CITY || "",
              state: process.env.FEZ_RETURN_STATE || "",
            },
          }
        : {}),
    };
  }
}
export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams,
      orderId = q.get("orderId") || "";
    const service = orderId.startsWith("DELIVERY-")
      ? "deliveries"
      : "store_mgt";
    const access = await requireAdminServiceAccess(service, "view");
    if (!access.ok) return access.response;
    if (!orderId || orderId.length > 191)
      throw new ShopDeliveryError("Choose a store order.");
    let linkedService: string | null = null;
    if (orderId.startsWith("DELIVERY-")) {
      const [linked] = await prisma.$queryRaw<
        Array<{ sourceType: string | null }>
      >`SELECT sourceType FROM fez_deliveries WHERE reference=${orderId}`;
      if (linked?.sourceType) {
        linkedService = deliverySourceService(linked.sourceType);
        const linkedAccess = await requireAdminServiceAccess(
          linkedService,
          "view",
        );
        if (!linkedAccess.ok) return linkedAccess.response;
      }
    }
    const data = await store.read(orderId);
    const edit = await requireAdminServiceAccess(service, "edit"),
      canApproveCharge = await canApproveCourierCharge();
    const linkedEdit = linkedService
      ? await requireAdminServiceAccess(linkedService, "edit")
      : null;
    const canEdit = edit.ok && (!linkedEdit || linkedEdit.ok);
    return Response.json(
      {
        ...data,
        canEdit,
        canBook: canEdit && canApproveCharge,
        ...(q.get("configuration") === "1"
          ? { configuration: await configuration() }
          : {}),
      },
      { headers },
    );
  } catch (e) {
    return failure(e);
  }
}
async function activityPOST(request: Request) {
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin)
      throw new ShopDeliveryError(
        "Use the admin workspace to arrange delivery.",
        403,
      );
    const reader = request.body?.getReader();
    if (!reader) throw new ShopDeliveryError("Review the delivery details.");
    let size = 0;
    const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const p = await reader.read();
        if (p.done) break;
        size += p.value.length;
        if (size > 24000) {
          await reader.cancel();
          throw new ShopDeliveryError("Shorten the delivery details.", 413);
        }
        chunks.push(p.value);
      }
    } finally {
      reader.releaseLock();
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new ShopDeliveryError("Check the delivery details.");
    }
    if (
      !body ||
      typeof body.orderId !== "string" ||
      !body.orderId ||
      body.orderId.length > 191
    )
      throw new ShopDeliveryError("Choose a store order.");
    const access = await requireAdminServiceAccess(
      body.orderId.startsWith("DELIVERY-") ? "deliveries" : "store_mgt",
      "edit",
    );
    if (!access.ok) return access.response;
    if (body.orderId.startsWith("DELIVERY-")) {
      const [linked] = await prisma.$queryRaw<
        Array<{ sourceType: string | null }>
      >`SELECT sourceType FROM fez_deliveries WHERE reference=${body.orderId}`;
      if (linked?.sourceType) {
        const linkedAccess = await requireAdminServiceAccess(
          deliverySourceService(linked.sourceType),
          "edit",
        );
        if (!linkedAccess.ok) return linkedAccess.response;
      }
    }
    const canApproveCharge =
      body.action === "book" ? await canApproveCourierCharge() : false;
    const result = await store.change(
      body.orderId,
      access.admin.pidUser,
      canApproveCharge,
      body,
    );
    describeActivity({
      orderId: body.orderId,
      action: "Fez delivery " + body.action,
      deliveryJobId: result.id,
    });
    after(() => kickFezJob(result.id, "shop"));
    return Response.json(result, { headers });
  } catch (e) {
    return failure(e);
  }
}
export const POST = withAdminActivity("/api/deliveries/request", activityPOST);
