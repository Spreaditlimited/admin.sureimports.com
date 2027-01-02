"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { trainingAccess } from "@/lib/trainingAccess";
import { runAdminAction } from "@/lib/activity/action";
import { prisma } from "@/lib/prisma";

const programme = "china-import-training";
export async function trainingAction(formData: FormData) {
  return runAdminAction(
    "/dashboard/training/actions:trainingAction",
    { formData },
    async () => {
      if (!(await trainingAccess(true)).ok)
        throw Error("You do not have permission to update training.");
      const action = String(formData.get("action") || "");
      const id = String(formData.get("id") || "");
      if (action === "create_room" || action === "verify_room") {
        const secret = process.env.TRAINING_ADMIN_SECRET;
        if (!secret || secret.length < 32)
          throw Error(
            "Configure TRAINING_ADMIN_SECRET in both Sure Imports applications before setting up Zoom.",
          );
        const base =
          process.env.SUREIMPORTS_SITE_URL ||
          (process.env.NODE_ENV === "development"
            ? "http://localhost:3024"
            : "https://www.sureimports.com");
        const meetingId = String(formData.get("meetingId") || "").trim();
        if (action === "verify_room" && !/^\d{9,11}$/.test(meetingId))
          throw Error("Enter the existing Zoom meeting ID, using digits only.");
        const response = await fetch(new URL("/api/training/room", base), {
          method: "POST",
          headers: {
            Authorization: `Bearer ${secret}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(action === "verify_room" ? { meetingId } : {}),
          signal: AbortSignal.timeout(30000),
          cache: "no-store",
        });
        const result = await response.json();
        if (!response.ok || !result.ok)
          throw Error(result.error || "Zoom setup requires review.");
      } else {
        await prisma.$transaction(async (tx) => {
          const [settings] = await tx.$queryRaw<
            Array<{ zoomVerifiedAt: Date | null; zoomProvisionStatus: string }>
          >`SELECT zoomVerifiedAt,zoomProvisionStatus FROM training_programmes WHERE id=${programme} FOR UPDATE`;
          if (!settings)
            throw Error("Install the training migration before continuing.");
          if (action === "open" || action === "pause") {
            if (
              action === "open" &&
              (!settings.zoomVerifiedAt ||
                settings.zoomProvisionStatus !== "READY")
            )
              throw Error(
                "Set up and verify the Zoom room before opening registration.",
              );
            await tx.$executeRaw`UPDATE training_programmes SET enabled=${action === "open"},updatedAt=NOW(3) WHERE id=${programme}`;
          } else if (action === "invites_open" || action === "invites_pause") {
            await tx.$executeRaw`UPDATE training_invite_settings SET enabled=${action === "invites_open"},updatedAt=NOW(3) WHERE programmeId=${programme}`;
          } else if (action === "invite_review") {
            const decision = String(formData.get("decision") || "");
            const reason = String(formData.get("reason") || "").trim();
            if (
              !["accept", "exclude"].includes(decision) ||
              reason.length < 8 ||
              reason.length > 200
            )
              throw Error(
                "Choose a decision and explain it in 8–200 characters.",
              );
            const [row] = await tx.$queryRaw<
              Array<{ confirmedAt: Date | null; status: string }>
            >`SELECT r.confirmedAt,f.status FROM training_referrals f JOIN training_registrations r ON r.id=f.referredId WHERE f.referredId=${id}`;
            if (!row || row.status !== "REVIEW")
              throw Error("This invitation has already been reviewed.");
            const status =
              decision === "exclude"
                ? "EXCLUDED"
                : row.confirmedAt
                  ? "CONFIRMED"
                  : "PENDING";
            await tx.$executeRaw`UPDATE training_referrals SET status=${status},reason=${reason},reviewedAt=NOW(3),confirmedAt=${status === "CONFIRMED" ? row.confirmedAt : null} WHERE referredId=${id}`;
          } else if (action === "invite_hide" || action === "invite_show") {
            await tx.$executeRaw`UPDATE training_invite_profiles SET hidden=${action === "invite_hide"} WHERE registrationId=${id}`;
          } else if (action === "cancel_session") {
            const startsAt = new Date(id);
            if (
              !Number.isFinite(startsAt.getTime()) ||
              startsAt.getTime() <= Date.now()
            )
              throw Error("Only a future session can be cancelled.");
            const [session] = await tx.$queryRaw<
              Array<{ status: string }>
            >`SELECT status FROM training_sessions WHERE startsAt=${startsAt}`;
            if (!session || session.status !== "OPEN")
              throw Error("This session is already closed.");
            await tx.$executeRaw`UPDATE training_sessions SET status='CANCELLED',updatedAt=NOW(3) WHERE startsAt=${startsAt}`;
            const registrations = await tx.$queryRaw<
              Array<{ id: string; bookingKey: string }>
            >`SELECT id,'' bookingKey FROM training_registrations WHERE startsAt=${startsAt} AND status='REGISTERED' UNION ALL SELECT registrationId id,id bookingKey FROM training_rebookings WHERE startsAt=${startsAt} AND status='REGISTERED'`;
            for (const row of registrations) {
              await tx.$executeRaw`UPDATE training_outbox SET status='CANCELLED',updatedAt=NOW(3) WHERE registrationId=${row.id} AND bookingKey=${row.bookingKey} AND status='PENDING'`;
              await tx.$executeRaw`INSERT IGNORE INTO training_outbox(id,registrationId,bookingKey,kind,dueAt) VALUES(${randomUUID()},${row.id},${row.bookingKey},'CANCELLED',NOW(3))`;
            }
          } else if (action === "attendance") {
            const status = String(formData.get("status") || "");
            if (!["ATTENDED", "NO_SHOW"].includes(status))
              throw Error("Choose an attendance outcome.");
            const bookingKey = String(formData.get("bookingKey") || "");
            const [row] = bookingKey
              ? await tx.$queryRaw<
                  Array<{ startsAt: Date; sessionStatus: string }>
                >`SELECT b.startsAt,s.status sessionStatus FROM training_rebookings b JOIN training_sessions s ON s.startsAt=b.startsAt WHERE b.id=${bookingKey} AND b.registrationId=${id}`
              : await tx.$queryRaw<
                  Array<{ startsAt: Date; sessionStatus: string }>
                >`SELECT r.startsAt,s.status AS sessionStatus FROM training_registrations r JOIN training_sessions s ON s.startsAt=r.startsAt WHERE r.id=${id}`;
            if (
              !row ||
              row.sessionStatus !== "OPEN" ||
              Date.now() <
                row.startsAt.getTime() + (status === "NO_SHOW" ? 3600000 : 0)
            )
              throw Error(
                "Attendance can only be recorded after the session has started; no-show after it has ended.",
              );
            if (bookingKey)
              await tx.$executeRaw`UPDATE training_rebookings SET status=${status},updatedAt=NOW(3) WHERE id=${bookingKey} AND registrationId=${id}`;
            else
              await tx.$executeRaw`UPDATE training_registrations SET status=${status},updatedAt=NOW(3) WHERE id=${id}`;
          } else if (action === "retry_rejected") {
            // An uncertain provider acknowledgement must never be blindly resent.
            await tx.$executeRaw`UPDATE training_outbox SET status='PENDING',dueAt=NOW(3),lastError=NULL,updatedAt=NOW(3) WHERE id=${id} AND status='FAILED' AND lastError='EMAIL_REJECTED' AND attempts<5`;
          } else throw Error("Unknown training action.");
        });
      }
      revalidatePath("/dashboard/training");
    },
  );
}
