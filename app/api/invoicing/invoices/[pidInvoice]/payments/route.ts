import {syncWarehouseInvoicePayment} from "@/lib/warehouse/payments";
import { fulfilPaidInvoiceShopItems } from '@/lib/invoicing/shop-products';
import { withAdminActivity } from '@/lib/activity/route';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  canAdminAccessInvoiceCreatedBy,
  createOrGetInvoiceAccessToken,
  createUniqueReceiptNumber,
  derivePaymentStatus,
  generatePid,
  requireAdmin,
  toMoneyInput,
  unauthorized,
} from '../../../_lib/invoicing';
import { getCustomerInvoiceBaseUrl } from '../../../_lib/customerInvoiceBaseUrl';
import { sendReceiptNotification } from '@/lib/notifications/invoicing';
import { parseInvoiceLinkedRequestId } from '@/lib/invoiceLinkedService';
import { markWholesaleCartonPaid } from '@/lib/wholesaleCartonLifecycle';
import {
  appendBusinessName,
  getUserBusinessName,
} from '@/lib/userBusinessName';
import { recordPaidShippingCommission } from '@/lib/affiliate/shippingCommissions';
import { sendAffiliateAccountNotification } from '@/lib/affiliate/emailNotifications';

async function activityPOST(
  request: NextRequest,
  { params }: { params: Promise<{ pidInvoice: string }> },
) {
  try {
    const admin = await requireAdmin();
    if (!admin) return unauthorized();

    const { pidInvoice } = await params;
    const body = await request.json();
    const { amount, paymentMethod, reference, note, paidAt } = body;
    const ignorePendingClaims = body?.ignorePendingClaims === true;
    const paymentReference =
      typeof reference === 'string' && reference.trim()
        ? reference.trim()
        : null;

    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return NextResponse.json(
        { statusx: 'ERROR', message: 'Valid payment amount is required' },
        { status: 400 },
      );
    }
    if (!paymentMethod) {
      return NextResponse.json(
        { statusx: 'ERROR', message: 'paymentMethod is required' },
        { status: 400 },
      );
    }

    const invoice = await prisma.invoices.findUnique({ where: { pidInvoice } });
    if (invoice?.linkedRequestId?.startsWith('vehicle:'))
      return NextResponse.json(
        {
          message:
            'Review and confirm vehicle payment claims from the Vehicles workspace.',
        },
        { status: 409 },
      );
    if (!invoice) {
      return NextResponse.json(
        { statusx: 'ERROR', message: 'Invoice not found' },
        { status: 404 },
      );
    }
    if (
      !(await canAdminAccessInvoiceCreatedBy(admin, invoice.createdByPidUser))
    ) {
      return NextResponse.json(
        { statusx: 'ERROR', message: 'Forbidden' },
        { status: 403 },
      );
    }

    if (invoice.status === 'DRAFT' || invoice.status === 'CANCELLED') {
      return NextResponse.json(
        {
          statusx: 'ERROR',
          message: `Cannot record payment for invoice in ${invoice.status} status`,
        },
        { status: 400 },
      );
    }

    if (!ignorePendingClaims) {
      const pendingClaims = await prisma.invoice_payment_claims.findMany({
        where: {
          pidInvoice,
          status: 'PENDING_CONFIRMATION',
        },
        orderBy: { claimedAt: 'asc' },
        select: {
          pidClaim: true,
          claimedAmount: true,
          currency: true,
          paymentReference: true,
          note: true,
          claimedAt: true,
          status: true,
        },
      });

      if (pendingClaims.length > 0) {
        return NextResponse.json(
          {
            statusx: 'PENDING_PAYMENT_CLAIM',
            code: 'PENDING_PAYMENT_CLAIM',
            message:
              'A pending payment claim exists for this invoice. Confirm the claim or explicitly record a separate payment.',
            data: { paymentClaims: pendingClaims },
          },
          { status: 409 },
        );
      }
    }

    const amountNum = Number(amount);
    const grandTotal = Number(invoice.grandTotal);
    const currentPaid = Number(invoice.amountPaid);
    const newPaid = currentPaid + amountNum;

    if (newPaid - grandTotal > 0.0001) {
      return NextResponse.json(
        { statusx: 'ERROR', message: 'Payment exceeds outstanding balance' },
        { status: 400 },
      );
    }

    const newBalance = Math.max(grandTotal - newPaid, 0);
    const newStatus = derivePaymentStatus(newPaid, grandTotal);

    const pidInvoicePayment = generatePid('IVP');
    const receiptNumber = await createUniqueReceiptNumber();

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invoices WHERE pidInvoice = ${pidInvoice} FOR UPDATE`;
      const currentInvoice = await tx.invoices.findUniqueOrThrow({
        where: { pidInvoice },
      });
      if (currentInvoice.updatedAt.getTime() !== invoice.updatedAt.getTime()) {
        throw new Error(
          'The invoice changed while recording payment. Refresh the invoice and check its payments before retrying.',
        );
      }
      const payment = await tx.invoice_payments.create({
        data: {
          pidInvoicePayment,
          pidInvoice,
          pidUser: invoice.pidUser,
          amount: toMoneyInput(amountNum),
          currency: invoice.currency,
          paymentMethod,
          reference: paymentReference,
          note: note || null,
          paidAt: paidAt ? new Date(paidAt) : new Date(),
          recordedByPidUser: admin.pidUser,
        },
      });
      const legacyTxRef = paymentReference || pidInvoicePayment;
      await tx.payments.create({
        data: {
          pidPayment: generatePid('PMT'),
          pidUser: invoice.pidUser,
          payerName: invoice.customerName || 'Invoice Customer',
          payerEmail: invoice.customerEmail || null,
          txID: pidInvoicePayment,
          txRef: legacyTxRef,
          // This row represents money already received. The invoice may still
          // be partially paid, but the individual transaction is completed.
          paymentStatus: 'PAID',
          paymentType: paymentMethod,
          currency: invoice.currency,
          amount: amountNum,
          serviceID: invoice.pidInvoice,
          serviceName: 'Invoice Payment',
          serviceDescription: `Invoice ${invoice.invoiceNumber}`,
          txDateProcesser: (paidAt
            ? new Date(paidAt)
            : new Date()
          ).toISOString(),
          txDateServer: new Date().toISOString(),
          xStatus: 'active',
        },
      });

      const updatedInvoice = await tx.invoices.update({
        where: { pidInvoice },
        data: {
          amountPaid: toMoneyInput(newPaid),
          balanceDue: toMoneyInput(newBalance),
          status: newStatus,
          paidAt: newStatus === 'PAID' ? new Date() : null,
          updatedByPidUser: admin.pidUser,
        },
      });

      if (newStatus === 'PAID') {
        await fulfilPaidInvoiceShopItems(tx, pidInvoice);
        const linkedService = parseInvoiceLinkedRequestId(
          invoice.linkedRequestId,
        );
        if (linkedService.type === 'corporate-gift') {
          await tx.corporate_gift_request.updateMany({
            where: { pidRequest: linkedService.id },
            data: { status: 'Paid' },
          });
        }
        if (linkedService.type === 'shipping-only') {
          await tx.shipping_only.updateMany({
            where: { pidShippingOnly: linkedService.id },
            data: { status: 'paid', updatedAt: new Date() },
          });
        }
        if (linkedService.type === 'wholesale-carton') {
          await markWholesaleCartonPaid(tx, linkedService.id, pidInvoice);
        }
      }

      const affiliateCommission =
        newStatus === 'PAID'
          ? await recordPaidShippingCommission(tx, {
              pidInvoice,
              grossAmount: updatedInvoice.grandTotal,
            })
          : null;

      const receipt = await tx.receipts.create({
        data: {
          pidReceipt: generatePid('RCT'),
          receiptNumber,
          pidInvoice,
          pidInvoicePayment,
          amount: toMoneyInput(amountNum),
          balanceAfter: toMoneyInput(newBalance),
          issuedAt: new Date(),
          deliveryStatus: 'PENDING',
          createdByPidUser: admin.pidUser,
        },
      });

      const matchingClaim = ignorePendingClaims
        ? null
        : await tx.invoice_payment_claims.findFirst({
            where: {
              pidInvoice,
              status: 'PENDING_CONFIRMATION',
              claimedAmount: toMoneyInput(amountNum),
              ...(paymentReference ? { paymentReference } : {}),
            },
            orderBy: { claimedAt: 'asc' },
            select: { pidClaim: true },
          });

      let approvedPaymentClaimPid: string | null = null;
      if (matchingClaim) {
        const claimApproval = await tx.invoice_payment_claims.updateMany({
          where: {
            pidClaim: matchingClaim.pidClaim,
            status: 'PENDING_CONFIRMATION',
          },
          data: {
            status: 'APPROVED',
            reviewedByPidUser: admin.pidUser,
            reviewedAt: new Date(),
            approvedInvoicePaymentPid: pidInvoicePayment,
          },
        });

        if (claimApproval.count === 1) {
          approvedPaymentClaimPid = matchingClaim.pidClaim;
          await tx.invoice_audit_logs.create({
            data: {
              pidAuditLog: generatePid('IAL'),
              pidInvoice,
              pidUser: admin.pidUser,
              action: 'CUSTOMER_PAYMENT_CLAIM_AUTO_APPROVED',
              oldStatus: invoice.status,
              newStatus,
              metadata: JSON.stringify({
                pidClaim: matchingClaim.pidClaim,
                pidInvoicePayment,
                amount: amountNum,
                paymentReference,
              }),
            },
          });
        }
      }

      await tx.invoice_audit_logs.create({
        data: {
          pidAuditLog: generatePid('IAL'),
          pidInvoice,
          pidUser: admin.pidUser,
          action: 'PAYMENT_RECORDED',
          oldStatus: invoice.status,
          newStatus,
          metadata: JSON.stringify({
            amount: amountNum,
            paymentMethod,
            reference: paymentReference,
            pidInvoicePayment,
            receiptNumber,
            approvedPaymentClaimPid,
          }),
        },
      });

      return {
        payment,
        updatedInvoice,
        receipt,
        approvedPaymentClaimPid,
        affiliateCommission,
      };
    }, {
      // Payment, linked shop orders, receipt and audit must commit together.
      // Remote database round trips can exceed Prisma's five-second default.
      maxWait: 10000,
      timeout: 30000,
    });

    if (result.affiliateCommission) {
      const entry = result.affiliateCommission;
      await sendAffiliateAccountNotification({
        affiliateId: entry.snapshot.affiliateId,
        eventKey: `commission:recorded:${entry.conversion.pidConversion}`,
        eventType: 'COMMISSION_RECORDED',
        subject: 'A shipping commission was recorded',
        title: 'Ship with Us commission recorded',
        message:
          'A shipping request you own has been fully paid. Your unit-based commission is now pending review.',
        facts: [
          { label: 'Invoice', value: invoice.invoiceNumber },
          {
            label: 'Quantity',
            value: `${Number(entry.snapshot.eligibleQuantity)} ${entry.snapshot.billingUnit}`,
          },
          {
            label: 'Rate',
            value: `${entry.snapshot.commissionCurrency} ${Number(entry.snapshot.unitRate)} / ${entry.snapshot.billingUnit}`,
          },
          {
            label: 'Commission',
            value: `${entry.snapshot.commissionCurrency} ${Number(entry.snapshot.commissionAmount).toLocaleString()}`,
          },
        ],
        actionLabel: 'View commission ledger',
        actionPath: '/dashboard/earnings',
      });
    }

    const customerEmail = invoice.customerEmail;
    if (customerEmail) {
      const businessName = await getUserBusinessName(invoice.pidUser);
      const customerName =
        appendBusinessName(invoice.customerName || 'Customer', businessName) ||
        invoice.customerName ||
        'Customer';
      const token = await createOrGetInvoiceAccessToken({
        pidInvoice,
        createdByPidUser: admin.pidUser,
      });
      const customerBaseUrl = getCustomerInvoiceBaseUrl();
      const receiptLink = `${customerBaseUrl}/receipt/${result.receipt.pidReceipt}?accessToken=${encodeURIComponent(token.accessToken)}`;

      const sent = await sendReceiptNotification({
        toEmail: customerEmail,
        customerName,
        receiptNumber: result.receipt.receiptNumber,
        invoiceNumber: invoice.invoiceNumber,
        currency: invoice.currency,
        amountReceived: amountNum,
        totalPaid: newPaid,
        balanceAfter: newBalance,
        paymentMethod,
        paymentReference,
        paidAt: result.payment.paidAt,
        receiptLink,
      })
        .then(() => true)
        .catch(() => false);

      if (sent) {
        await prisma.receipts.update({
          where: { pidReceipt: result.receipt.pidReceipt },
          data: { deliveryStatus: 'SENT', sentAt: new Date() },
        });
      }
    }

    await syncWarehouseInvoicePayment(prisma,pidInvoice).catch(()=>console.error('Warehouse invoice projection remains queued'));
    return NextResponse.json(
      { statusx: 'SUCCESS', data: result },
      { status: 201 },
    );
  } catch (error: any) {
    return NextResponse.json(
      {
        statusx: 'ERROR',
        message: 'Failed to record payment',
        error: error.message,
      },
      { status: 500 },
    );
  }
}

export const POST = withAdminActivity(
  '/api/invoicing/invoices/[pidInvoice]/payments',
  activityPOST,
);
