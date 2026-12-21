"use client";

import React, { useEffect, useState } from "react";
import StatusFilterBar from "@/components/admin/StatusFilterBar";
import { useRouter, useSearchParams } from "next/navigation";

interface Record {
  requestReceivedOrder: number;
  productShippedOrder: number;
  productArrivedOrder: number;
  invoicedOrder: number;
  paidOrder: number;
  productDeliveredOrder: number;
  cancelledRequestOrder: number;
}

const CounterBoxShippingOnly = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentStatus = searchParams.get("status") || "all";

  const [recordx, setRecord] = useState<Record | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchRecord = async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/get-data/shipping-only-count?status=${currentStatus}`,
        );
        const data = await res.json();
        setRecord(data);
      } finally {
        setLoading(false);
      }
    };
    fetchRecord();
  }, [currentStatus]);

  const handleStatusShift = (status: string) => {
    router.push(`/dashboard/shipping-only?status=${status}`);
  };

  const STATUS_CONFIG = [
    {
      key: "request-received",
      label: "Request received",
      count: recordx?.requestReceivedOrder,
    },
    {
      key: "product-shipped",
      label: "Shipped",
      count: recordx?.productShippedOrder,
    },
    {
      key: "product-arrived",
      label: "Arrived",
      count: recordx?.productArrivedOrder,
    },
    { key: "invoiced", label: "Invoiced", count: recordx?.invoicedOrder },
    { key: "paid", label: "Paid", count: recordx?.paidOrder },
    {
      key: "product-delivered",
      label: "Completed",
      count: recordx?.productDeliveredOrder,
    },
    {
      key: "request-cancelled",
      label: "Cancelled",
      count: recordx?.cancelledRequestOrder,
    },
  ];

  return (
    <StatusFilterBar
      label="Shipping only status"
      items={STATUS_CONFIG.map((item) => ({
        id: item.key,
        label: item.label,
        count: loading ? undefined : item.count,
      }))}
      active={currentStatus}
      onChange={handleStatusShift}
      onReset={() => router.push("/dashboard/shipping-only")}
    />
  );
};
export default CounterBoxShippingOnly;
