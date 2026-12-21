"use client";
import StatusFilterBar from "@/components/admin/StatusFilterBar";
import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

interface Record {
  pendingOrder: number;
  processingOrder: number;
  sourcedOrder: number;
  deliveredOrder: number;
  cancelledOrder: number;
}

const CounterBoxSpecialSourcing = () => {
  const router = useRouter();
  const status = useSearchParams().get("status") || "none";
  const [recordx, setRecord] = useState<Record | null>(null);
  //const [recordx, setRecord] = useState<Record[]>([]);

  useEffect(() => {
    const fetchRecord = async () => {
      const res = await fetch(
        `/api/get-data/special-sourcing-count?status=${status}`,
      );
      const data = await res.json();
      setRecord(data);
    };
    fetchRecord();
  }, []);

  const handleClick = (status: string) => {
    //alert(`You clicked on ${title}!`);
    router.push("/dashboard/special-sourcing?status=" + status);
  };

  return (
    <StatusFilterBar
      items={[
        {
          id: "pending",
          label: "Payment pending",
          count: recordx?.pendingOrder,
        },
        {
          id: "processing",
          label: "Processing request",
          count: recordx?.processingOrder,
        },
        {
          id: "sourced",
          label: "Product sourced",
          count: recordx?.sourcedOrder,
        },
        { id: "delivered", label: "Delivered", count: recordx?.deliveredOrder },
        { id: "cancelled", label: "Cancelled", count: recordx?.cancelledOrder },
      ]}
      active={status}
      onChange={handleClick}
    />
  );
};
export default CounterBoxSpecialSourcing;
