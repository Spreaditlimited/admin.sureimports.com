import { adminButtons } from "@/lib/ui/admin-buttons";
import Link from "next/link";
import { Metadata } from "next";
import React from "react";
import StoreSalesTable from "./components/StoreSalesTable";

export const metadata: Metadata = {
  title: "Store Orders | Admin Dashboard",
  description:
    "View shop orders, update delivery status and manage phone IMEIs and receipts.",
};

export default function StoreSalesPage() {
  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* 1. Page Header */}
      <div className="flex flex-col gap-1 px-1">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Store orders
        </h1>
        <p className="text-sm text-muted-foreground">
          View customer orders, update delivery status, record phone IMEIs and
          download receipts.
        </p>
      </div>

      <div>
        <Link
          href="/dashboard/store/ncc-export"
          className={adminButtons.outline}
        >
          Prepare NCC IMEI upload
        </Link>
      </div>
      {/* 2. Main Sales Ledger Workspace */}
      <div className="pt-2">
        <StoreSalesTable />
      </div>
    </div>
  );
}
