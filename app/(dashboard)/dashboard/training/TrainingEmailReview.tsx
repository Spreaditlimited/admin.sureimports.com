import { ChevronDown, MailWarning } from "lucide-react";
import { adminButtons as buttons } from "@/lib/ui/admin-buttons";
import { measurementDate } from "@/lib/trainingMeasurement";
import TrainingForm from "./TrainingForm";

export type TrainingEmailNotice = {
  id: string;
  fullName: string;
  email: string;
  kind: string;
  status: string;
  attempts: number;
  lastError: string | null;
  dueAt: Date;
  updatedAt: Date;
  providerId: string | null;
};

function explanation(notice: TrainingEmailNotice) {
  if (notice.status === "REVIEW")
    return "The send was attempted, but we could not confirm whether Brevo accepted it. Check Brevo’s transactional email log for this recipient and time before sending another email.";
  if (notice.lastError === "EMAIL_REJECTED")
    return "Brevo rejected this send. Check the recipient’s address and Brevo’s transactional email log before retrying.";
  return "This email could not be sent. Check the failure code and Brevo’s transactional email log before taking further action.";
}

export default function TrainingEmailReview({ notices, canEdit }: {
  notices: TrainingEmailNotice[];
  canEdit: boolean;
}) {
  if (!notices.length) return null;
  return (
    <section id="training-email-review" aria-labelledby="training-email-review-heading" className="scroll-mt-28 rounded-2xl bg-card p-5 sm:p-7">
      <div className="flex items-start gap-3">
        <MailWarning aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div>
          <h2 id="training-email-review-heading" className="text-lg font-semibold">Emails needing review</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">Latest 50 matching emails. Open an email record to see its delivery details. Uncertain sends are held to prevent duplicates.</p>
        </div>
      </div>
      <div className="mt-5 space-y-3">
        {notices.map((notice) => (
          <details key={notice.id} className="group rounded-xl bg-secondary/30 open:bg-secondary/40">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold">{notice.fullName}</p>
                <p className="mt-1 break-all text-xs text-muted-foreground">{notice.email}</p>
                <p className="mt-2 text-xs text-muted-foreground"><span className="capitalize">{notice.kind.toLowerCase().replaceAll("_", " ")}</span> · {notice.status === "REVIEW" ? "Send outcome unconfirmed" : "Send failed"}</p>
              </div>
              <span className="flex shrink-0 items-center gap-2 text-xs font-medium text-primary">View details <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" /></span>
            </summary>
            <div className="space-y-5 border-t border-border/60 p-4 sm:p-5">
              <p className="max-w-3xl text-sm leading-6">{explanation(notice)}</p>
              <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
                {[
                  ["Scheduled for · WAT", measurementDate(notice.dueAt)],
                  ["Last updated · WAT", measurementDate(notice.updatedAt)],
                  ["Send attempts", String(notice.attempts)],
                  ["Failure code", notice.lastError || "Not recorded"],
                  ["Brevo message reference", notice.providerId || "No acceptance reference recorded"],
                  ["Email record reference", notice.id],
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mt-1.5 break-words font-medium [overflow-wrap:anywhere]">{value}</dd>
                  </div>
                ))}
              </dl>
              {canEdit && notice.status === "FAILED" && notice.lastError === "EMAIL_REJECTED" && notice.attempts < 5 && (
                <TrainingForm confirmMessage="Retry this rejected email? It will be queued for sending again.">
                  <input type="hidden" name="action" value="retry_rejected" />
                  <input type="hidden" name="id" value={notice.id} />
                  <button className={buttons.outline} type="submit">Retry rejected email</button>
                </TrainingForm>
              )}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
