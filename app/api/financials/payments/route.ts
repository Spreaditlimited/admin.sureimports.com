import { reportingPreview } from "@/lib/financials/preview";
import {
  isPaymentPeriod,
  paymentRange,
  normalizedPaymentStatus,
  summarizePaidVolume,
} from "@/lib/financials/payment-policy";
import { paidRefundLedgerRows } from "@/lib/refunds/ledger";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseInvoiceLinkedRequestId } from "@/lib/invoiceLinkedService";

function legacyStatus(value: string | null): FinancialPaymentRow["status"] {
  return normalizedPaymentStatus(value) as FinancialPaymentRow["status"];
}

type FinancialPaymentRow = {
  id: string;
  source:
    | "legacy_payments"
    | "invoice_payments"
    | "invoice_payment_claims"
    | "payment_ledger"
    | "refunds";
  direction?: "IN" | "OUT";
  status:
    | "PENDING"
    | "COMPLETED"
    | "FAILED"
    | "REFUNDED"
    | "REVERSED"
    | "DISPUTED"
    | "CHARGEBACK"
    | "CANCELLED";
  amount: number;
  currency: string;
  settlementAmount?: number | null;
  settlementCurrency?: string | null;
  paymentMethod: string;
  reference: string;
  serviceName: string;
  serviceType:
    | "CORPORATE_GIFT"
    | "INVOICE"
    | "ORDER"
    | "PAY_SUPPLIER"
    | "LINESCOUT"
    | "OTHER"
    | "REFUND";
  links: Array<{ label: string; href: string }>;
  customer: {
    pidUser: string;
    name: string;
    email: string;
    phone: string;
  };
  createdAt: string;
};

function ledgerStatus(value: string): FinancialPaymentRow["status"] {
  const status = value.trim().toUpperCase();
  if (status === "COMPLETED") return "COMPLETED";
  if (status === "FAILED") return "FAILED";
  if (status === "REFUNDED") return "REFUNDED";
  if (status === "REVERSED") return "REVERSED";
  if (status === "DISPUTED") return "DISPUTED";
  if (status === "CHARGEBACK") return "CHARGEBACK";
  if (status === "CANCELLED" || status === "CANCELED") return "CANCELLED";
  return "PENDING";
}

