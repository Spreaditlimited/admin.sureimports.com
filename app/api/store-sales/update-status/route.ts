import { describeActivity } from "@/lib/activity/route";
import { withAdminActivity } from "@/lib/activity/route";
import { assertDeliveryNotPending } from "@/lib/shop/delivery-lock";
import { assertPhoneImeis } from "@/lib/shop/devices";
import { DeviceError } from "@/lib/shop/device-policy";
import { shopStatusLabel } from "@/lib/shop/order-status";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import sendStoreSalesEmail from "@/lib/email/sendStoreSalesEmail";
import { sendApprovedWhatsAppStatusTemplate } from "@/lib/notifications/whatsappTemplate";
import { shopCheckoutContacts } from "@/lib/shop/orderWhatsapp";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";

// Valid status transitions
const VALID_STATUSES = [
  "PAID",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "COMPLETED",
];

// Interface for product items in email
interface ProductItem {
  product_name: string;
  quantity: string;
  unit_price: string;
  total_price: string;
}

type ChannelReport = {
  status: "accepted" | "failed" | "skipped";
  reason?:
    | "status_unchanged"
    | "no_customer_email"
    | "no_phone_number"
    | "not_configured"
    | "send_failed";
  messageId?: string;
  source?: "checkout" | "profile" | "faya_order";
};

