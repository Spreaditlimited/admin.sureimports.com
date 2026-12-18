import { reportingPreview } from "@/lib/financials/preview";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminServiceAccess } from "@/app/api/_lib/adminAccess";
import { createSnapshotCache } from "@/lib/financials/payment-policy";
import { readOverviewActivity } from "@/lib/financials/overview-activity";
import { readPaidVolumes } from "@/lib/financials/payment-volume";

const snapshot =
  createSnapshotCache<Awaited<ReturnType<typeof loadStats>>>(30_000);
async function loadStats() {
  const now = new Date();
  const [activity, paidVolume] = await Promise.all([
    readOverviewActivity(prisma, now),
    readPaidVolumes(prisma, now),
  ]);
  const all = activity.periods.all;
  return {
    activity,
    paidVolume,
    activeOrders: all.activeOrders,
    totalCustomers: all.customers,
    activeCustomers: all.verifiedCustomers,
    storeProducts: activity.liveProducts,
    completedPayments: paidVolume.periods.all.count,
    pendingPayments: paidVolume.pendingCount + all.pendingClaims,
    issuedInvoices: all.invoices,
    totalAffiliates: all.affiliates,
    totalPaySmallSmall: all.plans,
    completedPaySmallSmall: all.completedPlans,
    totalRevenue: paidVolume.periods.all.totalNgn,
    recentOrders: activity.periods["30d"].orders,
    generatedAt: now.toISOString(),
    preview: reportingPreview(),
  };
}
export async function GET() {
  const access = await requireAdminServiceAccess("dashboard", "view");
  if (!access.ok) return access.response;
  try {
    return NextResponse.json(await snapshot(loadStats), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Error fetching dashboard stats:", error);
    return NextResponse.json(
      { error: "Failed to fetch dashboard statistics" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
