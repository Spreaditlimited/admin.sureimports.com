
import { DisclosureSummary } from '@/components/ui/disclosure';
import { prisma } from "@/lib/prisma";
import { adminButtons as buttons } from "@/lib/ui/admin-buttons";
import TrainingForm from "./TrainingForm";
export default async function InvitationAdmin({
  canEdit,
}: {
  canEdit: boolean;
}) {
  const [settings] = await prisma.$queryRaw<
    Array<{ enabled: number }>
  >`SELECT enabled FROM training_invite_settings WHERE programmeId='china-import-training'`;
  const review = await prisma.$queryRaw<
    Array<{ id: string; name: string; inviter: string; reason: string }>
  >`SELECT f.referredId AS id,r.fullName AS name,o.fullName AS inviter,f.reason FROM training_referrals f JOIN training_registrations r ON r.id=f.referredId JOIN training_registrations o ON o.id=f.referrerId WHERE f.status='REVIEW' ORDER BY f.createdAt LIMIT 50`;
  const leaders = await prisma.$queryRaw<
    Array<{
      id: string;
      name: string;
      hidden: number;
      publicRecognition: number;
      total: bigint;
    }>
  >`SELECT p.registrationId AS id,r.fullName AS name,p.hidden,p.publicRecognition,COUNT(f.referredId) AS total FROM training_invite_profiles p JOIN training_registrations r ON r.id=p.registrationId LEFT JOIN training_referrals f ON f.referrerId=p.registrationId AND f.status='CONFIRMED' GROUP BY p.registrationId,r.fullName,p.hidden,p.publicRecognition ORDER BY total DESC LIMIT 20`;
  return (
    <section className="space-y-6 rounded-2xl bg-card p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-5">
        <div>
          <h2 className="text-lg font-semibold">Invitations & recognition</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            Credit follows explicit email confirmation. Ten confirmed
            invitations unlock a personal first-order reward: 7.5% purchasing fee
            instead of 10% (25% off the purchasing fee). Pausing stops new attribution, sharing and code
            applications; existing commitments remain saved.
          </p>
        </div>
        {canEdit && (
          <TrainingForm>
            <input
              type="hidden"
              name="action"
              value={settings?.enabled ? "invites_pause" : "invites_open"}
            />
            <button type="submit" className={buttons.outline}>
              {settings?.enabled ? "Pause invitations" : "Enable invitations"}
            </button>
          </TrainingForm>
        )}
      </div>
      <div>
        <h3 className="font-medium">Invitations to check</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Latest 50. Shared phones and email aliases need a human check. Accept
          only if this is a different person. Accepting does not bypass email
          confirmation.
        </p>
        {review.length ? (
          review.map((r) => (
            <div key={r.id} className="mt-4 rounded-xl bg-secondary/50 p-4">
              <p className="text-sm font-medium">
                {r.name} · invited by {r.inviter}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{r.reason}</p>
              {canEdit && (
                <TrainingForm className="mt-4 flex flex-wrap items-end gap-3">
                  <input type="hidden" name="action" value="invite_review" />
                  <input type="hidden" name="id" value={r.id} />
                  <label className="grid gap-2 text-xs">
                    Decision
                    <select name="decision" className="rounded-lg px-3 py-2">
                      <option value="accept">Different person — accept</option>
                      <option value="exclude">Exclude invitation</option>
                    </select>
                  </label>
                  <label className="grid flex-1 gap-2 text-xs">
                    Reason
                    <input
                      name="reason"
                      minLength={8}
                      maxLength={200}
                      required
                      className="min-w-48 rounded-lg px-3 py-2"
                    />
                  </label>
                  <button type="submit" className={buttons.primary}>
                    Save review
                  </button>
                </TrainingForm>
              )}
            </div>
          ))
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">
            No invitations need review.
          </p>
        )}
      </div>
      <details>
        <DisclosureSummary className="cursor-pointer text-sm font-medium">
          Recognition visibility · leading 20 inviters
        </DisclosureSummary>
        <p className="mt-3 text-xs text-muted-foreground">
          Hiding a profile removes it from the public board and stops new
          invitations through its link. It does not erase earned credit. A
          customer must opt in before appearing publicly.
        </p>
        <div className="mt-4 divide-y divide-border">
          {leaders.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-4 py-4"
            >
              <div>
                <p className="text-sm font-medium">{r.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {Number(r.total)} confirmed ·{" "}
                  {r.hidden
                    ? "Hidden"
                    : r.publicRecognition
                      ? "Opted in"
                      : "Private"}
                </p>
              </div>
              {canEdit && (
                <TrainingForm>
                  <input
                    type="hidden"
                    name="action"
                    value={r.hidden ? "invite_show" : "invite_hide"}
                  />
                  <input type="hidden" name="id" value={r.id} />
                  <button type="submit" className={buttons.ghost}>
                    {r.hidden ? "Restore visibility" : "Hide from board"}
                  </button>
                </TrainingForm>
              )}
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