export async function GET(request: NextRequest) {
  const access = await requireAdminServiceAccess("dashboard", "view");
  if (!access.ok) return access.response;
  try {
    const { searchParams } = new URL(request.url);
    const period = (searchParams.get("period") || "all").toLowerCase();
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");

    if (!isPaymentPeriod(period))
      return NextResponse.json(
        { statusx: "ERROR", message: "Choose a valid payment period." },
        { status: 400 },
      );
    let range;
    try {
      range = paymentRange(period, new Date(), startDate, endDate);
    } catch (error) {
      return NextResponse.json(
        { statusx: "ERROR", message: (error as Error).message },
        { status: 400 },
      );
    }
    const dates = {
      ...(range.from ? { gte: range.from } : {}),
      ...(range.to ? { lt: range.to } : {}),
    };
    const hasDates = !!(range.from || range.to);

    const [
      legacyPayments,
      invoicePayments,
      pendingClaims,
      centralLedger,
      exchangeRate,
    ] = await Promise.all([
      prisma.payments.findMany({
        where: hasDates ? { createdAt: dates } : {},
        orderBy: { createdAt: "desc" },
        select: {
          pidPayment: true,
          pidUser: true,
          payerName: true,
          payerEmail: true,
          txID: true,
          txRef: true,
          amount: true,
          currency: true,
          paymentStatus: true,
          paymentType: true,
          serviceID: true,
          serviceName: true,
          createdAt: true,
        },
      }),
      prisma.invoice_payments.findMany({
        where: hasDates ? { paidAt: dates } : {},
        orderBy: { paidAt: "desc" },
        select: {
          pidInvoicePayment: true,
          pidUser: true,
          amount: true,
          currency: true,
          paymentMethod: true,
          reference: true,
          paidAt: true,
          user: {
            select: {
              pidUser: true,
              userFirstname: true,
              userLastname: true,
              userEmail: true,
              userPhone: true,
            },
          },
          invoice: {
            select: {
              pidInvoice: true,
              invoiceNumber: true,
              linkedRequestId: true,
              customerName: true,
              customerEmail: true,
              customerPhone: true,
            },
          },
        },
      }),
      prisma.invoice_payment_claims.findMany({
        where: {
          status: "PENDING_CONFIRMATION",
          ...(hasDates ? { claimedAt: dates } : {}),
        },
        orderBy: { claimedAt: "desc" },
        select: {
          pidClaim: true,
          pidUser: true,
          claimedAmount: true,
          currency: true,
          paymentReference: true,
          claimedAt: true,
          invoice: {
            select: {
              pidInvoice: true,
              invoiceNumber: true,
              linkedRequestId: true,
              customerName: true,
              customerEmail: true,
              customerPhone: true,
              pidUser: true,
            },
          },
          user: {
            select: {
              pidUser: true,
              userFirstname: true,
              userLastname: true,
              userEmail: true,
              userPhone: true,
            },
          },
        },
      }),
      prisma.payment_ledger_entries.findMany({
        where: {
          sourceSystem: "LINESCOUT",
          ...(hasDates ? { occurredAt: dates } : {}),
        },
        orderBy: { occurredAt: "desc" },
        select: {
          pidLedgerEntry: true,
          status: true,
          originalAmount: true,
          originalCurrency: true,
          settlementAmount: true,
          settlementCurrency: true,
          provider: true,
          providerReference: true,
          sourcePaymentId: true,
          purpose: true,
          customerReference: true,
          occurredAt: true,
        },
      }),
      prisma.exchange_rate.findUnique({
        where: { id: 1 },
        select: { exNairaToDollar: true, exYuanToDollar: true },
      }),
    ]);
    // Check mirrors globally, including legacy rows outside the chosen date range.
    const mirrors = invoicePayments.length
      ? await prisma.payments.findMany({
          where: {
            txID: { in: invoicePayments.map((p) => p.pidInvoicePayment) },
          },
          select: { txID: true },
        })
      : [];
    const legacyUserIds = Array.from(
      new Set(legacyPayments.map((p) => p.pidUser).filter(Boolean)),
    );
    const legacyServiceIds = Array.from(
      new Set(
        legacyPayments
          .map((p) => p.serviceID)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const [
      legacyInvoices,
      legacyOrders,
      legacyPaySupplierRequests,
      legacyUsers,
    ] = await Promise.all([
      legacyServiceIds.length
        ? prisma.invoices.findMany({
            where: { pidInvoice: { in: legacyServiceIds } },
            select: {
              pidInvoice: true,
              invoiceNumber: true,
              linkedRequestId: true,
            },
          })
        : [],
      legacyServiceIds.length
        ? prisma.orders.findMany({
            where: { pidOrder: { in: legacyServiceIds } },
            select: { pidOrder: true },
          })
        : [],
      legacyServiceIds.length
        ? prisma.pay_supplier.findMany({
            where: { pidPaySupplier: { in: legacyServiceIds } },
            select: { pidPaySupplier: true, status: true, supplierName: true },
          })
        : [],
      legacyUserIds.length
        ? prisma.users.findMany({
            where: { pidUser: { in: legacyUserIds } },
            select: {
              pidUser: true,
              userFirstname: true,
              userLastname: true,
              userEmail: true,
              userPhone: true,
            },
          })
        : [],
    ]);
    const usersByPid = new Map(legacyUsers.map((u) => [u.pidUser, u]));
    const invoiceByPid = new Map(
      legacyInvoices.map((inv) => [inv.pidInvoice, inv]),
    );
    const orderIdSet = new Set(legacyOrders.map((o) => o.pidOrder));
    const paySupplierByPid = new Map(
      legacyPaySupplierRequests.map((request) => [
        request.pidPaySupplier,
        request,
      ]),
    );

    const legacyRows: FinancialPaymentRow[] = legacyPayments.map((row) => {
      const status = legacyStatus(row.paymentStatus);
      const user = usersByPid.get(row.pidUser);
      const userName = [user?.userFirstname, user?.userLastname]
        .filter(Boolean)
        .join(" ")
        .trim();
      const linkedInvoice = row.serviceID
        ? invoiceByPid.get(row.serviceID)
        : null;
      const links: Array<{ label: string; href: string }> = [];
      let serviceType: FinancialPaymentRow["serviceType"] = "OTHER";
      let serviceName = row.serviceName || "Legacy Payment";

      if (linkedInvoice) {
        const link = parseInvoiceLinkedRequestId(linkedInvoice.linkedRequestId);
        serviceType =
          link.type === "corporate-gift" ? "CORPORATE_GIFT" : "INVOICE";
        serviceName =
          link.type === "corporate-gift"
            ? `Corporate Sourcing Payment - ${linkedInvoice.invoiceNumber}`
            : `Invoice Payment - ${linkedInvoice.invoiceNumber}`;
        links.push({
          label: "Invoice",
          href: `/dashboard/invoicing/${linkedInvoice.pidInvoice}`,
        });
        if (link.type === "corporate-gift") {
          links.push({
            label: "Sourcing Request",
            href: `/dashboard/corporate-sourcing?pidRequest=${link.id}`,
          });
        }
        if (link.type === "shipping-only") {
          links.push({
            label: "Shipping Request",
            href: `/dashboard/shipping-only?pidRequest=${link.id}`,
          });
        }
      } else if (row.serviceID && orderIdSet.has(row.serviceID)) {
        serviceType = "ORDER";
        links.push({
          label: "Order",
          href: `/dashboard/procurement?pidOrder=${row.serviceID}`,
        });
      } else if (row.serviceID && paySupplierByPid.has(row.serviceID)) {
        const request = paySupplierByPid.get(row.serviceID);
        serviceType = "PAY_SUPPLIER";
        serviceName = `Pay Supplier - ${request?.supplierName || row.serviceID}`;
        links.push({
          label: "Pay Supplier Request",
          href: `/dashboard/pay-supplier?status=${request?.status || "paid-supplier"}`,
        });
      }

      return {
        id: row.pidPayment,
        source: "legacy_payments",
        status,
        amount: Number(row.amount || 0),
        currency: row.currency || "NGN",
        paymentMethod: row.paymentType || "UNKNOWN",
        reference: row.txRef || row.txID,
        serviceName,
        serviceType,
        links,
        customer: {
          pidUser: row.pidUser,
          name: row.payerName || userName || "Unknown Customer",
          email: row.payerEmail || user?.userEmail || "N/A",
          phone: user?.userPhone || "N/A",
        },
        createdAt: row.createdAt?.toISOString() || "",
      };
    });

    const mirroredInvoicePaymentIds = new Set(mirrors.map((p) => p.txID));

    const invoiceRows: FinancialPaymentRow[] = invoicePayments
      .filter((row) => !mirroredInvoicePaymentIds.has(row.pidInvoicePayment))
      .map((row) => {
        const userName = [row.user?.userFirstname, row.user?.userLastname]
          .filter(Boolean)
          .join(" ")
          .trim();
        const link = parseInvoiceLinkedRequestId(row.invoice?.linkedRequestId);
        const isCorporateGift = link.type === "corporate-gift";
        return {
          id: row.pidInvoicePayment,
          source: "invoice_payments",
          status: "COMPLETED",
          amount: Number(row.amount || 0),
          currency: row.currency || "NGN",
          paymentMethod: row.paymentMethod,
          reference: row.reference || row.pidInvoicePayment,
          serviceName: isCorporateGift
            ? `Corporate Sourcing Payment - ${row.invoice?.invoiceNumber || ""}`.trim()
            : `Invoice Payment - ${row.invoice?.invoiceNumber || ""}`.trim(),
          serviceType: isCorporateGift ? "CORPORATE_GIFT" : "INVOICE",
          links: [
            {
              label: "Invoice",
              href: `/dashboard/invoicing/${row.invoice?.pidInvoice}`,
            },
            ...(link.type === "corporate-gift"
              ? [
                  {
                    label: "Sourcing Request",
                    href: `/dashboard/corporate-sourcing?pidRequest=${link.id}`,
                  },
                ]
              : []),
            ...(link.type === "shipping-only"
              ? [
                  {
                    label: "Shipping Request",
                    href: `/dashboard/shipping-only?pidRequest=${link.id}`,
                  },
                ]
              : []),
          ],
          customer: {
            pidUser: row.pidUser,
            name: row.invoice?.customerName || userName || "Invoice Customer",
            email: row.invoice?.customerEmail || row.user?.userEmail || "N/A",
            phone: row.invoice?.customerPhone || row.user?.userPhone || "N/A",
          },
          createdAt: row.paidAt.toISOString(),
        };
      });

    const pendingClaimRows: FinancialPaymentRow[] = pendingClaims.map((row) => {
      const userName = [row.user?.userFirstname, row.user?.userLastname]
        .filter(Boolean)
        .join(" ")
        .trim();
      const link = parseInvoiceLinkedRequestId(row.invoice?.linkedRequestId);
      const isCorporateGift = link.type === "corporate-gift";
      return {
        id: row.pidClaim,
        source: "invoice_payment_claims",
        status: "PENDING",
        amount: Number(row.claimedAmount || 0),
        currency: row.currency || "NGN",
        paymentMethod: "CUSTOMER_CLAIM",
        reference: row.paymentReference || row.pidClaim,
        serviceName: isCorporateGift
          ? `Corporate Sourcing Claim - ${row.invoice?.invoiceNumber || ""}`.trim()
          : `Invoice Claim - ${row.invoice?.invoiceNumber || ""}`.trim(),
        serviceType: isCorporateGift ? "CORPORATE_GIFT" : "INVOICE",
        links: [
          {
            label: "Invoice",
            href: `/dashboard/invoicing/${row.invoice?.pidInvoice}`,
          },
          ...(link.type === "corporate-gift"
            ? [
                {
                  label: "Sourcing Request",
                  href: `/dashboard/corporate-sourcing?pidRequest=${link.id}`,
                },
              ]
            : []),
          ...(link.type === "shipping-only"
            ? [
                {
                  label: "Shipping Request",
                  href: `/dashboard/shipping-only?pidRequest=${link.id}`,
                },
              ]
            : []),
        ],
        customer: {
          pidUser: row.invoice?.pidUser || row.pidUser || "N/A",
          name: row.invoice?.customerName || userName || "Invoice Customer",
          email: row.invoice?.customerEmail || row.user?.userEmail || "N/A",
          phone: row.invoice?.customerPhone || row.user?.userPhone || "N/A",
        },
        createdAt: row.claimedAt.toISOString(),
      };
    });

    const ledgerRows: FinancialPaymentRow[] = centralLedger.map((row) => ({
      id: row.pidLedgerEntry,
      source: "payment_ledger",
      status: ledgerStatus(row.status),
      amount: Number(row.originalAmount),
      settlementAmount:
        row.settlementAmount === null ? null : Number(row.settlementAmount),
      settlementCurrency: row.settlementCurrency,
      currency: row.originalCurrency,
      paymentMethod: row.provider || "UNKNOWN",
      reference: row.providerReference || row.sourcePaymentId,
      serviceName:
        row.purpose === "SHIPPING_PAYMENT"
          ? "LineScout Shipping"
          : row.purpose === "COMMITMENT_FEE"
            ? "LineScout Commitment Fee"
            : "LineScout Project Payment",
      serviceType: "LINESCOUT",
      links: [],
      customer: {
        pidUser: row.customerReference || "N/A",
        name: "LineScout customer",
        email: "Protected in LineScout",
        phone: "Protected in LineScout",
      },
      createdAt: row.occurredAt.toISOString(),
    }));

    const refundRows = await paidRefundLedgerRows(range);
    const allRows: FinancialPaymentRow[] = [
      ...legacyRows,
      ...invoiceRows,
      ...pendingClaimRows,
      ...ledgerRows,
      ...refundRows,
    ];
    const rows = allRows.sort(
      (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
    );
    const paidVolume = summarizePaidVolume(rows, {
      ngnPerUsd: Number(exchangeRate?.exNairaToDollar || 0),
      cnyPerUsd: Number(exchangeRate?.exYuanToDollar || 0),
    });

    return NextResponse.json(
      {
        statusx: "SUCCESS",
        summary: {
          total: rows.length,
          paidVolume,
          pending: rows.filter((r) => r.status === "PENDING").length,
          completed: rows.filter((r) => r.status === "COMPLETED").length,
        },
        rows,
        generatedAt: new Date().toISOString(),
        preview: reportingPreview(),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error: any) {
    return NextResponse.json(
      {
        statusx: "ERROR",
        message: "Failed to fetch financial payments",
        error: error.message,
      },
      { status: 500 },
    );
  }
}
