import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ReactNode } from "react";
import { ChevronDown, CalendarDays } from "lucide-react";
import {
  consentLabel,
  measurementDate,
  measurementStatus,
  measurementTone,
  sourceSummary,
  trainingSource,
  type TrainingMeasurement,
} from "@/lib/trainingMeasurement";
import { adminButtons as buttons } from "@/lib/ui/admin-buttons";
import TrainingForm from "./TrainingForm";
export type TrainingRegistration = {
  id: string;
  fullName: string;
  email: string;
  whatsapp: string;
  createdAt: Date;
  startsAt: Date;
  status: string;
  sessionStatus: string;
  joinedAt: Date | null;
  remindersStoppedAt: Date | null;
  confirmation: string | null;
  pending: bigint;
  problems: bigint;
};
function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1.5 break-words text-sm font-medium [overflow-wrap:anywhere]">
        {children === null || children === undefined || children === ""
          ? "Not recorded"
          : children}
      </dd>
    </div>
  );
}
export default async function TrainingRegistrations({
  rows,
  measurements,
  available,
  canEdit,
}: {
  rows: TrainingRegistration[];
  measurements: TrainingMeasurement[];
  available: boolean;
  canEdit: boolean;
}) {
  const bookings = rows.length
    ? await prisma.$queryRaw<
        Array<{
          id: string;
          registrationId: string;
          startsAt: Date;
          previousStartsAt: Date;
          status: string;
          sessionStatus: string;
          createdAt: Date;
          joinedAt: Date | null;
        }>
      >(
        Prisma.sql`SELECT b.id,b.registrationId,b.startsAt,b.previousStartsAt,b.status,b.createdAt,b.joinedAt,s.status sessionStatus FROM training_rebookings b JOIN training_sessions s ON s.startsAt=b.startsAt WHERE b.registrationId IN (${Prisma.join(rows.map((row) => row.id))}) ORDER BY b.startsAt DESC`,
      )
    : [];
  const records = new Map(measurements.map((m) => [m.registrationId, m]));
  return (
    <div className="mt-6 space-y-3">
      {rows.map((row) => {
        const m = records.get(row.id),
          source = trainingSource(m?.source),
          origin = sourceSummary(m?.consent ?? null, m?.source),
          delivery = measurementStatus(m);
        return (
          <details
            key={row.id}
            className="group overflow-hidden rounded-xl bg-secondary/30 open:bg-secondary/40"
          >
            <summary className="grid grid-cols-2 cursor-pointer list-none gap-4 p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:p-5 lg:grid-cols-[1.15fr_1fr_1fr_auto] lg:items-center [&::-webkit-details-marker]:hidden">
              <div className="col-span-2 flex min-w-0 items-start justify-between gap-3 lg:col-span-1">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{row.fullName}</p>
                  <p className="mt-1 break-all text-xs text-muted-foreground">
                    {row.email}
                  </p>
                </div>
                <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 lg:hidden" />
              </div>
              <div className="min-w-0">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Registration source
                </p>
                <p className="text-sm font-medium">
                  {available ? origin.label : "Temporarily unavailable"}
                </p>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {source.utm_campaign || "No campaign recorded"}
                </p>
              </div>
              <div>
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Meta delivery
                </p>
                <span
                  className={
                    "inline-flex rounded-full px-2.5 py-1 text-xs font-medium " +
                    measurementTone(available ? delivery.tone : "muted")
                  }
                >
                  {available ? delivery.label : "Unavailable"}
                </span>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Optional cookies:{" "}
                  {available ? consentLabel(m?.consent) : "Unavailable"}
                </p>
              </div>
              <ChevronDown className="hidden h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180 lg:block" />
            </summary>
            <div className="space-y-6 border-t border-border/60 p-4 sm:p-5">
              <div>
                <h3 className="text-sm font-semibold">
                  Registration & communication
                </h3>
                <dl className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                  <Detail label="Registered">
                    {measurementDate(row.createdAt)}
                  </Detail>
                  <Detail label="WhatsApp">{row.whatsapp}</Detail>
                  <Detail label="Original session">
                    <span className="inline-flex items-start gap-2">
                      <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      {measurementDate(row.startsAt)} ·{" "}
                      {row.sessionStatus === "OPEN" ? "Open" : "Cancelled"}
                    </span>
                  </Detail>
                  <Detail label="Original attendance">
                    {row.status === "ATTENDED"
                      ? "Attended"
                      : row.status === "NO_SHOW"
                        ? "Did not attend"
                        : "Registered"}
                  </Detail>
                  <Detail label="Confirmation email">
                    <span className="capitalize">
                      {row.confirmation?.toLowerCase() || "Not queued"}
                    </span>
                  </Detail>
                  <Detail label="Email queue">
                    {Number(row.pending)} queued · {Number(row.problems)} need
                    review{row.remindersStoppedAt ? " · Reminders off" : ""}
                    {Number(row.problems) > 0 && (
                      <a
                        href="#training-email-review"
                        className="mt-2 block text-primary underline underline-offset-4"
                      >
                        Review emails
                      </a>
                    )}
                  </Detail>
                  <Detail label="Joining button used">
                    {row.joinedAt
                      ? measurementDate(row.joinedAt)
                      : "No click recorded"}
                  </Detail>
                </dl>
              </div>
              <div>
                <h3 className="text-sm font-semibold">Source & campaign</h3>
                {available && m ? (
                  <>
                    <dl className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                      <Detail label="Source">{origin.label}</Detail>
                      <Detail label="Optional-cookie choice">
                        {consentLabel(m?.consent)}
                      </Detail>
                      {[
                        ["Campaign", source.utm_campaign],
                        ["Channel label", source.utm_source],
                        ["Medium", source.utm_medium],
                        ["Creative / shared link", source.utm_content],
                        ["Keyword label", source.utm_term],
                        ["Referrer category", source.referrer],
                      ]
                        .filter(([, value]) => value)
                        .map(([label, value]) => (
                          <Detail key={label} label={label as string}>
                            {value}
                          </Detail>
                        ))}
                    </dl>
                    <p className="mt-4 text-xs leading-5 text-muted-foreground">
                      Campaign tags describe the saved journey. A WhatsApp
                      follow-up or Facebook tag alone does not prove an ad
                      conversion.
                    </p>
                  </>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    {available
                      ? "Source information was not recorded for this registration."
                      : "Measurement details could not be loaded. Registration details remain available."}
                  </p>
                )}
              </div>
              {available && (
                <div>
                  <h3 className="text-sm font-semibold">
                    Meta delivery record
                  </h3>
                  <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
                    {delivery.detail}
                  </p>
                  {m && (
                    <>
                      <dl className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                        <Detail label="Delivery attempts">
                          {m ? m.attempts : "Not recorded"}
                        </Detail>
                        <Detail label="Events acknowledged">
                          {m?.eventsReceived ?? "Not recorded"}
                        </Detail>
                        <Detail label="Received at">
                          {measurementDate(m?.sentAt)}
                        </Detail>
                        <Detail label="Last updated">
                          {measurementDate(m?.updatedAt)}
                        </Detail>
                        <Detail label="Browser matching signal">
                          {m
                            ? m.hasFbp
                              ? "Present"
                              : "Absent"
                            : "Not recorded"}
                        </Detail>
                        <Detail label="Ad-click matching signal">
                          {m
                            ? m.hasFbc
                              ? "Present"
                              : "Absent"
                            : "Not recorded"}
                        </Detail>
                        <Detail label="Failure code">
                          {m?.lastError || "None recorded"}
                        </Detail>
                        <Detail label="Processing note">
                          {m?.reason?.replaceAll("_", " ").toLowerCase() ||
                            "None recorded"}
                        </Detail>
                      </dl>
                      <details className="mt-5 rounded-lg bg-background/60 p-4">
                        <summary className="cursor-pointer text-xs font-medium text-primary">
                          References for troubleshooting
                        </summary>
                        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                          <Detail label="Registration reference">
                            {row.id}
                          </Detail>
                          <Detail label="Meta event reference">
                            <span className="font-mono text-xs">
                              {m?.eventId}
                            </span>
                          </Detail>
                          <Detail label="Meta receipt reference">
                            {m?.providerTrace}
                          </Detail>
                          <Detail label="Campaign / ad set / ad references">
                            {[
                              source.campaign_id,
                              source.adset_id,
                              source.ad_id,
                            ].some(Boolean) ? (
                              <span>
                                {source.campaign_id || "—"} /{" "}
                                {source.adset_id || "—"} / {source.ad_id || "—"}
                              </span>
                            ) : (
                              "Not recorded"
                            )}
                          </Detail>
                        </dl>
                      </details>
                    </>
                  )}
                </div>
              )}
              {bookings.some(
                (booking) => booking.registrationId === row.id,
              ) && (
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold">Return bookings</h3>
                  <p className="text-xs text-muted-foreground">
                    The original registration, referral credit and acquisition
                    source are preserved.
                  </p>
                  {bookings
                    .filter((booking) => booking.registrationId === row.id)
                    .map((booking) => (
                      <div
                        key={booking.id}
                        className="rounded-xl bg-background/70 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-medium">
                              {new Intl.DateTimeFormat("en-GB", {
                                timeZone: "Africa/Lagos",
                                dateStyle: "long",
                              }).format(booking.startsAt)}{" "}
                              · 7–8pm WAT
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              Reserved {measurementDate(booking.createdAt)} ·{" "}
                              {booking.sessionStatus !== "OPEN"
                                ? "Cancelled"
                                : booking.status === "ATTENDED"
                                  ? "Attended"
                                  : booking.status === "NO_SHOW"
                                    ? "Did not attend"
                                    : "Place reserved"}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              Joining button:{" "}
                              {booking.joinedAt
                                ? measurementDate(booking.joinedAt)
                                : "Not used"}
                            </p>
                          </div>
                        </div>
                        {canEdit &&
                          booking.sessionStatus === "OPEN" &&
                          booking.startsAt.getTime() <= Date.now() && (
                            <TrainingForm className="mt-4 flex flex-wrap items-end gap-3">
                              <input
                                type="hidden"
                                name="action"
                                value="attendance"
                              />
                              <input type="hidden" name="id" value={row.id} />
                              <input
                                type="hidden"
                                name="bookingKey"
                                value={booking.id}
                              />
                              <label className="grid gap-2 text-xs font-medium">
                                Attendance for this class
                                <select
                                  name="status"
                                  defaultValue={
                                    booking.status === "ATTENDED"
                                      ? "ATTENDED"
                                      : "NO_SHOW"
                                  }
                                >
                                  <option value="ATTENDED">Attended</option>
                                  <option value="NO_SHOW">
                                    Did not attend
                                  </option>
                                </select>
                              </label>
                              <button className={buttons.compact} type="submit">
                                Save attendance
                              </button>
                            </TrainingForm>
                          )}
                      </div>
                    ))}
                </section>
              )}
              {canEdit &&
                row.sessionStatus === "OPEN" &&
                row.startsAt.getTime() <= Date.now() && (
                  <TrainingForm className="flex flex-wrap items-end gap-3">
                    <input type="hidden" name="action" value="attendance" />
                    <input type="hidden" name="id" value={row.id} />
                    <label className="grid gap-2 text-xs font-medium">
                      Original session attendance
                      <select
                        name="status"
                        defaultValue={
                          row.status === "ATTENDED" ? "ATTENDED" : "NO_SHOW"
                        }
                      >
                        <option value="ATTENDED">Attended</option>
                        <option value="NO_SHOW">Did not attend</option>
                      </select>
                    </label>
                    <button className={buttons.compact} type="submit">
                      Save attendance
                    </button>
                  </TrainingForm>
                )}
            </div>
          </details>
        );
      })}
      {!rows.length && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No registrations found.
        </p>
      )}
    </div>
  );
}
