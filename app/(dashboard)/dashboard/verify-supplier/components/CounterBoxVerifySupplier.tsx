"use client";
import StatusFilterBar from "@/components/admin/StatusFilterBar";
import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

interface Record {
  pendingPaymentOrder: number;
  processingRequestOrder: number;
  requestProcessedOrder: number;
  cancelledOrder: number;
}

const CounterBoxVerifySupplier = () => {
  const router = useRouter();
  const status = useSearchParams().get("status") || "none";
  const [recordx, setRecord] = useState<Record | null>(null);
  //const [recordx, setRecord] = useState<Record[]>([]);

  useEffect(() => {
    const fetchRecord = async () => {
      const res = await fetch(
        `/api/get-data/verify-supplier-count?status=${status}`,
      );
      const data = await res.json();
      setRecord(data);
    };
    fetchRecord();
  }, []);

  const handleClick = (status: string) => {
    //alert(`You clicked on ${title}!`);
    router.push("/dashboard/verify-supplier?status=" + status);
  };

  return (
    <StatusFilterBar
      items={[
        {
          id: "pending-payment",
          label: "Payment pending",
          count: recordx?.pendingPaymentOrder,
        },
        {
          id: "processing-request",
          label: "Processing request",
          count: recordx?.processingRequestOrder,
        },
        {
          id: "request-processed",
          label: "Processed",
          count: recordx?.requestProcessedOrder,
        },
        {
          id: "request-cancelled",
          label: "Cancelled",
          count: recordx?.cancelledOrder,
        },
      ]}
      active={status}
      onChange={handleClick}
    />
  );
};
export default CounterBoxVerifySupplier;
