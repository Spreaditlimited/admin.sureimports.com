import { ExternalLink, LockKeyhole, ShieldCheck } from "lucide-react";
import licence from "@/config/ncc-licence.json";
export default function NccLicenceSettings() {
  return (
    <section
      id="ncc-licence"
      className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 text-primary" />
          <div>
            <h2 className="font-semibold">NCC class licence</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Verified company details used on shop receipts.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground">
          <LockKeyhole className="h-3 w-3" />
          Read-only
        </span>
      </header>
      <div className="space-y-5 p-5">
        <dl className="grid gap-5 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Licence number</dt>
            <dd className="mt-1 break-all font-mono text-sm font-semibold">
              {licence.licenceNumber}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Licensee</dt>
            <dd className="mt-1 text-sm font-semibold">{licence.licensee}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Licence type</dt>
            <dd className="mt-1 text-sm">{licence.licenceType}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Effective date</dt>
            <dd className="mt-1 text-sm">
              {new Date(
                licence.effectiveDate + "T00:00:00+01:00",
              ).toLocaleDateString("en-GB", {
                timeZone: "Africa/Lagos",
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Validity</dt>
            <dd className="mt-1 text-sm">
              {licence.validity}. The certificate lists no expiry date.
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
          <p className="max-w-xl text-xs leading-relaxed text-muted-foreground">
            Maintained centrally from the issued certificate. These details
            cannot be edited here, including by super admins.
          </p>
          <a
            target="_blank"
            rel="noopener noreferrer"
            href="/api/admin/licence/certificate"
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium"
          >
            View licence certificate
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>
    </section>
  );
}
