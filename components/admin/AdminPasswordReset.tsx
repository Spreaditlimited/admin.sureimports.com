"use client";
import { useState } from "react";
import * as Dialog from "@radix-ui/react-alert-dialog";
import { KeyRound, X, CheckCircle2 } from "lucide-react";
import { adminButtons as buttons } from "@/lib/ui/admin-buttons";
import GeneratedPasswordField from "./GeneratedPasswordField";
export default function AdminPasswordReset({
  admin,
}: {
  admin: {
    pidUser: string;
    userFirstname: string;
    userLastname: string;
    userEmail: string;
  };
}) {
  const [open, setOpen] = useState(false),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [error, setError] = useState("");
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (busy) return;
        setOpen(v);
        if (!v) {
          setPassword("");
          setSaved(false);
          setError("");
        }
      }}
    >
      <Dialog.Trigger asChild>
        <button
          type="button"
          className={buttons.outline}
          aria-label={
            "Reset password for " +
            admin.userFirstname +
            " " +
            admin.userLastname
          }
        >
          <KeyRound size={15} />
          <span className="ml-2">Reset password</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="admin-theme-surface fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-32px)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-card p-6 text-foreground shadow-xl">
          <Dialog.Title className="pr-8 text-xl font-semibold tracking-tight">
            {saved ? "Password updated" : "Reset admin password"}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm leading-6 text-muted-foreground">
            {admin.userFirstname} {admin.userLastname} · {admin.userEmail}
          </Dialog.Description>
          <Dialog.Cancel
            className={"absolute right-3 top-3 " + buttons.icon}
            disabled={busy}
            aria-label="Close password reset"
          >
            <X size={18} />
          </Dialog.Cancel>
          {saved ? (
            <div className="mt-6 space-y-4">
              <div className="flex items-start gap-3 rounded-xl bg-muted p-4">
                <CheckCircle2
                  size={20}
                  className="mt-0.5 shrink-0 text-primary"
                />
                <p className="text-sm leading-6">
                  The old password no longer works and previous sessions have
                  ended. Share the new password privately. It cannot be
                  retrieved after closing this window.
                </p>
              </div>
              <GeneratedPasswordField
                value={password}
                onChange={() => {}}
                readOnly
                canGenerate={false}
                label="New password"
              />
              <Dialog.Cancel className={buttons.primary}>Done</Dialog.Cancel>
            </div>
          ) : (
            <form
              className="mt-6 space-y-5"
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                setBusy(true);
                setError("");
                try {
                  const r = await fetch("/api/crud/admin/password", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      action: "reset",
                      pidUser: admin.pidUser,
                      password,
                    }),
                    cache: "no-store",
                  });
                  const d = await r.json();
                  if (!r.ok) throw Error(d.message || "Password reset failed.");
                  setSaved(true);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <GeneratedPasswordField
                value={password}
                onChange={setPassword}
                disabled={busy}
                label="New password"
              />
              <p className="text-sm leading-6 text-muted-foreground">
                Resetting replaces the current password and signs this admin out
                on every device. Their role and assigned services stay the same.
              </p>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-3 border-t border-border pt-4">
                <Dialog.Cancel
                  type="button"
                  className={buttons.outline}
                  disabled={busy}
                >
                  Cancel
                </Dialog.Cancel>
                <button
                  type="submit"
                  className={buttons.primary}
                  disabled={busy || password.length < 12}
                >
                  {busy ? "Resetting…" : "Reset password"}
                </button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
