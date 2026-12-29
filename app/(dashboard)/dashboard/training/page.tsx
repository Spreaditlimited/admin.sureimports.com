import InvitationAdmin from "./InvitationAdmin";
import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { CalendarClock, Users, Mail, Video } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { trainingAccess } from "@/lib/trainingAccess";
import { adminButtons as buttons } from "@/lib/ui/admin-buttons";
import {
  AdminSearchInput,
  AdminSearchButton,
} from "@/components/search/AdminSearchInput";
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
type Row = {
  id: string;
  fullName: string;
  email: string;
  whatsapp: string;
  startsAt: Date;
  status: string;
  sessionStatus: string;
  joinedAt: Date | null;
  remindersStoppedAt: Date | null;
  confirmation: string | null;
  pending: bigint;
  problems: bigint;
};
export default async function TrainingPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  if (!(await trainingAccess()).ok) redirect("/dashboard");
  const canEdit = (await trainingAccess(true)).ok;
  const q = String((await searchParams).q || "")
    .trim()
    .slice(0, 80);
  let settings: Settings | undefined,
    rows: Row[] = [],
    sessions: Array<{ startsAt: Date; status: string; total: bigint }> = [],
    counts: Array<{ status: string; total: bigint }> = [];
  let available = true;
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
      prisma.$queryRaw<Row[]>(
        Prisma.sql`SELECT r.id,r.fullName,r.email,r.whatsapp,r.startsAt,r.status,r.joinedAt,r.remindersStoppedAt,s.status AS sessionStatus,MAX(CASE WHEN n.kind='CONFIRMATION' THEN n.status END) AS confirmation,SUM(n.status='PENDING') AS pending,SUM(n.status IN ('FAILED','REVIEW')) AS problems FROM training_registrations r JOIN training_sessions s ON s.startsAt=r.startsAt LEFT JOIN training_outbox n ON n.registrationId=r.id ${q ? Prisma.sql`WHERE r.fullName LIKE ${"%" + q + "%"} OR r.email LIKE ${"%" + q + "%"}` : Prisma.empty} GROUP BY r.id,r.fullName,r.email,r.whatsapp,r.startsAt,r.status,r.joinedAt,r.remindersStoppedAt,s.status ORDER BY r.createdAt DESC LIMIT 100`,
      ),
      prisma.$queryRaw<
        Array<{ startsAt: Date; status: string; total: bigint }>
      >`SELECT s.startsAt,s.status,COUNT(r.id) AS total FROM training_sessions s LEFT JOIN training_registrations r ON r.startsAt=s.startsAt WHERE s.startsAt>=DATE_SUB(NOW(3),INTERVAL 7 DAY) GROUP BY s.startsAt,s.status ORDER BY s.startsAt LIMIT 12`,
      prisma.$queryRaw<
        Array<{ status: string; total: bigint }>
      >`SELECT status,COUNT(*) AS total FROM training_outbox GROUP BY status`,
    ]);
    settings = results[0][0];
    rows = results[1];
    sessions = results[2];
    counts = results[3];
    available = Boolean(settings);
    notices =
      await prisma.$queryRaw`SELECT n.id,r.fullName,n.kind,n.status,n.attempts,n.lastError FROM training_outbox n JOIN training_registrations r ON r.id=n.registrationId WHERE n.status IN ('FAILED','REVIEW') ORDER BY n.updatedAt DESC LIMIT 50`;
  } catch {
    available = false;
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
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              [Mail, "Awaiting send", count("PENDING")],
              [Users, "Emails sent", count("SENT")],
              [
                CalendarClock,
                "Needs review",
                count("FAILED") + count("REVIEW"),
              ],
            ].map(([Icon, label, value]) => {
              const Metric = Icon as typeof Mail;
              return (
                <section key={String(label)} className={panel}>
                  <Metric className="mb-4 h-5 w-5 text-primary" />
                  <p className="text-sm text-muted-foreground">
                    {String(label)}
                  </p>
                  <p className="mt-1 text-3xl font-semibold tracking-tight">
                    {Number(value).toLocaleString()}
                  </p>
                </section>
              );
            })}
          </div>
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
          <section className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-5">
              <div>
                <h2 className="text-lg font-semibold">Registrations</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Latest 100 registrations. A Zoom click is not proof of
                  attendance.
                </p>
              </div>
              <form className="flex flex-wrap items-end gap-3">
                <AdminSearchInput
                  name="q"
                  defaultValue={q}
                  aria-label="Find a registration"
                  placeholder="Name or email"
                  showAction={false}
                />
                <AdminSearchButton type="submit">Search</AdminSearchButton>
              </form>
            </div>
            <div className="mt-6 overflow-x-auto">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    {[
                      "Registrant",
                      "Session",
                      "Attendance",
                      "Email delivery",
                      "",
                    ].map((label, index) => (
                      <th key={index} className="px-3 py-3 font-medium">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-5">
                        <p className="font-medium">{row.fullName}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.email}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.whatsapp}
                        </p>
                      </td>
                      <td className="px-3 py-5">
                        {date(row.startsAt)}
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.sessionStatus === "OPEN"
                            ? "7–8pm WAT"
                            : "Cancelled"}
                        </p>
                      </td>
                      <td className="px-3 py-5">
                        {row.status === "REGISTERED"
                          ? "Registered"
                          : row.status === "ATTENDED"
                            ? "Attended"
                            : "Did not attend"}
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.joinedAt
                            ? "Joining button used"
                            : "No join click recorded"}
                        </p>
                      </td>
                      <td className="px-3 py-5">
                        <p className="capitalize">
                          {row.confirmation?.toLowerCase() || "Not queued"}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {Number(row.pending)} queued · {Number(row.problems)}{" "}
                          need review
                          {row.remindersStoppedAt ? " · Reminders off" : ""}
                        </p>
                      </td>
                      <td className="px-3 py-5">
                        {canEdit &&
                          row.sessionStatus === "OPEN" &&
                          row.startsAt.getTime() <= Date.now() && (
                            <TrainingForm className="flex flex-wrap gap-2">
                              <input
                                type="hidden"
                                name="action"
                                value="attendance"
                              />
                              <input type="hidden" name="id" value={row.id} />
                              <select
                                name="status"
                                defaultValue={
                                  row.status === "ATTENDED"
                                    ? "ATTENDED"
                                    : "NO_SHOW"
                                }
                                className="max-w-[155px]"
                              >
                                <option value="ATTENDED">Attended</option>
                                <option value="NO_SHOW">Did not attend</option>
                              </select>
                              <button className={buttons.compact} type="submit">
                                Save
                              </button>
                            </TrainingForm>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No registrations found.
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
