import FinancialsTable from "./components/FinancialsTable";
import { isPaymentPeriod } from "@/lib/financials/payment-policy";
export default async function FinancialsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const { period } = await searchParams;
  const initialPeriod =
    period && isPaymentPeriod(period) && period !== "custom" ? period : "all";
  return <FinancialsTable initialPeriod={initialPeriod} />;
}
