import { partnerShippingBasis, validatePartnerShippingInvoice, savePartnerShippingQuantity } from '@/lib/partner-core/shipping-invoice';
import {
  assertShopInvoiceAmounts,
  prepareInvoiceItems,
  hasShopLines,
  InvoiceShopError,
} from "@/lib/invoicing/shop-products";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { withAdminActivity } from "@/lib/activity/route";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  canAdminAccessInvoiceCreatedBy,
  canTransitionStatus,
  derivePaymentStatus,
  requireAdmin,
  syncOverdueInvoices,
  toMoneyInput,
  unauthorized,
  writeAuditLog,
} from "../../_lib/invoicing";
import { parseInvoiceLinkedRequestId } from "@/lib/invoiceLinkedService";
import { getUserBusinessName } from "@/lib/userBusinessName";
import { resolveInvoiceCustomerIdentity } from "@/lib/invoicing/invoiceCustomer";
import { reverseAffiliateConversions } from "@/lib/affiliate/reversals";
import { recordPaidShippingCommission } from "@/lib/affiliate/shippingCommissions";
import { sendAffiliateAccountNotification } from "@/lib/affiliate/emailNotifications";

async function recordCommissionForPaidInvoice(
  pidInvoice: string,
  invoiceNumber: string,
  grandTotal: Prisma.Decimal,
) {
  const entry = await prisma.$transaction((tx) =>
    recordPaidShippingCommission(tx, { pidInvoice, grossAmount: grandTotal }),
  );
  if (!entry) return;
  await sendAffiliateAccountNotification({
    affiliateId: entry.snapshot.affiliateId,
    eventKey: `commission:recorded:${entry.conversion.pidConversion}`,
    eventType: "COMMISSION_RECORDED",
    subject: "A shipping commission was recorded",
    title: "Ship with Us commission recorded",
    message:
      "A shipping request you own has been fully paid. Your unit-based commission is now pending review.",
    facts: [
      { label: "Invoice", value: invoiceNumber },
      {
        label: "Quantity",
        value: `${Number(entry.snapshot.eligibleQuantity)} ${entry.snapshot.billingUnit}`,
      },
      {
        label: "Commission",
        value: `${entry.snapshot.commissionCurrency} ${Number(entry.snapshot.commissionAmount).toLocaleString()}`,
      },
    ],
    actionLabel: "View commission ledger",
    actionPath: "/dashboard/earnings",
  });
}

function canEditInvoiceFinancials(status: string) {
  return ["DRAFT", "ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(
    String(status || "").toUpperCase(),
  );
}

