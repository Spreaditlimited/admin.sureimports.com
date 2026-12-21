"use client";
import { useEffect, useState } from "react";
import { Copy, ExternalLink, Mail } from "lucide-react";
import { adminButtons } from "@/lib/ui/admin-buttons";
type Notice = {
  status: string;
  sentAt: string | null;
  lastError: string | null;
};
export default function FezTrackingDetails({
  trackingUrl,
  notificationEmail,
  notification,
  canEdit,
  busy,
  onEmail,
}: {
  trackingUrl: string;
  notificationEmail: string;
  notification: Notice | null;
  canEdit: boolean;
  busy: boolean;
  onEmail: (email: string) => Promise<void>;
}) {
  const [email, setEmail] = useState(notificationEmail),
    [copyState, setCopyState] = useState("");
  useEffect(() => setEmail(notificationEmail), [notificationEmail]);
  const labels: Record<string, string> = {
    PENDING: "Tracking email queued",
    SENDING: "Sending tracking email…",
    SENT: "Tracking email sent",
    NEEDS_EMAIL: "Add a customer email to enable tracking updates.",
    FAILED:
      "The email could not be sent. Check the address before trying again.",
    REVIEW:
      "This email may already have been sent. Check the email provider before sending it again.",
  };
  async function copy() {
    try {
      await navigator.clipboard.writeText(trackingUrl);
      setCopyState("Tracking link copied.");
    } catch {
      setCopyState("Select and copy the link above.");
    }
  }
  return (
    <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-3 sm:p-4">
      <div>
        <label
          className="block text-sm font-medium"
          htmlFor={"tracking-" + trackingUrl.split("/").at(-1)}
        >
          Customer tracking link
        </label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            id={"tracking-" + trackingUrl.split("/").at(-1)}
            readOnly
            value={trackingUrl}
            onFocus={(e) => e.target.select()}
            className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <button type="button" className={adminButtons.outline} onClick={copy}>
            <Copy className="h-4 w-4" />
            Copy link
          </button>
          <a
            className={adminButtons.outline}
            href={trackingUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink className="h-4 w-4" />
            Open tracking
          </a>
        </div>
        {copyState && (
          <p role="status" className="mt-2 text-xs text-muted-foreground">
            {copyState}
          </p>
        )}
      </div>
      <div className="border-t border-border pt-4">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Mail className="h-4 w-4" />
          Customer email updates
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Send the tracking link after booking and an update when Fez reports a
          new delivery status.
        </p>
        {canEdit ? (
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              void onEmail(email);
            }}
          >
            <label className="min-w-0 flex-1">
              <span className="sr-only">
                Customer email for tracking updates
              </span>
              <input
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Customer email address"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                disabled={busy}
              />
            </label>
            <button
              className={adminButtons.outline}
              disabled={busy || !email.trim()}
            >
              Save &amp; email tracking
            </button>
          </form>
        ) : (
          <p className="mt-2 text-sm">
            {notificationEmail || "No customer email saved."}
          </p>
        )}
        <p
          role="status"
          className="mt-2 text-xs leading-5 text-muted-foreground"
        >
          {notification
            ? labels[notification.status] || "Tracking email update pending."
            : notificationEmail
              ? "Tracking email updates will appear here."
              : "Add a customer email to enable tracking updates."}
          {notification?.sentAt
            ? " · " +
              new Date(notification.sentAt).toLocaleString("en-GB", {
                timeZone: "Africa/Lagos",
              }) +
              " WAT"
            : ""}
        </p>
      </div>
    </div>
  );
}
