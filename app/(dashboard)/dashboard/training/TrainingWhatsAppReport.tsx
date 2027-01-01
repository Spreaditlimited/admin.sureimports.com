import Link from "next/link";
import {
  whatsappSegments,
  whatsappReportSegment,
  whatsappReportHref,
  type WhatsAppReportParams,
} from "@/lib/trainingWhatsAppReport";
import { Prisma } from "@prisma/client";
import { MessageCircle, ChevronDown } from "lucide-react";
import { prisma } from "@/lib/prisma";

type Notice = {
  id: string;
  fullName: string;
  whatsapp: string;
  kind: string;
  status: string;
  sentAt: Date | null;
  providerId: string | null;
  lastError: string | null;
  delivered: number | null;
  wasRead: number | null;
  failed: number | null;
  replied: number | null;
  opened: number | null;
  zoom: number | null;
};
type Event = {
  id: string;
  noticeId: string;
  eventType: string;
  occurredAt: Date;
  bodyText: string | null;
  errorCode: string | null;
};
const eventSummary = Prisma.sql`SELECT noticeId,MAX(eventType='DELIVERED') delivered,MAX(eventType='READ') wasRead,MAX(eventType='FAILED') failed,MAX(eventType='REPLY') replied,MAX(eventType='PAGE_OPEN') opened,MAX(eventType='ZOOM_CLICK') zoom FROM training_whatsapp_events WHERE noticeId IS NOT NULL GROUP BY noticeId`;
const eventLabels: Record<string, string> = {
  SENT: "Sent by WhatsApp",
  DELIVERED: "Delivered",
  READ: "Read",
  FAILED: "Delivery failed",
  REPLY: "Reply received",
  PAGE_OPEN: "Joining details opened",
  ZOOM_CLICK: "Zoom button clicked",
};
const kindLabels: Record<string, string> = {
  DAY_BEFORE: "Day-before reminder",
  ONE_HOUR: "One-hour reminder",
  FIFTEEN_MINUTES: "15-minute reminder",
};
function time(value: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}
function state(row: Notice) {
  if (Number(row.wasRead)) return "Read";
  if (Number(row.delivered)) return "Delivered";
  if (Number(row.failed)) return "Delivery failed";
  return (
    (
      {
        SENT: "Accepted by Meta",
        PENDING: "Scheduled",
        SENDING: "Sending",
        REVIEW: "Needs review",
        FAILED: "Failed",
        CANCELLED: "Cancelled",
        EXPIRED: "Reminder window passed",
      } as Record<string, string>
    )[row.status] || row.status
  );
}
export default async function TrainingWhatsAppReport({
  where,
  scope,
  params = {},
}: {
  where: Prisma.Sql;
  scope: string;
  params?: WhatsAppReportParams;
}) {
  const segment = whatsappReportSegment(params.whatsapp);
  let summary: Record<string, bigint | null> = {},
    notices: Notice[] = [],
    events: Event[] = [];
  try {
    const results = await Promise.all([
      prisma.$queryRaw<Array<Record<string, bigint | null>>>(
        Prisma.sql`SELECT COUNT(*) total,COALESCE(SUM(n.status='PENDING'),0) queued,COALESCE(SUM(n.status='SENT'),0) accepted,COALESCE(SUM(n.status IN ('FAILED','REVIEW') OR COALESCE(e.failed,0)=1),0) problems,COALESCE(SUM(COALESCE(e.delivered,0)=1 OR COALESCE(e.wasRead,0)=1),0) delivered,COALESCE(SUM(e.wasRead=1),0) wasRead,COALESCE(SUM(e.replied=1),0) replied,COALESCE(SUM(e.opened=1),0) opened,COALESCE(SUM(e.zoom=1),0) zoom,COALESCE(SUM(n.status='SENT' AND COALESCE(e.delivered,0)=0 AND COALESCE(e.wasRead,0)=0 AND COALESCE(e.failed,0)=0),0) awaiting,COALESCE(SUM(COALESCE(e.delivered,0)=1 AND COALESCE(e.wasRead,0)=0),0) deliveredOnly FROM training_outbox n JOIN training_registrations r ON r.id=n.registrationId LEFT JOIN (${eventSummary}) e ON e.noticeId=n.id WHERE n.channel='WHATSAPP' AND ${where}`,
      ),
      prisma.$queryRaw<Notice[]>(
        Prisma.sql`SELECT n.id,COALESCE(m.fullName,r.fullName) fullName,COALESCE(m.recipient,r.whatsapp) whatsapp,n.kind,n.status,n.sentAt,n.providerId,n.lastError,e.delivered,e.wasRead,e.failed,e.replied,e.opened,e.zoom FROM training_outbox n JOIN training_registrations r ON r.id=n.registrationId LEFT JOIN (${eventSummary}) e ON e.noticeId=n.id LEFT JOIN training_whatsapp_messages m ON m.noticeId=n.id WHERE n.channel='WHATSAPP' AND ${where} AND ${segment.where} ORDER BY n.updatedAt DESC,n.id DESC LIMIT 50`,
      ),
    ]);
    summary = results[0][0] || {};
    notices = results[1];
    if (notices.length)
      events = await prisma.$queryRaw<Event[]>(
        Prisma.sql`SELECT id,noticeId,eventType,occurredAt,bodyText,errorCode FROM training_whatsapp_events WHERE noticeId IN (${Prisma.join(notices.map((n) => n.id))}) ORDER BY occurredAt DESC LIMIT 500`,
      );
  } catch {
    return (
      <section
        id="training-whatsapp"
        className="rounded-2xl bg-card p-5 sm:p-7"
      >
        <h2 className="text-lg font-semibold">WhatsApp reminders</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          WhatsApp reporting is temporarily unavailable. Registration and email
          reminders remain available.
        </p>
      </section>
    );
  }
  const n = (key: string) => Number(summary[key] || 0).toLocaleString("en-NG");
  return (
    <section
      id="training-whatsapp"
      className="scroll-mt-28 rounded-2xl bg-card p-5 sm:p-7"
    >
      <div className="flex items-start gap-3">
        <MessageCircle
          aria-hidden="true"
          className="mt-0.5 h-5 w-5 shrink-0 text-primary"
        />
        <div>
          <h2 className="text-lg font-semibold">WhatsApp reminders</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            {scope} · delivery and engagement for training registrations in this
            period.
          </p>
        </div>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Accepted by Meta", "accepted"],
          ["Delivered", "delivered"],
          ["Read receipts", "wasRead"],
          ["Messages replied to", "replied"],
        ].map(([label, key]) => (
          <div key={key} className="rounded-xl bg-secondary/40 px-4 py-4">
            <dt className="text-xs font-medium text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-2 text-2xl font-semibold tabular-nums">
              {n(key)}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
        <span>
          Scheduled{" "}
          <strong className="ml-1 text-foreground">{n("queued")}</strong>
        </span>
        <span>
          Needs attention{" "}
          <strong className="ml-1 text-foreground">{n("problems")}</strong>
        </span>
        <span>
          Joining details opened{" "}
          <strong className="ml-1 text-foreground">{n("opened")}</strong>
        </span>
        <span>
          Zoom clicks{" "}
          <strong className="ml-1 text-foreground">{n("zoom")}</strong>
        </span>
      </div>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">
        Accepted means Meta received the request. Delivery and read counts
        require Meta receipts; some people disable read receipts. Opens and Zoom
        clicks are engagement, not proof of attendance.
      </p>
      <nav
        aria-label="WhatsApp message status"
        className="mt-5 flex flex-wrap gap-2"
      >
        {whatsappSegments.map((item) => (
          <Link
            key={item.key}
            href={whatsappReportHref(params, item.key)}
            prefetch={false}
            scroll={false}
            aria-current={segment.key === item.key ? "page" : undefined}
            className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${segment.key === item.key ? "bg-primary text-primary-foreground" : "bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-foreground"}`}
          >
            {item.label}
            <span className="text-xs tabular-nums opacity-80">
              {n(item.count)}
            </span>
          </Link>
        ))}
      </nav>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 text-xs leading-5 text-muted-foreground">
        <p>
          Sent awaits a delivery receipt. Read is separate from delivered.
          Replied messages may also appear in another view.
        </p>
        <p>
          {notices.length
            ? `Showing ${notices.length} of ${n(segment.count)} messages`
            : "No matching messages"}
        </p>
      </div>
      {!notices.length ? (
        <div className="mt-5 rounded-xl bg-secondary/30 px-5 py-7">
          <h3 className="font-medium">
            {segment.key === "all"
              ? "Your reminder history will appear here"
              : `No messages in ${segment.label.toLowerCase()} yet`}
          </h3>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
            {segment.key === "all"
              ? "Scheduled messages, delivery receipts and replies are recorded against each registration."
              : "Try another status, date range or registration search."}
          </p>
        </div>
      ) : (
        <div
          role="region"
          aria-label="Training WhatsApp message history"
          tabIndex={0}
          className="mt-5 max-h-[32rem] space-y-3 overflow-y-auto overscroll-contain pr-2 sm:max-h-[36rem] [scrollbar-gutter:stable]"
        >
          {notices.map((notice) => {
            const timeline = events.filter((e) => e.noticeId === notice.id),
              label = state(notice);
            return (
              <details
                key={notice.id}
                className="group rounded-xl bg-secondary/30 open:bg-secondary/40"
              >
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
                  <div className="min-w-0">
                    <p className="break-words font-semibold">
                      {notice.fullName}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {notice.kind.startsWith("TEST_")
                        ? "Test reminder"
                        : kindLabels[notice.kind] || notice.kind}{" "}
                      · {label}
                    </p>
                  </div>
                  <ChevronDown
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
                  />
                </summary>
                <div className="space-y-4 px-4 pb-5 sm:px-5">
                  <dl className="grid gap-4 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        WhatsApp
                      </dt>
                      <dd className="mt-1 break-all">{notice.whatsapp}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        Submitted to Meta
                      </dt>
                      <dd className="mt-1">
                        {notice.sentAt ? time(notice.sentAt) : "Not submitted"}
                      </dd>
                    </div>
                    {notice.providerId && (
                      <div className="sm:col-span-2">
                        <dt className="text-xs text-muted-foreground">
                          WhatsApp message reference
                        </dt>
                        <dd className="mt-1 break-all font-mono text-xs leading-5">
                          {notice.providerId}
                        </dd>
                      </div>
                    )}
                    {notice.lastError && (
                      <div className="sm:col-span-2">
                        <dt className="text-xs text-muted-foreground">
                          Follow-up needed
                        </dt>
                        <dd className="mt-1 break-words">
                          {notice.lastError === "WHATSAPP_OUTCOME_UNCONFIRMED"
                            ? "Check the training n8n execution before resending. The provider response was uncertain, so the system held the message to avoid duplicates."
                            : notice.lastError}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {!timeline.length ? (
                    <p className="text-sm text-muted-foreground">
                      {notice.status === "SENT"
                        ? "Waiting for a delivery receipt or response."
                        : "No delivery events yet."}
                    </p>
                  ) : (
                    <ol className="space-y-3">
                      {timeline.map((event) => (
                        <li
                          key={event.id}
                          className="rounded-lg bg-background/70 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-medium">
                              {eventLabels[event.eventType] || event.eventType}
                            </span>
                            <time className="text-xs text-muted-foreground">
                              {time(event.occurredAt)}
                            </time>
                          </div>
                          {event.bodyText && (
                            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">
                              {event.bodyText}
                            </p>
                          )}
                          {event.errorCode && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Meta error {event.errorCode}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}
