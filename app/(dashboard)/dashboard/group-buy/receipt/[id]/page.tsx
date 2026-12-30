import styles from "@/components/group-buy/receipt.module.css";
import { groupBuyAccess } from "@/lib/group-buy/access";
import { prisma } from "@/lib/prisma";
import { redirect, notFound } from "next/navigation";
import { money } from "@/lib/group-buy/policy";
export const dynamic = "force-dynamic";
export default async function GroupReceipt({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  if (!(await groupBuyAccess()).ok) redirect("/dashboard");
  const [p] = await prisma.$queryRaw<
    any[]
  >`SELECT p.*,c.title,u.userEmail,u.userFirstname,u.userLastname FROM group_buy_purchases p JOIN group_buy_campaigns c ON c.id=p.campaignId JOIN users u ON u.pidUser=p.pidUser WHERE p.id=${(await params).id} AND p.paidAt IS NOT NULL`;
  if (!p) notFound();
  return (
    <main
      className={
        styles.receipt + " mx-auto my-8 max-w-3xl rounded-2xl bg-card p-8"
      }
    >
      <img
        src="/assets/images/logo.svg"
        alt="Sure Imports"
        className="h-auto max-h-14 w-48 object-contain object-left"
      />
      <p className="mt-5 text-sm text-muted-foreground">
        Sure Importers Limited · Group Buy receipt
      </p>
      <h1 className="mt-8 text-3xl font-semibold">Payment received</h1>
      <p className="mt-3 break-all text-sm">{p.reference}</p>
      <p className="mt-4">
        {p.userFirstname} {p.userLastname} · {p.userEmail}
      </p>
      <div className="my-7 border-y py-6">
        <h2 className="text-xl font-semibold">{p.title}</h2>
        <p className="mt-3">
          {p.quantity} × {p.variant} · {money(p.unitPriceMinor)} each
        </p>
        <strong className="mt-4 block text-3xl">{money(p.amountMinor)}</strong>
      </div>
      <p className="text-sm leading-7 text-muted-foreground">
        Includes product cost, shipping and clearing to Sure Imports’ Lagos
        office. Optional onward delivery is quoted and paid separately. A
        receipt confirms payment, not fulfilment.
      </p>
      {p.refundId && (
        <p className="mt-4 text-sm">
          A refund entitlement has been recorded. Check the customer’s refund
          settlement status.
        </p>
      )}
    </main>
  );
}
