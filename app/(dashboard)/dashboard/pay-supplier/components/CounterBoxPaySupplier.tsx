"use client";

import React, { useEffect, useState } from "react";
import StatusFilterBar from "@/components/admin/StatusFilterBar";
import { useRouter, useSearchParams } from "next/navigation";

interface Record {
  savedOrder: number;
  paymentPendingOrder: number;
  paidSupplierOrder: number;
  cancelledOrder: number;
}

const CounterBoxPaySupplier = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const status = searchParams.get("status") || "none";
  const [recordx, setRecord] = useState<Record | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchRecord = async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/get-data/pay-supplier-count?status=${status}`,
        );
        if (res.ok) {
          const data = await res.json();
          setRecord(data);
        }
      } catch (error) {
        console.error("Failed to fetch Pay Supplier counts:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchRecord();
  }, [status]);

  const handleClick = (status: string) => {
    router.push("/dashboard/pay-supplier?status=" + status);
  };

  const filterButtons = [
    { id: "saved", label: "Saved requests", count: recordx?.savedOrder },
    {
      id: "pending-payment",
      label: "Bank pending",
      count: recordx?.paymentPendingOrder,
    },
    {
      id: "paid-supplier",
      label: "Paid supplier",
      count: recordx?.paidSupplierOrder,
    },
    {
      id: "request-cancelled",
      label: "Cancelled",
      count: recordx?.cancelledOrder,
    },
  ];

  return (
    <StatusFilterBar
      label="Pay supplier status"
      items={filterButtons.map((item) => ({
        ...item,
        count: loading ? undefined : item.count,
      }))}
      active={status}
      onChange={handleClick}
      onReset={() => router.push("/dashboard/pay-supplier")}
    />
  );
};
export default CounterBoxPaySupplier;