async function activityPOST(request: NextRequest) {
  try {
    const access = await requireAdminServiceAccess("store_mgt", "edit");
    if (!access.ok) return access.response;

    if (request.headers.get("origin") !== new URL(request.url).origin)
      return NextResponse.json(
        {
          statusx: "ERROR",
          message: "Use the admin workspace to update this order.",
        },
        { status: 403 },
      );
    const body = await request.json();
    const {
      orderId,
      newStatus,
      trackingNumber,
      trackingCompany,
      store = "main",
    } = body;

    // Validate required fields
    if (!orderId || !newStatus) {
      return NextResponse.json(
        { statusx: "ERROR", message: "orderId and newStatus are required" },
        { status: 400 },
      );
    }

    // Validate status
    if (!VALID_STATUSES.includes(newStatus)) {
      return NextResponse.json(
        {
          statusx: "ERROR",
          message: `Invalid status. Must be one of: ${VALID_STATUSES.join(", ")}`,
        },
        { status: 400 },
      );
    }

    // Validate store type
    if (!["main", "faya"].includes(store)) {
      return NextResponse.json(
        {
          statusx: "ERROR",
          message: 'Invalid store type. Must be "main" or "faya"',
        },
        { status: 400 },
      );
    }

    let orderItems: any[] = [];

    // Fetch all products in this order group (by ext1 or pidStore)
    // orderId could be ext1 (order group ID) or pidStore (for single-item orders)
    if (store === "faya") {
      // First try to find by ext1 (order group ID)
      orderItems = await prisma.store_sales_faya.findMany({
        where: { ext1: orderId },
      });
      // If not found by ext1, try by pidStore (single-item order)
      if (orderItems.length === 0) {
        const singleItem = await prisma.store_sales_faya.findUnique({
          where: { pidStore: orderId },
        });
        if (singleItem) orderItems = [singleItem];
      }
    } else {
      // Main store
      orderItems = await prisma.store_sales.findMany({
        where: { ext1: orderId },
      });
      if (orderItems.length === 0) {
        const singleItem = await prisma.store_sales.findUnique({
          where: { pidStore: orderId },
        });
        if (singleItem) orderItems = [singleItem];
      }
    }

    if (orderItems.length === 0) {
      return NextResponse.json(
        { statusx: "ERROR", message: "Order not found" },
        { status: 404 },
      );
    }

    const firstItem = orderItems[0];
    const previousStatus = firstItem.status;
    const statusChanged = orderItems.some((item) => item.status !== newStatus);

    // Build update data: keep store_sales.ext2 reserved for payment method.
    const updateData: any = {
      status: newStatus,
    };

    // Arrival and final delivery require complete device records in the same transaction.
    const updatedCount = await prisma.$transaction(
      async (tx) => {
        if (store === "main")
          await assertDeliveryNotPending(
            tx,
            firstItem.ext1 || firstItem.pidStore,
          );
        if (
          store === "main" &&
          ["DELIVERED", "COMPLETED"].includes(newStatus)
        ) {
          await assertPhoneImeis(tx, firstItem.ext1 || firstItem.pidStore);
        }
        const ids = orderItems.map((item) => item.pidStore);
        const result =
          store === "faya"
            ? await tx.store_sales_faya.updateMany({
                where: { pidStore: { in: ids } },
                data: updateData,
              })
            : await tx.store_sales.updateMany({
                where: { pidStore: { in: ids } },
                data: updateData,
              });
        return result.count;
      },
      { timeout: 15000 },
    );

    console.log(
      `✅ Order ${orderId} [${store.toUpperCase()}] - ${updatedCount} item(s) updated from ${previousStatus} to ${newStatus}`,
    );

    describeActivity({
      orderId,
      beforeStatus: previousStatus,
      afterStatus: newStatus,
      itemsUpdated: updatedCount,
      trackingNumber: trackingNumber || null,
    });

    const paymentTxRef = firstItem.ext1 || null;
    let trackingNumberEffective = trackingNumber || null;
    const invoiceFunded = store === "main" && firstItem.ext2 === "INVOICE_PAID";
    if (invoiceFunded && paymentTxRef) {
      if (trackingNumber || trackingCompany)
        await prisma.invoice_shop_orders.updateMany({
          where: { pidInvoice: paymentTxRef },
          data: {
            ...(trackingNumber
              ? { trackingNumber: String(trackingNumber).slice(0, 191) }
              : {}),
            ...(trackingCompany
              ? { trackingCompany: String(trackingCompany).slice(0, 191) }
              : {}),
          },
        });
      const saved = await prisma.invoice_shop_orders.findUnique({
        where: { pidInvoice: paymentTxRef },
      });
      trackingNumberEffective =
        trackingNumberEffective || saved?.trackingNumber || null;
    }
    if (paymentTxRef && !invoiceFunded) {
      if (trackingNumber) {
        await prisma.payments.updateMany({
          where: { txRef: paymentTxRef },
          data: { paymentExt2: trackingNumber },
        });
      }
      if (!trackingNumberEffective) {
        const latestPayment = await prisma.payments.findFirst({
          where: { txRef: paymentTxRef },
          orderBy: { createdAt: "desc" },
          select: { paymentExt2: true },
        });
        trackingNumberEffective = latestPayment?.paymentExt2 || null;
      }
    }

    // Fetch user details for email notification
    // For faya store, strip "faya_" prefix from pidUser before lookup
    let userDetails: {
      pidUser: string;
      userFirstname: string | null;
      userLastname: string | null;
      userEmail: string;
      userPhone: string | null;
    } | null = null;
    let userEmail: string | null = null;
    let mainStoreShippingAddress: string | null = null; // Store shipping address for main store

    if (firstItem.pidUser) {
      if (store === "faya") {
        // Faya store: pidUser contains "faya_email@example.com" format
        // Strip the "faya_" prefix to get the actual email
        const cleanPidUser = firstItem.pidUser.replace(/^faya_/, "");
        console.log(
          `🔍 Faya store email lookup: "${firstItem.pidUser}" → "${cleanPidUser}"`,
        );

        userDetails = await prisma.users.findFirst({
          where: {
            OR: [{ pidUser: cleanPidUser }, { userEmail: cleanPidUser }],
          },
          select: {
            pidUser: true,
            userFirstname: true,
            userLastname: true,
            userEmail: true,
            userPhone: true,
          },
        });

        userEmail =
          userDetails?.userEmail ||
          (cleanPidUser.includes("@") ? cleanPidUser : null);
      } else {
        // Main store: pidUser is the actual user ID - lookup in users table (includes shipping addresses)
        console.log(
          `🔍 Main store email lookup using pidUser: "${firstItem.pidUser}"`,
        );

        const mainStoreUserDetails = await prisma.users.findUnique({
          where: { pidUser: firstItem.pidUser },
          select: {
            pidUser: true,
            userFirstname: true,
            userLastname: true,
            userEmail: true,
            userPhone: true,
            userShippingAddress: true,
            userShippingAddress2: true,
          },
        });

        if (mainStoreUserDetails) {
          console.log(
            `✅ Main store user found: ${mainStoreUserDetails.userEmail} (${mainStoreUserDetails.userFirstname} ${mainStoreUserDetails.userLastname})`,
          );
          // Extract shipping address with priority: userShippingAddress2 > userShippingAddress
          mainStoreShippingAddress =
            mainStoreUserDetails.userShippingAddress2?.trim() ||
            mainStoreUserDetails.userShippingAddress?.trim() ||
            null;
          // Assign common fields to userDetails for name usage
          userDetails = {
            pidUser: mainStoreUserDetails.pidUser,
            userFirstname: mainStoreUserDetails.userFirstname,
            userLastname: mainStoreUserDetails.userLastname,
            userEmail: mainStoreUserDetails.userEmail,
            userPhone: mainStoreUserDetails.userPhone,
          };
        } else {
          console.warn(
            `⚠️ Main store user not found for pidUser: "${firstItem.pidUser}"`,
          );
        }

        userEmail = mainStoreUserDetails?.userEmail || null;
      }
    }

    // Build products array for email
    const products: ProductItem[] = orderItems.map((item) => ({
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      total_price: item.total_price,
    }));

    // Calculate order totals
    const totalQuantity = orderItems.reduce(
      (sum, item) => sum + (parseInt(item.quantity) || 0),
      0,
    );
    const orderTotal = orderItems.reduce(
      (sum, item) => sum + (parseFloat(item.total_price) || 0),
      0,
    );
    const checkoutContactByRef =
      store === "main" && firstItem.ext1
        ? await shopCheckoutContacts([firstItem.ext1])
        : new Map();
    const checkoutContact = firstItem.ext1
      ? checkoutContactByRef.get(firstItem.ext1)
      : null;
    if (store === "main" && firstItem.ext2 === "INVOICE_PAID") {
      userEmail = checkoutContact?.email || userEmail;
      mainStoreShippingAddress = checkoutContact?.shippingAddress || mainStoreShippingAddress;
    }
    if (!userEmail && store === "main")
      userEmail = checkoutContact?.email || null;
    const checkoutNumber = checkoutContact?.whatsappNumber || "";
    const whatsappNumber =
      store === "faya"
        ? firstItem.phone?.trim() || userDetails?.userPhone?.trim() || ""
        : checkoutNumber || userDetails?.userPhone?.trim() || "";
    const whatsappSource: ChannelReport["source"] =
      store === "faya"
        ? firstItem.phone?.trim()
          ? "faya_order"
          : userDetails?.userPhone?.trim()
            ? "profile"
            : undefined
        : checkoutNumber
          ? "checkout"
          : userDetails?.userPhone?.trim()
            ? "profile"
            : undefined;

    // Report transport acceptance separately from the saved order status.
    // An SMTP or webhook acknowledgement is not proof of inbox delivery.
    let email: ChannelReport = {
      status: "skipped",
      reason: "status_unchanged",
    };
    let whatsapp: ChannelReport = {
      status: "skipped",
      reason: "status_unchanged",
    };
    if (statusChanged) {
      try {
        const userName =
          store === "faya"
            ? firstItem.fullName ||
              `${userDetails?.userFirstname || ""} ${userDetails?.userLastname || ""}`.trim() ||
              "Valued Customer"
            : checkoutContact?.customerName ||
              `${userDetails?.userFirstname || ""} ${userDetails?.userLastname || ""}`.trim() ||
              "Valued Customer";

        // Shipping address: Faya uses order.address, Main uses pre-computed mainStoreShippingAddress
        const shippingAddress =
          store === "faya"
            ? firstItem.address || "N/A"
            : mainStoreShippingAddress || "N/A";
        const deliveryOption =
          store === "faya"
            ? firstItem.deliveryOption || "Standard Delivery"
            : "Standard Delivery";

        const whatsappConfigured = Boolean(
          process.env.N8N_WHATSAPP_WEBHOOK_URL,
        );
        const [emailResult, whatsappResult] = await Promise.allSettled([
          userEmail
            ? sendStoreSalesEmail({
                userEmail,
                userName,
                orderId,
                products, // Array of products
                totalQuantity: totalQuantity.toString(),
                orderTotal: orderTotal.toFixed(2),
                orderStatus: newStatus,
                shippingAddress,
                deliveryOption,
                trackingNumber: trackingNumberEffective,
                trackingCompany: trackingCompany || null,
                orderDate: firstItem.createdAt.toISOString(),
              })
            : Promise.resolve(null),
          whatsappConfigured && whatsappNumber
            ? sendApprovedWhatsAppStatusTemplate({
                requestId: orderId,
                serviceName: store === "faya" ? "Faya Shop" : "Shop",
                businessName: store === "faya" ? "Faya Shop" : "Shop",
                contactPersonFullName: userName,
                contactEmail: userEmail || "",
                whatsappNumber,
                status: shopStatusLabel(newStatus),
              })
            : Promise.resolve(),
        ]);

        const emailSent = Boolean(
          userEmail &&
          emailResult.status === "fulfilled" &&
          emailResult.value?.accepted,
        );
        email = !userEmail
          ? { status: "skipped", reason: "no_customer_email" }
          : emailSent
            ? {
                status: "accepted",
                messageId:
                  emailResult.status === "fulfilled"
                    ? emailResult.value?.messageId
                    : undefined,
              }
            : { status: "failed", reason: "send_failed" };
        whatsapp = !whatsappNumber
          ? { status: "skipped", reason: "no_phone_number" }
          : !whatsappConfigured
            ? { status: "skipped", reason: "not_configured" }
            : whatsappResult.status === "fulfilled"
              ? { status: "accepted", source: whatsappSource }
              : {
                  status: "failed",
                  reason: "send_failed",
                  source: whatsappSource,
                };

        if (emailSent) {
          console.log(
            `📧 SMTP accepted customer status email for order ${orderId} (${orderItems.length} items) [${store.toUpperCase()}]`,
          );
        } else if (userEmail) {
          console.warn(
            `⚠️ Customer status email failed for order ${orderId}; status was updated`,
          );
        } else {
          console.warn(
            `⚠️ No customer email address found for order ${orderId} [${store.toUpperCase()}]`,
          );
        }
        if (whatsapp.status === "failed")
          console.warn(
            `⚠️ WhatsApp webhook failed for order ${orderId}; status was updated`,
          );
      } catch (emailError: any) {
        email = { status: "failed", reason: "send_failed" };
        console.error(
          `❌ Email sending error for order ${orderId}:`,
          emailError.message,
        );
      }
    }

    return NextResponse.json({
      statusx: "SUCCESS",
      message: `Order status updated to ${shopStatusLabel(newStatus)} (${updatedCount} item(s))`,
      data: { orderId, updatedCount, newStatus },
      previousStatus,
      statusChanged,
      notifications: { email, whatsapp },
      store,
    });
  } catch (error: any) {
    if (error instanceof DeviceError)
      return NextResponse.json(
        { statusx: "ERROR", message: error.message },
        { status: error.status },
      );
    console.error("Error updating order status:", error);
    return NextResponse.json(
      {
        statusx: "ERROR",
        message: "Failed to update order status",
        error: error.message,
      },
      { status: 500 },
    );
  } finally {
    await prisma.$disconnect();
  }
}

export const POST = withAdminActivity(
  "/api/store-sales/update-status",
  activityPOST,
);
