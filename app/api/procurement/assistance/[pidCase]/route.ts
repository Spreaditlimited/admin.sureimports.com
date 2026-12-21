import { withAdminActivity } from '@/lib/activity/route';
import { goodsCategories, isShippingPlanAllowed, shippingEligibilityMessage } from '@/lib/procurement/shippingEligibility';
import { validDeviceType, usesDeviceFlatFee } from '@/lib/procurement/deviceShipping';
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import {
  assistanceId,
  ensureCaseOrder,
  getActiveAssistance,
  mergeAssistedOrders,
  procurementOrderId,
} from "@/lib/procurementAssistance";
import { normalizeProductUrl } from "@/lib/productUrl";
import {
  sendAssistanceClaimedEmail,
  sendAssistanceReleasedEmail,
} from "@/lib/procurementAssistanceEmails";

 async function activityPATCH(
  request: Request,
  { params }: { params: Promise<{ pidCase: string }> },
) {
  const access = await requireAdminServiceAccess("procurement", "edit");
  if (!access.ok) return access.response;
  const { pidCase } = await params;
  const body = await request.json();
  try {
    if (body.action === "claim") {
      const admin = await prisma.admin.findUnique({
        where: { pidUser: access.admin.pidUser },
      });
      const adminName =
        [admin?.userFirstname, admin?.userLastname]
          .filter(Boolean)
          .join(" ") || admin?.userEmail;
      const claimed = await prisma.$transaction(async (tx) => {
        const result = await tx.procurement_assistance_cases.updateMany({
          where: {
            pidCase,
            status: "ACTIVE",
            expiresAt: { gt: new Date() },
            assignedAdminPidUser: null,
          },
          data: {
            assignedAdminPidUser: access.admin.pidUser,
            assignedAdminName: adminName,
            claimedAt: new Date(),
          },
        });
        if (!result.count) return false;
        await tx.procurement_assistance_events.create({
          data: {
            pidEvent: assistanceId("PE"),
            pidCase,
            actorType: "ADMIN",
            actorPid: access.admin.pidUser,
            eventType: "CLAIMED",
          },
        });
        return true;
      });
      if (!claimed) {
        const existing = await prisma.procurement_assistance_cases.findFirst({
          where: {
            pidCase,
            status: "ACTIVE",
            expiresAt: { gt: new Date() },
            assignedAdminPidUser: access.admin.pidUser,
          },
          select: { pidCase: true },
        });
        if (existing) return NextResponse.json({ statusx: "SUCCESS" });
        throw new Error(
          "Authorization expired, was revoked, or another admin already claimed it.",
        );
      }
      const assistance = await prisma.procurement_assistance_cases.findUnique({
        where: { pidCase },
        select: { pidUser: true },
      });
      const customer = assistance
        ? await prisma.users.findUnique({
            where: { pidUser: assistance.pidUser },
            select: { userFirstname: true, userEmail: true },
          })
        : null;
      if (customer) {
        await sendAssistanceClaimedEmail({
          email: customer.userEmail,
          firstName: customer.userFirstname,
          adminFirstName:
            admin?.userFirstname?.trim() || "A Sure Imports admin",
        });
      }
    } else if (body.action === "release") {
      const assistance = await getActiveAssistance(
        pidCase,
        access.admin.pidUser,
        "canEditOrder",
      );
      const [customer, admin] = await Promise.all([
        prisma.users.findUnique({
          where: { pidUser: assistance.pidUser },
          select: { userFirstname: true, userEmail: true },
        }),
        prisma.admin.findUnique({
          where: { pidUser: access.admin.pidUser },
          select: { userFirstname: true },
        }),
      ]);
      const createdOrderEvents =
        await prisma.procurement_assistance_events.findMany({
          where: {
            pidCase,
            eventType: "ORDER_CREATED",
            pidOrder: { not: null },
          },
          select: { pidOrder: true },
        });
      const createdOrderIds = createdOrderEvents.flatMap((event) =>
        event.pidOrder ? [event.pidOrder] : [],
      );
      await prisma.$transaction(async (tx) => {
        const released = await tx.procurement_assistance_cases.updateMany({
          where: {
            pidCase,
            status: "ACTIVE",
            assignedAdminPidUser: access.admin.pidUser,
            expiresAt: { gt: new Date() },
          },
          data: {
            status: "RELEASED",
            activeRequestKey: null,
            releasedAt: new Date(),
            resolutionNote:
              String(body.resolutionNote || "").slice(0, 3000) || null,
            assignedAdminPidUser: null,
            assignedAdminName: null,
            claimedAt: null,
          },
        });
        if (!released.count) {
          throw new Error("This order help request is no longer active.");
        }
        if (createdOrderIds.length) {
          await tx.orders.updateMany({
            where: {
              pidOrder: { in: createdOrderIds },
              status: "saved",
              pidAdmin: access.admin.pidUser,
            },
            data: { pidAdmin: null, claimedAt: null },
          });
        }
        await tx.procurement_assistance_events.create({
          data: {
            pidEvent: assistanceId("PE"),
            pidCase,
            actorType: "ADMIN",
            actorPid: access.admin.pidUser,
            eventType: "RELEASED",
          },
        });
      });
      if (customer) {
        await sendAssistanceReleasedEmail({
          email: customer.userEmail,
          firstName: customer.userFirstname,
          adminFirstName:
            admin?.userFirstname?.trim() || "A Sure Imports admin",
        });
      }
    } else if (body.action === "updateOrder") {
      const item = await getActiveAssistance(
        pidCase,
        access.admin.pidUser,
        "canEditOrder",
      );
      const order = await ensureCaseOrder(pidCase, body.pidOrder, item.pidUser);
      const plan = order.shippingPlan ? await prisma.shippingplan.findUnique({ where: { pidShippingPlan: order.shippingPlan } }) : null;
      const category = body.orderCategory ?? order.orderCategory;
      if (!goodsCategories.some(value => value === category)) throw new Error('Choose a valid goods category.');
      if (!isShippingPlanAllowed(category, plan?.shippingPlanName)) throw new Error(shippingEligibilityMessage + ' The customer can update the plan in their saved order details.');
      const allowed = [
        "orderName",
        "orderCategory",
        "shippingAddress",
      ] as const;
      const data = Object.fromEntries(
        allowed
          .filter((key) => typeof body[key] === "string")
          .map((key) => [key, body[key].trim().slice(0, 1000)]),
      );
      await prisma.orders.update({
        where: { pidOrder: body.pidOrder },
        data: {
          ...data,
          assistanceRevision: { increment: 1 },
          updatedAt: new Date(),
        },
      });
      await prisma.procurement_assistance_events.create({
        data: {
          pidEvent: assistanceId("PE"),
          pidCase,
          pidOrder: body.pidOrder,
          actorType: "ADMIN",
          actorPid: access.admin.pidUser,
          eventType: "ORDER_UPDATED",
          detailsJson: { fields: Object.keys(data) },
        },
      });
    } else if (body.action === "createOrder") {
      const item = await prisma.procurement_assistance_cases.findFirst({
        where: {
          pidCase,
          status: "ACTIVE",
          expiresAt: { gt: new Date() },
          assignedAdminPidUser: access.admin.pidUser,
          canCreateOrder: true,
        },
      });
      if (!item)
        throw new Error("This request does not authorize creating an order.");
      const plan = await prisma.shippingplan.findFirst({
        where: {
          pidShippingPlan: body.shippingPlan,
          countryId: body.destinationCountry,
        },
        include: { country: true },
      });
      if (!plan?.shippingPlanRate || !plan.country.countryName)
        throw new Error("Choose a valid destination and shipping plan.");
      if (!goodsCategories.some(value => value === (body.orderCategory || 'Other Goods'))) throw new Error('Choose a valid goods category.');
      if (!isShippingPlanAllowed(body.orderCategory, plan.shippingPlanName)) throw new Error(shippingEligibilityMessage);
      const isNigeriaSea =
        plan.country.countryName.toLowerCase().includes("nigeria") &&
        String(plan.shippingPlanName).toLowerCase().includes("sea");
      const financial = isNigeriaSea
        ? await prisma.exchange_rate.findUnique({ where: { id: 1 } })
        : null;
      const rate = isNigeriaSea
        ? Number(financial?.quotationSeaRateNgnPerCbm)
        : Number(plan.shippingPlanRate);
      if (!Number.isFinite(rate) || rate <= 0)
        throw new Error("The selected shipping rate is unavailable.");
      const pidOrder = procurementOrderId();
      await prisma.$transaction([
        prisma.orders.create({
          data: {
            pidOrder,
            pidUser: item.pidUser,
            orderName: String(body.orderName || "")
              .trim()
              .slice(0, 500),
            destinationCountry: body.destinationCountry,
            currencyType: ["CNY", "USD"].includes(body.currencyType)
              ? body.currencyType
              : "USD",
            shippingPlan: body.shippingPlan,
            orderCategory: String(body.orderCategory || "Other Goods").slice(
              0,
              191,
            ),
            shippingAddress: String(body.shippingAddress || "")
              .trim()
              .slice(0, 1000),
            shippingPricingVersion: 2,
            shippingMeasurementUnit: isNigeriaSea ? "CBM" : "KG",
            shippingRateSnapshot: rate,
            shippingRateCurrency: isNigeriaSea ? "NGN" : "USD",
            status: "saved",
            assistanceRevision: 1,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        }),
        prisma.procurement_assistance_case_orders.create({
          data: { pidCase, pidOrder },
        }),
        prisma.procurement_assistance_events.create({
          data: {
            pidEvent: assistanceId("PE"),
            pidCase,
            pidOrder,
            actorType: "ADMIN",
            actorPid: access.admin.pidUser,
            eventType: "ORDER_CREATED",
          },
        }),
      ]);
    } else if (body.action === "addProduct") {
      const item = await getActiveAssistance(
        pidCase,
        access.admin.pidUser,
        "canManageProducts",
      );
      const order = await ensureCaseOrder(pidCase, body.pidOrder, item.pidUser);
      const destination = order.destinationCountry ? await prisma.country.findUnique({ where: { pidCountry: order.destinationCountry }, select: { countryName: true } }) : null;
      const flatFee = usesDeviceFlatFee(destination?.countryName, body.productCategory);
      const productLink = normalizeProductUrl(body.productLink);
      const price = Number(body.productPrice),
        quantity = Number(body.productQuantity),
        measure = flatFee ? 0 : Number(body.productWeight);
      if (
        !validDeviceType(body.productCategory ?? 'OTHER') ||
        !body.productName?.trim() ||
        !productLink ||
        !Number.isFinite(price) ||
        price < 0 ||
        (!Number.isFinite(quantity) || (body.productCategory && body.productCategory !== 'OTHER' && !Number.isSafeInteger(quantity))) ||
        quantity < 1 ||
        (!flatFee && (!Number.isFinite(measure) || measure <= 0))
      )
        throw new Error(
          "Enter a valid product name, link, price, quantity and weight/CBM.",
        );
      await prisma.products.create({
        data: {
          pidProduct: assistanceId("PD"),
          pidOrder: body.pidOrder,
          pidUser: item.pidUser,
          productName: body.productName.trim().slice(0, 500),
          productLink,
          productPrice: price,
          productCategory: body.productCategory ?? 'OTHER',
          productQuantity: quantity,
          productWeight: order.shippingPricingVersion === 2 ? null : measure,
          shippingMeasurePerUnit:
            order.shippingPricingVersion === 2 ? measure : null,
          productInfo: String(body.productInfo || "").slice(0, 3000) || null,
          pidAdmin: access.admin.pidUser,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
      await prisma.orders.update({
        where: { pidOrder: body.pidOrder },
        data: { assistanceRevision: { increment: 1 }, updatedAt: new Date() },
      });
      await prisma.procurement_assistance_events.create({
        data: {
          pidEvent: assistanceId("PE"),
          pidCase,
          pidOrder: body.pidOrder,
          actorType: "ADMIN",
          actorPid: access.admin.pidUser,
          eventType: "PRODUCT_ADDED",
        },
      });
    } else if (body.action === "merge") {
      const item = await getActiveAssistance(
        pidCase,
        access.admin.pidUser,
        "canMergeOrders",
      );
      await mergeAssistedOrders({
        pidCase,
        pidUser: item.pidUser,
        orderIds: body.orderIds || [],
        targetOrderId: body.targetOrderId,
        actorPid: access.admin.pidUser,
        idempotencyKey: body.idempotencyKey || assistanceId("IK"),
      });
      await prisma.procurement_assistance_events.create({
        data: {
          pidEvent: assistanceId("PE"),
          pidCase,
          pidOrder: body.targetOrderId,
          actorType: "ADMIN",
          actorPid: access.admin.pidUser,
          eventType: "ORDERS_MERGED",
          detailsJson: { orderIds: body.orderIds },
        },
      });
    } else throw new Error("Unsupported action.");
    return NextResponse.json({ statusx: "SUCCESS" });
  } catch (error) {
    return NextResponse.json(
      {
        statusx: "FAILED",
        message:
          error instanceof Error
            ? error.message
            : "Unable to update assistance request.",
      },
      { status: 409 },
    );
  }
}

export const PATCH = withAdminActivity('/api/procurement/assistance/[pidCase]', activityPATCH);
