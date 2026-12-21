import { withAdminActivity } from '@/lib/activity/route';
import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { ensureShopReceipt, receiptDevices } from "@/lib/shop/receipts";
import { shopReceiptPdf } from "@/lib/shop/receipt-pdf";
import { DeviceError } from "@/lib/shop/device-policy";
export const runtime = "nodejs";
 async function activityGET(
  _request: Request,
  { params }: { params: Promise<{ saleId: string }> },
) {
  try {
    const access = await requireAdminServiceAccess("store_mgt", "view");
    if (!access.ok) return access.response;
    const { saleId } = await params;
    const data = await ensureShopReceipt(prisma, saleId);
    return new Response(
      new Uint8Array(shopReceiptPdf(data, await receiptDevices(prisma, data))),
      {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${data.number}.pdf"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch (error) {
    return Response.json(
      {
        message:
          error instanceof DeviceError ? error.message : "Receipt unavailable.",
      },
      {
        status: error instanceof DeviceError ? error.status : 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}

export const GET = withAdminActivity('/api/store-sales/receipt/[saleId]', activityGET);
