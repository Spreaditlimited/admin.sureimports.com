"use client";

import React, { useEffect, useState } from "react";
import StatusFilterBar from "@/components/admin/StatusFilterBar";
import { useRouter, useSearchParams } from "next/navigation";

// Defined the interface to replace 'any' for better TypeScript support
interface PaySmallSmallCounts {
  savedPaySmallSmall: number;
  startedPaySmallSmall: number;
  completedPaySmallSmall: number;
  cancelledPaySmallSmall: number;
}

const CounterBoxPaySmallSmall = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const status = searchParams.get("status") || "none";
  const [recordx, setRecord] = useState<PaySmallSmallCounts | null>(null);

  useEffect(() => {
    const fetchRecord = async () => {
      try {
        const res = await fetch(
          `/api/get-data/pay-small-small-count?status=${status}`,
        );
        if (res.ok) {
          const data = await res.json();
          setRecord(data);
        }
      } catch (error) {
        console.error("Failed to fetch Pay Small Small counts:", error);
      }
    };
    fetchRecord();
  }, [status]);

  const handleClick = (newStatus: string) => {
    router.push("/dashboard/pay-small-small?status=" + newStatus);
  };

  // Array of filter configurations to keep the code DRY and easy to manage
  const filterButtons = [
    { id: "SAVED", label: "Saved", count: recordx?.savedPaySmallSmall },
    { id: "STARTED", label: "Started", count: recordx?.startedPaySmallSmall },
    {
      id: "COMPLETED",
      label: "Completed",
      count: recordx?.completedPaySmallSmall,
    },
    {
      id: "CANCELLED",
      label: "Cancelled",
      count: recordx?.cancelledPaySmallSmall,
    },
  ];

  return (
    <StatusFilterBar
      label="Pay small small status"
      items={filterButtons}
      active={status}
      onChange={handleClick}
    />
  );
};
export default CounterBoxPaySmallSmall;
