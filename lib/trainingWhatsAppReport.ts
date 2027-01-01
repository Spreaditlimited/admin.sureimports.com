import { Prisma } from "@prisma/client";

export const whatsappSegments = [
  { key: "all", label: "All messages", count: "total" },
  { key: "scheduled", label: "Scheduled", count: "queued" },
  { key: "sent", label: "Sent", count: "awaiting" },
  { key: "delivered", label: "Delivered", count: "deliveredOnly" },
  { key: "read", label: "Read", count: "wasRead" },
  { key: "replied", label: "Replied", count: "replied" },
  { key: "attention", label: "Needs attention", count: "problems" },
] as const;
export function whatsappReportSegment(value?: string) {
  const segment =
    whatsappSegments.find((item) => item.key === value) || whatsappSegments[0];
  const conditions = {
    all: Prisma.sql`1=1`,
    scheduled: Prisma.sql`n.status='PENDING'`,
    sent: Prisma.sql`n.status='SENT' AND COALESCE(e.delivered,0)=0 AND COALESCE(e.wasRead,0)=0 AND COALESCE(e.failed,0)=0`,
    delivered: Prisma.sql`COALESCE(e.delivered,0)=1 AND COALESCE(e.wasRead,0)=0`,
    read: Prisma.sql`COALESCE(e.wasRead,0)=1`,
    replied: Prisma.sql`COALESCE(e.replied,0)=1`,
    attention: Prisma.sql`(n.status IN ('FAILED','REVIEW') OR COALESCE(e.failed,0)=1)`,
  };
  return { ...segment, where: conditions[segment.key] };
}
export type WhatsAppReportParams = {
  period?: string;
  start?: string;
  end?: string;
  q?: string;
  whatsapp?: string;
};
export function whatsappReportHref(params: WhatsAppReportParams, key: string) {
  const query = new URLSearchParams();
  for (const field of ["period", "start", "end", "q"] as const) {
    if (params[field]) query.set(field, params[field]);
  }
  const segment = whatsappReportSegment(key);
  if (segment.key !== "all") query.set("whatsapp", segment.key);
  return `/dashboard/training${query.size ? "?" + query.toString() : ""}#training-whatsapp`;
}