function deriveEditedInvoiceStatus(
  existingStatus: string,
  amountPaid: number,
  grandTotal: number,
) {
  if (String(existingStatus || "").toUpperCase() === "DRAFT") return "DRAFT";
  const paymentStatus = derivePaymentStatus(amountPaid, grandTotal);
  if (
    paymentStatus === "ISSUED" &&
    String(existingStatus || "").toUpperCase() === "OVERDUE"
  ) {
    return "OVERDUE";
  }
  return paymentStatus;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ pidInvoice: string }> },
) {
  try {
    const admin = await requireAdmin();
    if (!admin) return unauthorized();

    const { pidInvoice } = await params;
    await syncOverdueInvoices(pidInvoice);

    const invoice = await prisma.invoices.findUnique({
      where: { pidInvoice },
      include: {
        items: true,
        payments: {
          orderBy: { paidAt: "desc" },
        },
        paymentClaims: {
          where: { status: "PENDING_CONFIRMATION" },
          orderBy: { claimedAt: "asc" },
          select: {
            pidClaim: true,
            claimedAmount: true,
            currency: true,
            paymentReference: true,
            note: true,
            claimedAt: true,
            status: true,
          },
        },
        receipts: {
          orderBy: { issuedAt: "desc" },
        },
        auditLogs: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
        user: {
          select: {
            pidUser: true,
            userFirstname: true,
            userLastname: true,
            userEmail: true,
            userPhone: true,
            phone: true,
            address: true,
            userShippingAddress: true,
            userShippingAddress2: true,
            userState: true,
            userCountry: true,
            country: true,
          },
        },
        quotation: {
          select: {
            pidQuotation: true,
            quotationNumber: true,
            customerName: true,
            status: true,
          },
        },
        affiliateCommission: {
          include: { affiliate: { select: { referralCode: true } } },
        },
      },
    });

    if (!invoice) {
      return NextResponse.json(
        { statusx: "ERROR", message: "Invoice not found" },
        { status: 404 },
      );
    }
    if (
      !(await canAdminAccessInvoiceCreatedBy(admin, invoice.createdByPidUser))
    ) {
      return NextResponse.json(
        { statusx: "ERROR", message: "Forbidden" },
        { status: 403 },
      );
    }

    let enrichedInvoice: any = invoice;
    const link = parseInvoiceLinkedRequestId(invoice.linkedRequestId);
    if (link.type === "corporate-gift") {
      const gift = await prisma.corporate_gift_request.findUnique({
        where: { pidRequest: link.id },
        select: {
          businessName: true,
          contactPersonFullName: true,
          contactEmail: true,
        },
      });

      if (gift) {
        enrichedInvoice = {
          ...invoice,
          customerName:
            invoice.customerName ||
            gift.businessName ||
            gift.contactPersonFullName,
          customerBusinessName:
            invoice.customerBusinessName || gift.businessName || null,
          customerContactName:
            invoice.customerContactName || gift.contactPersonFullName || null,
          customerEmail: invoice.customerEmail || gift.contactEmail || null,
        };
      }
    }

    const userBusinessName = await getUserBusinessName(invoice.pidUser);
    const identity = resolveInvoiceCustomerIdentity(
      enrichedInvoice,
      userBusinessName,
    );
    const profileAddress = [
      invoice.user.address || invoice.user.userShippingAddress,
      invoice.user.userShippingAddress2,
      invoice.user.userState,
      invoice.user.userCountry || invoice.user.country,
    ]
      .filter(Boolean)
      .join(", ");
    enrichedInvoice = {
      ...enrichedInvoice,
      customerName: identity.billedToName,
      customerBusinessName: identity.businessName,
      customerContactName: identity.contactName,
      customerPhone:
        enrichedInvoice.customerPhone ||
        invoice.user.userPhone ||
        invoice.user.phone ||
        null,
      customerAddress:
        enrichedInvoice.customerAddress || profileAddress || null,
    };

    const partnerLink = parseInvoiceLinkedRequestId(invoice.linkedRequestId);
    if(partnerLink.type==='shipping-only')enrichedInvoice={...enrichedInvoice,partnerShipping:await partnerShippingBasis(prisma,partnerLink.id,invoice.pidUser,pidInvoice)};
    return NextResponse.json({ statusx: "SUCCESS", data: enrichedInvoice });
  } catch (error: any) {
    return NextResponse.json(
      {
        statusx: "ERROR",
        message: "Failed to fetch invoice",
        error: error.message,
      },
      { status: 500 },
    );
  }
}

