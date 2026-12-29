"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { trainingAction } from "./actions";
export default function TrainingForm({
  children,
  className,
  confirmMessage,
}: {
  children: ReactNode;
  className?: string;
  confirmMessage?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (confirmMessage && !window.confirm(confirmMessage))) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setSuccess(false);
    try {
      await trainingAction(data);
      setSuccess(true);
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "The change could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={className} onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={busy} className="contents">
        {children}
      </fieldset>
      {busy && (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          Saving…
        </p>
      )}
      {error && (
        <p className="mt-2 max-w-lg text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          Saved.
        </p>
      )}
    </form>
  );
}
