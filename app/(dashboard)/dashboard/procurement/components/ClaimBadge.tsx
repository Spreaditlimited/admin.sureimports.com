import { ShoppingBag, UserCheck } from "lucide-react";

/** Compact ownership label; full names and claim time remain available to assistive technology. */
export default function ClaimBadge({
  role,
  name,
  claimedAt,
}: {
  role: "Reviewer" | "Buyer";
  name?: string | null;
  claimedAt?: string | null;
}) {
  const assigned = Boolean(name?.trim());
  const owner = name?.trim() || (role === "Buyer" ? "Unassigned" : "Unclaimed");
  const date = claimedAt ? new Date(claimedAt) : null;
  const when =
    date && !Number.isNaN(date.getTime())
      ? new Intl.DateTimeFormat("en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(date)
      : null;
  const description = `${role}: ${owner}${when ? ` · Claimed ${when}` : ""}`;
  const Icon = role === "Buyer" ? ShoppingBag : UserCheck;
  return (
    <span
      title={description}
      aria-label={description}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-[11px] leading-4 ${assigned && role === "Buyer" ? "bg-primary/10 text-primary" : "bg-muted/70 text-muted-foreground"}`}
    >
      <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
      <span className="shrink-0">{role}</span>
      <span aria-hidden="true" className="opacity-50">
        ·
      </span>
      <span className="max-w-40 truncate font-medium">{owner}</span>
    </span>
  );
}