async function activityPATCH(
  request: NextRequest,
  { params }: { params: Promise<{ pidInvoice: string }> },
) {
  try {
    const admin = await requireAdmin();
    if (!admin) return unauthorized();

    const { pidInvoice } = await params;
    const body = await request.json();

    const existing = await prisma.invoices.findUnique({
      where: { pidInvoice },
      include: { items: true },
    });
    if (existing?.linkedRequestId?.startsWith("vehicle:"))
      return NextResponse.json(
        {
          message:
            "Vehicle quotations are fixed order snapshots. Manage this order in the Vehicles workspace.",
        },
        { status: 409 },
      );
    if (existing?.linkedRequestId?.startsWith("wholesale-carton:"))
      return NextResponse.json(
        {
          message:
            "This invoice is fixed to the customer-approved wholesale quote. Create a new quote if pricing changes.",
        },
        { status: 409 },
      );
    if (!existing) {
      return NextResponse.json(
        { statusx: "ERROR", message: "Invoice not found" },
        { status: 404 },
      );
    }
    if (
      !(await canAdminAccessInvoiceCreatedBy(admin, existing.createdByPidUser))
    ) {
      return NextResponse.json(
        { statusx: "ERROR", message: "Forbidden" },
        { status: 403 },
      );
    }

    // WAREHOUSE_FINANCE_PERMISSION
    if(existing.notes?.includes('WAREHOUSE_QUOTE:')){const access=await requireAdminServiceAccess('invoicing','edit');if(!access.ok)return access.response;if(['PAID','PARTIALLY_PAID'].includes(body.status))return NextResponse.json({message:'Record the invoice payment through the existing payment controls.'},{status:409});}
    // WAREHOUSE_QUOTE_LOCK: amounts are accepted in the warehouse record, not edited independently.
    const [warehouseQuote]=await prisma.$queryRaw<Array<{quoteId:string}>>`SELECT quoteId FROM warehouse_invoice_links WHERE invoiceId=${pidInvoice}`;
    if(warehouseQuote&&['items','currency','pidUser','grandTotal','subtotal','discountTotal','taxTotal','linkedRequestId','notes'].some(key=>body[key]!==undefined))return NextResponse.json({statusx:'ERROR',message:'This invoice is tied to an agreed warehouse quote. Change the shipping plan through the warehouse workflow.'},{status:409});
    const containsShopProducts =
      hasShopLines(existing.items) ||
      (Array.isArray(body.items) && hasShopLines(body.items));
    if (containsShopProducts) {
      const access = await requireAdminServiceAccess("invoicing", "edit");
      if (!access.ok) return access.response;
      if (body.status === "PAID" || body.status === "PARTIALLY_PAID")
        throw new InvoiceShopError(
          "Record or confirm a payment to update this shop invoice.",
        );
      if (Array.isArray(body.items) && Number(existing.amountPaid) > 0)
        throw new InvoiceShopError(
          "Shop invoice items are fixed after the first payment. Contact the team to reconcile changes.",
          409,
        );
    }
    const data: any = {
      updatedByPidUser: admin.pidUser,
    };

    if (body.headerSnapshot !== undefined)
      data.headerSnapshot = body.headerSnapshot || null;
    if (body.footerSnapshot !== undefined)
      data.footerSnapshot = body.footerSnapshot || null;
    if (body.customerBusinessName !== undefined)
      data.customerBusinessName = body.customerBusinessName || null;
    if (body.customerContactName !== undefined)
      data.customerContactName = body.customerContactName || null;
    if (body.customerEmail !== undefined)
      data.customerEmail = body.customerEmail || null;
    if (body.customerPhone !== undefined)
      data.customerPhone = body.customerPhone || null;
    if (body.customerAddress !== undefined)
      data.customerAddress = body.customerAddress || null;
    if (body.customerNotes !== undefined)
      data.customerNotes = body.customerNotes || null;
    if (body.notes !== undefined) data.notes = body.notes || null;
    if (body.pidQuotation !== undefined) {
      const nextPidQuotation = String(body.pidQuotation || "").trim() || null;
      if (nextPidQuotation) {
        const quotation = await prisma.quotation_builder_documents.findUnique({
          where: { pidQuotation: nextPidQuotation },
          select: { pidUser: true },
        });
        if (!quotation) {
          return NextResponse.json(
            { statusx: "ERROR", message: "Selected quotation was not found." },
            { status: 400 },
          );
        }
        if (quotation.pidUser && quotation.pidUser !== existing.pidUser) {
          return NextResponse.json(
            {
              statusx: "ERROR",
              message:
                "The selected quotation belongs to a different customer account.",
            },
            { status: 400 },
          );
        }
      }
      data.pidQuotation = nextPidQuotation;
    }
    if (
      body.customerBusinessName !== undefined ||
      body.customerContactName !== undefined
    ) {
      data.customerName =
        String(
          body.customerBusinessName ||
            body.customerContactName ||
            existing.customerName ||
            "",
        ).trim() || null;
    }
    if (body.dueAt !== undefined)
      data.dueAt = body.dueAt ? new Date(body.dueAt) : null;

    if (body.status !== undefined) {
      if (!canTransitionStatus(existing.status, body.status)) {
        return NextResponse.json(
          {
            statusx: "ERROR",
            message: `Invalid status transition from ${existing.status} to ${body.status}`,
          },
          { status: 400 },
        );
      }
      data.status = body.status;
      if (body.status === "PAID") data.paidAt = new Date();
    }

    if (Array.isArray(body.items)) {
      if (!canEditInvoiceFinancials(existing.status)) {
        return NextResponse.json(
          {
            statusx: "ERROR",
            message: `Line items cannot be edited while invoice is ${existing.status}`,
          },
          { status: 400 },
        );
      }

      if (body.items.length === 0) {
        return NextResponse.json(
          { statusx: "ERROR", message: "At least one line item is required" },
          { status: 400 },
        );
      }

      const newItems = await prepareInvoiceItems(
        prisma,
        body.items,
        existing.currency,
        Boolean(
          existing.linkedRequestId ||
          body.pidQuotation ||
          existing.pidQuotation,
        ),
        existing.items,
      );
      const partnerLink = parseInvoiceLinkedRequestId(existing.linkedRequestId);
      const partnerShipping = partnerLink.type==='shipping-only' ? await validatePartnerShippingInvoice(prisma,{id:partnerLink.id,pidUser:existing.pidUser,pidInvoice,currency:existing.currency,items:newItems,quantity:body.partnerShippingQuantity}) : null;
      if(partnerShipping&&Number(existing.amountPaid)>0)throw new InvoiceShopError('Partner shipping quantities are fixed after a payment. Reconcile the payment before changing them.',409);
      const subtotalNum = newItems.reduce(
        (sum, item) => sum + Number(item.lineTotal),
        0,
      );

      const discount =
        Number(body.discountTotal ?? existing.discountTotal ?? 0) || 0;
      const tax = Number(body.taxTotal ?? existing.taxTotal ?? 0) || 0;
      const grandTotalNum = subtotalNum - discount + tax;
      if (hasShopLines(body.items) && grandTotalNum <= 0)
        throw new InvoiceShopError(
          "A shop invoice must have a positive balance.",
        );
      if (grandTotalNum < 0) {
        return NextResponse.json(
          { statusx: "ERROR", message: "Grand total cannot be negative" },
          { status: 400 },
        );
      }

      data.subtotal = toMoneyInput(subtotalNum);
      data.discountTotal = toMoneyInput(discount);
      data.taxTotal = toMoneyInput(tax);
      data.grandTotal = toMoneyInput(grandTotalNum);

      const currentAmountPaid = Number(existing.amountPaid || 0);
      data.balanceDue = toMoneyInput(
        Math.max(grandTotalNum - currentAmountPaid, 0),
      );
      data.status = deriveEditedInvoiceStatus(
        existing.status,
        currentAmountPaid,
        grandTotalNum,
      );
      data.paidAt =
        data.status === "PAID" ? existing.paidAt || new Date() : null;

      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM invoices WHERE pidInvoice=${pidInvoice} FOR UPDATE`;
        const fresh = await tx.invoices.findUniqueOrThrow({
          where: { pidInvoice },
        });
        if (fresh.updatedAt.getTime() !== existing.updatedAt.getTime())
          throw new InvoiceShopError(
            "The invoice changed while saving. Refresh before retrying.",
            409,
          );
        if(partnerShipping&&partnerLink.type==='shipping-only')await savePartnerShippingQuantity(tx,partnerLink.id,existing.pidUser,pidInvoice,partnerShipping.quantity);
        await tx.invoice_items.deleteMany({ where: { pidInvoice } });
        await tx.invoices.update({ where: { pidInvoice }, data });
        await tx.invoice_items.createMany({
          data: newItems.map((item) => ({ ...item, pidInvoice })),
        });
      });

      await writeAuditLog({
        pidInvoice,
        pidUser: admin.pidUser,
        action:
          existing.status === "DRAFT"
            ? "INVOICE_UPDATED_ITEMS"
            : "ISSUED_INVOICE_UPDATED_ITEMS",
        oldStatus: existing.status,
        newStatus: data.status,
        metadata: JSON.stringify({
          previousGrandTotal: String(existing.grandTotal),
          newGrandTotal: toMoneyInput(grandTotalNum),
          previousBalanceDue: String(existing.balanceDue),
          newBalanceDue: data.balanceDue,
          amountPaid: toMoneyInput(currentAmountPaid),
        }),
      });

      const updated = await prisma.invoices.findUnique({
        where: { pidInvoice },
        include: { items: true },
      });
      if (updated?.status === "PAID" && existing.status !== "PAID")
        await recordCommissionForPaidInvoice(
          pidInvoice,
          existing.invoiceNumber,
          updated.grandTotal,
        );
      return NextResponse.json({ statusx: "SUCCESS", data: updated });
    }

    const updated = await prisma.invoices.update({
      where: { pidInvoice },
      data,
    });

    if (body.status === "CANCELLED") {
      await prisma.invoice_affiliate_commission_snapshots.updateMany({
        where: { pidInvoice },
        data: { status: "VOIDED" },
      });
      await reverseAffiliateConversions({
        externalOrderReference: `shipping-invoice:${pidInvoice}`,
        reason: `Invoice ${existing.invoiceNumber} was cancelled.`,
        reversalReference: `invoice-cancelled:${pidInvoice}`,
      });
    }
    if (updated.status === "PAID" && existing.status !== "PAID")
      await recordCommissionForPaidInvoice(
        pidInvoice,
        existing.invoiceNumber,
        updated.grandTotal,
      );

    await writeAuditLog({
      pidInvoice,
      pidUser: admin.pidUser,
      action: "INVOICE_UPDATED",
      oldStatus: existing.status,
      newStatus: updated.status,
      metadata: JSON.stringify({ changedFields: Object.keys(data) }),
    });

    return NextResponse.json({ statusx: "SUCCESS", data: updated });
  } catch (error: any) {
    if (error instanceof InvoiceShopError)
      return NextResponse.json(
        { statusx: "ERROR", message: error.message },
        { status: error.status },
      );
    return NextResponse.json(
      {
        statusx: "ERROR",
        message: "Failed to update invoice",
        error: error.message,
      },
      { status: 500 },
    );
  }
}

export const PATCH = withAdminActivity(
  "/api/invoicing/invoices/[pidInvoice]",
  activityPATCH,
);
