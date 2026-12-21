import { Metadata } from "next";
import React from "react";
import CounterBoxShippingOnly from "./CounterBoxShippingOnly";
import OrdersBoxShippingOnly from "./OrdersBoxShippingOnly";

export const metadata: Metadata = {
  title: "Shipping only | Admin Dashboard",
  description: "Standalone freight management and logistics tracking ledger.",
};

const Page = () => {
  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* 1. Global Logistics Pulse */}
      <div className="min-w-0">
        <CounterBoxShippingOnly />
      </div>

      {/* 2. Active Freight Ledger */}
      <div className="pt-2">
        <OrdersBoxShippingOnly />
      </div>
    </div>
  );
};

export default Page;
