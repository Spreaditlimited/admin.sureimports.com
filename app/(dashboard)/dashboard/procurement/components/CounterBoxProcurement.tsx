"use client";

import React, { useEffect, useState } from "react";
import StatusFilterBar from "@/components/admin/StatusFilterBar";
import { useRouter, useSearchParams } from "next/navigation";

interface Record {
  savedOrderCount: number;
  pendingOrderCount: number;
  approvedOrderCount: number;
  payForShippingOrderCount: number;
  inTransitOrderCount: number;
  readyForPickupOrderCount: number;
  completedOrdersCount: number;
  onHoldOrdersCount: number;
  bankPendingSavedOrdersCount: number;
  bankPendingShippingOrdersCount: number;
  cancelledOrdersCount: number;
}

const CounterBoxProcurement = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const status = searchParams.get("status") || "none";
  const [recordx, setRecord] = useState<Record | null>(null);

  useEffect(() => {
    const fetchRecord = async () => {
      try {
        const res = await fetch(
          `/api/get-data/procurement-count?status=${status}`,
        );
        if (res.ok) {
          const data = await res.json();
          setRecord(data);
        }
      } catch (error) {
        console.error("Failed to fetch procurement counts:", error);
      }
    };
    fetchRecord();
    // Approval returns reviewers to the same Pending URL, so its counts need one explicit refresh.
    const refreshAfterApproval = () => void fetchRecord();
    window.addEventListener('procurement-order-approved', refreshAfterApproval);
    return () => window.removeEventListener('procurement-order-approved', refreshAfterApproval);
  }, [status]); // Added status dependency to ensure it refetches if needed

  const handleClick = (newStatus: string) => {
    router.push("/dashboard/procurement?status=" + newStatus);
  };

  // Array of filter configurations to keep the JSX clean and DRY
  const filterButtons = [
    { id: "saved", label: "Saved", count: recordx?.savedOrderCount },
    { id: "pending", label: "Pending", count: recordx?.pendingOrderCount },
    { id: "approved", label: "Approved", count: recordx?.approvedOrderCount },
    {
      id: "pay-for-shipping",
      label: "Pay for shipping",
      count: recordx?.payForShippingOrderCount,
    },
    {
      id: "in-transit",
      label: "In transit",
      count: recordx?.inTransitOrderCount,
    },
    {
      id: "ready-for-pickup",
      label: "Ready for pickup",
      count: recordx?.readyForPickupOrderCount,
    },
    {
      id: "completed",
      label: "Completed",
      count: recordx?.completedOrdersCount,
    },
    { id: "on-hold", label: "On hold", count: recordx?.onHoldOrdersCount },
    {
      id: "bank-pending-saved-orders",
      label: "Bank pending (saved)",
      count: recordx?.bankPendingSavedOrdersCount,
    },
    {
      id: "bank-pending-shipping-orders",
      label: "Bank pending (shipping)",
      count: recordx?.bankPendingShippingOrdersCount,
    },
    {
      id: "cancelled",
      label: "Cancelled",
      count: recordx?.cancelledOrdersCount,
    },
  ];

  return (
    <StatusFilterBar
      label="Procurement status"
      items={filterButtons}
      active={status}
      onChange={handleClick}
    />
  );
};
export default CounterBoxProcurement;
