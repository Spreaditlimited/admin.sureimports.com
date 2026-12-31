import TrainingDateFilter from "./TrainingDateFilter";
import {
  trainingDateFilter,
  type TrainingFilters,
} from "@/lib/trainingDateFilter";
import type { PaymentPeriod } from "@/lib/financials/payment-policy";
import TrainingSnapshot from "./TrainingSnapshot";
import TrainingRegistrations, {
  type TrainingRegistration,
} from "./TrainingRegistrations";
import type {
  TrainingMeasurement,
  SourceGroup,
} from "@/lib/trainingMeasurement";
import InvitationAdmin from "./InvitationAdmin";
import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { CalendarClock, Users, Mail, Video } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { trainingAccess } from "@/lib/trainingAccess";
import { adminButtons as buttons } from "@/lib/ui/admin-buttons";
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import TrainingForm from "./TrainingForm";

export const dynamic = "force-dynamic";
const date = (value: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    dateStyle: "medium",
  }).format(value);
const panel = "rounded-2xl bg-card p-5 sm:p-7";
type Settings = {
  enabled: number | boolean;
  zoomMeetingId: string | null;
  zoomProvisionStatus: string;
  zoomVerifiedAt: Date | null;
};
export default async function TrainingPage({
  searchParams,
}: {
  searchParams: Promise<TrainingFilters>;
}) {
  if (!(await trainingAccess()).ok) redirect("/dashboard");
  const canEdit = (await trainingAccess(true)).ok;
  const params = await searchParams;
  const filter = trainingDateFilter(params);
  const { q } = filter;
  let settings: Settings | undefined,
    rows: TrainingRegistration[] = [],
    sessions: Array<{ startsAt: Date; status: string; total: bigint }> = [],
    counts: Array<{ status: string; total: bigint }> = [];
  let available = true;
  let registrationCount = 0;
  let measurementsAvailable = true;
  let measurements: TrainingMeasurement[] = [];
  let sourceGroups: SourceGroup[] = [];
  let notices: Array<{
    id: string;
    fullName: string;
    kind: string;
    status: string;
    attempts: number;
    lastError: string | null;
  }> = [];
  try {
    const results = await Promise.all([
      prisma.$queryRaw<
        Settings[]
      >`SELECT enabled,zoomMeetingId,zoomProvisionStatus,zoomVerifiedAt FROM training_programmes WHERE id='china-import-training'`,
      prisma.$queryRaw<TrainingRegistration[]>(
        Prisma.sql`SELECT r.id,r.fullName,r.email,r.whatsapp,r.createdAt,r.startsAt,r.status,r.joinedAt,r.remindersStoppedAt,s.status AS sessionStatus,MAX(CASE WHEN n.kind='CONFIRMATION' THEN n.status END) AS confirmation,SUM(n.status='PENDING') AS pending,SUM(n.status IN ('FAILED','REVIEW')) AS problems FROM training_registrations r JOIN training_sessions s ON s.startsAt=r.startsAt LEFT JOIN training_outbox n ON n.registrationId=r.id WHERE ${filter.where} GROUP BY r.id,r.fullName,r.email,r.whatsapp,r.createdAt,r.startsAt,r.status,r.joinedAt,r.remindersStoppedAt,s.status ORDER BY r.createdAt DESC LIMIT 100`,
      ),
      prisma.$queryRaw<
        Array<{ startsAt: Date; status: string; total: bigint }>
      >`SELECT s.startsAt,s.status,COUNT(r.id) AS total FROM training_sessions s LEFT JOIN training_registrations r ON r.startsAt=s.startsAt WHERE s.startsAt>=DATE_SUB(NOW(3),INTERVAL 7 DAY) GROUP BY s.startsAt,s.status ORDER BY s.startsAt LIMIT 12`,
      prisma.$queryRaw<Array<{ status: string; total: bigint }>>(
        Prisma.sql`SELECT n.status,COUNT(*) AS total FROM training_outbox n JOIN training_registrations r ON r.id=n.registrationId WHERE ${filter.where} GROUP BY n.status`,
      ),
      prisma.$queryRaw<Array<{ total: bigint }>>(
        Prisma.sql`SELECT COUNT(*) AS total FROM training_registrations r WHERE ${filter.where}`,
      ),
    ]);
    settings = results[0][0];
    rows = results[1];
    sessions = results[2];
    counts = results[3];
    registrationCount = Number(results[4][0].total);
    available = Boolean(settings);
    notices = await prisma.$queryRaw(
      Prisma.sql`SELECT n.id,r.fullName,n.kind,n.status,n.attempts,n.lastError FROM training_outbox n JOIN training_registrations r ON r.id=n.registrationId WHERE ${filter.where} AND n.status IN ('FAILED','REVIEW') ORDER BY n.updatedAt DESC LIMIT 50`,
    );
  } catch {
    available = false;
  }
  if (available) {
    try {
      [measurements, sourceGroups] = await Promise.all([
        rows.length
          ? prisma.$queryRaw<TrainingMeasurement[]>(
              Prisma.sql`SELECT * FROM training_measurement WHERE registrationId IN (${Prisma.join(rows.map((row) => row.id))})`,
            )
          : Promise.resolve([]),
        prisma.$queryRaw<SourceGroup[]>(
          Prisma.sql`SELECT m.consent,JSON_UNQUOTE(JSON_EXTRACT(m.source,'$.utm_source')) AS sourceLabel,JSON_UNQUOTE(JSON_EXTRACT(m.source,'$.utm_medium')) AS mediumLabel,JSON_UNQUOTE(JSON_EXTRACT(m.source,'$.referrer')) AS referrerLabel,JSON_UNQUOTE(JSON_EXTRACT(m.source,'$.utm_campaign')) AS campaignLabel,COUNT(*) AS total,COALESCE(SUM(m.status='SENT'),0) AS received,COALESCE(SUM(m.status='FAILED'),0) AS failed,COALESCE(SUM(m.status IN ('PENDING','SENDING')),0) AS pending,COALESCE(SUM(m.status='SKIPPED'),0) AS skipped,SUM(m.registrationId IS NULL) AS unrecorded FROM training_registrations r LEFT JOIN training_measurement m ON m.registrationId=r.id WHERE ${filter.where} GROUP BY m.consent,sourceLabel,mediumLabel,referrerLabel,campaignLabel`,
        ),
      ]);
    } catch (error) {
      measurementsAvailable = false;
      console.error("Training measurement read unavailable", {
        code: (error as { code?: string }).code || "READ_FAILED",
      });
    }
  }
  const count = (status: string) =>
    Number(counts.find((row) => row.status === status)?.total || 0);
  return (
    <div className="mx-auto max-w-[1440px] space-y-7 px-4 py-7 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Live learning
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">Training</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
            One practical class. Every Saturday, 7–8pm WAT. Registrants are
            assigned the next available session.
          </p>
        </div>
        <span className="rounded-full bg-secondary px-4 py-2 text-xs font-medium text-secondary-foreground">
          {settings?.enabled ? "Registration open" : "Registration paused"}
        </span>
      </header>
      {process.env.NODE_ENV !== "production" && (
        <p className="rounded-xl bg-secondary px-5 py-3 text-sm text-secondary-foreground">
          Local preview · registrations use the isolated database. Real email
          sends and Zoom room creation are disabled.
        </p>
      )}
      {!available ? (
        <section className={panel}>
          <h2 className="font-semibold">
            Training is not ready on this database
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            The training tables must be installed before registration can open.
            No changes have been made to existing accounts or orders.
          </p>
        </section>
      ) : (
        <>
          <TrainingDateFilter
            key={[filter.period, params.start, params.end, q].join(":")}
            period={filter.period as PaymentPeriod}
            start={params.start}
            end={params.end}
            q={q}
            error={filter.error}
          />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [Users, "Registrations", registrationCount],
              [Mail, "Emails queued", count("PENDING")],
              [Users, "Emails sent", count("SENT")],
              [
                CalendarClock,
                "Emails to review",
                count("FAILED") + count("REVIEW"),
              ],
            ].map(([Icon, label, value]) => {
              const Metric = Icon as typeof Mail;
              return (
                <section
                  key={String(label)}
                  className="rounded-2xl bg-card p-5 sm:p-6"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm text-muted-foreground">
                      {String(label)}
                    </p>
                    <Metric className="h-5 w-5 shrink-0 text-primary" />
                  </div>
                  <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums">
                    {Number(value).toLocaleString()}
                  </p>
                </section>
              );
            })}
          </div>
          <p className="px-1 text-xs text-muted-foreground">
            {filter.label}
            {q ? " · matching search" : ""} · email figures count messages for
            these registrants, not individual people.
          </p>
          <TrainingSnapshot
            groups={sourceGroups}
            scope={filter.label + (q ? " · matching search" : "")}
            available={measurementsAvailable}
          />
          <section id="registrations" className={panel}>
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)] xl:items-center">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold">Registrations</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Latest 100 matching registrations. Open a person’s record for
                  source, consent, email and Meta delivery details. A Zoom click
                  is not proof of attendance.
                </p>
              </div>
              <form role="search" aria-label="Search training registrations" className="w-full min-w-0">
                <input type="hidden" name="period" value={filter.period} />
                {params.start && (
                  <input type="hidden" name="start" value={params.start} />
                )}
                {params.end && (
                  <input type="hidden" name="end" value={params.end} />
                )}
                <AdminSearchInput
                  name="q"
                  defaultValue={q}
                  aria-label="Find a registration"
                  placeholder="Name or email"
                  autoComplete="off"
                  actionType="submit"
                />
              </form>
            </div>
            <TrainingRegistrations
              rows={rows}
              measurements={measurements}
              available={measurementsAvailable}
              canEdit={canEdit}
            />
          </section>
          <section className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div>
                <h2 className="text-lg font-semibold">Registration & Zoom</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  {settings?.zoomMeetingId
                    ? `Meeting ${settings.zoomMeetingId} · ${settings.zoomVerifiedAt ? "Verified " + date(settings.zoomVerifiedAt) : "Verification needed"}`
                    : "A dedicated reusable Zoom room has not been set up."}
                </p>
              </div>
              {canEdit && (
                <TrainingForm>
                  <input
                    type="hidden"
                    name="action"
                    value={settings?.enabled ? "pause" : "open"}
                  />
                  <button className={buttons.primary} type="submit">
                    {settings?.enabled
                      ? "Pause registration"
                      : "Open registration"}
                  </button>
                </TrainingForm>
              )}
            </div>
            {canEdit && (
              <details className="mt-6">
                <summary className="cursor-pointer text-sm font-medium">
                  Manage training room
                </summary>
                <p className="my-4 max-w-2xl text-sm leading-6 text-muted-foreground">
                  Use a dedicated Sure Imports room. Verify the host’s Zoom
                  licence and attendee capacity before opening registration.
                  Local previews cannot create live Zoom meetings. If setup is
                  interrupted, verify the existing meeting ID rather than
                  creating a duplicate.
                </p>
                <div className="flex flex-wrap items-start gap-5">
                  {settings?.zoomProvisionStatus === "IDLE" && (
                    <TrainingForm confirmMessage="Create a dedicated reusable Zoom meeting in the Sure Imports account?">
                      <input type="hidden" name="action" value="create_room" />
                      <button className={buttons.outline} type="submit">
                        <Video className="mr-2 h-4 w-4" />
                        Create training room
                      </button>
                    </TrainingForm>
                  )}
                  <TrainingForm className="flex flex-wrap items-end gap-3">
                    <input type="hidden" name="action" value="verify_room" />
                    <label className="grid gap-2 text-xs font-medium">
                      Existing meeting ID
                      <input
                        name="meetingId"
                        inputMode="numeric"
                        pattern="[0-9]{9,11}"
                        required
                        maxLength={11}
                        defaultValue={settings?.zoomMeetingId || ""}
                        className="px-3 py-2"
                      />
                    </label>
                    <button className={buttons.outline} type="submit">
                      Verify existing room
                    </button>
                  </TrainingForm>
                </div>
              </details>
            )}
          </section>
          <InvitationAdmin canEdit={canEdit} />
          <section className={panel}>
            <h2 className="text-lg font-semibold">Sessions</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Cancelling a session stops its reminders and queues a cancellation
              email. Future registrations move to the next open Saturday.
            </p>
            <div className="mt-5 divide-y divide-border">
              {sessions.length ? (
                sessions.map((session) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-4 py-4"
                    key={session.startsAt.toISOString()}
                  >
                    <div>
                      <p className="font-medium">
                        {date(session.startsAt)} · 7pm WAT
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {Number(session.total)} registered ·{" "}
                        {session.status === "OPEN" ? "Open" : "Cancelled"}
                      </p>
                    </div>
                    {canEdit &&
                      session.status === "OPEN" &&
                      session.startsAt.getTime() > Date.now() && (
                        <TrainingForm confirmMessage="Cancel this session and notify its registrants? This will not enrol them for a later date.">
                          <input
                            type="hidden"
                            name="id"
                            value={session.startsAt.toISOString()}
                          />
                          <input
                            type="hidden"
                            name="action"
                            value="cancel_session"
                          />
                          <button type="submit" className={buttons.ghost}>
                            Cancel session
                          </button>
                        </TrainingForm>
                      )}
                  </div>
                ))
              ) : (
                <p className="py-4 text-sm text-muted-foreground">
                  Your first session appears when someone registers.
                </p>
              )}
            </div>
          </section>

          {notices.length > 0 && (
            <section className={panel}>
              <h2 className="text-lg font-semibold">
                Messages needing attention
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Check Brevo’s transactional log before resolving an uncertain
                send. These messages are held to prevent duplicates.
              </p>
              <div className="mt-5 space-y-4">
                {notices.map((notice) => (
                  <div
                    key={notice.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-secondary/40 p-4"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {notice.fullName} ·{" "}
                        {notice.kind.toLowerCase().replaceAll("_", " ")}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {notice.status === "REVIEW"
                          ? "Delivery outcome needs review"
                          : "Provider rejected the message"}{" "}
                        · {notice.attempts} attempts
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Reference: {notice.id}
                      </p>
                    </div>
                    {canEdit &&
                      notice.status === "FAILED" &&
                      notice.lastError === "EMAIL_REJECTED" &&
                      notice.attempts < 5 && (
                        <TrainingForm>
                          <input
                            type="hidden"
                            name="action"
                            value="retry_rejected"
                          />
                          <input type="hidden" name="id" value={notice.id} />
                          <button className={buttons.outline} type="submit">
                            Retry rejected message
                          </button>
                        </TrainingForm>
                      )}
                  </div>
                ))}
              </div>
            </section>
          )}
          <p className="px-1 text-xs leading-6 text-muted-foreground">
            Reminders: Friday 7pm, Saturday 6pm and 6:45pm WAT. Late registrants
            receive only reminders still in the future. Uncertain send outcomes
            are held for review; they are never automatically resent.
          </p>
        </>
      )}
    </div>
  );
}
