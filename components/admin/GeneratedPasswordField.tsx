"use client";
import { useId, useState } from "react";
import { Eye, EyeOff, Copy, RefreshCw } from "lucide-react";
import { adminButtons as buttons } from "@/lib/ui/admin-buttons";
import { toast } from "sonner";
export default function GeneratedPasswordField({
  value,
  onChange,
  canGenerate = true,
  disabled = false,
  readOnly = false,
  label = "Password",
}: {
  value: string;
  onChange: (value: string) => void;
  canGenerate?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  label?: string;
}) {
  const id = useId(),
    [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false);
  async function generate() {
    setBusy(true);
    onChange("");
    try {
      const r = await fetch("/api/crud/admin/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "generate" }),
        cache: "no-store",
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.message || "Unable to generate a password.");
      onChange(d.password);
      setVisible(true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={72}
          readOnly={readOnly}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled || busy}
          className="min-w-0 flex-1 px-4 py-3 font-mono"
        />
        <button
          type="button"
          className={buttons.icon}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canGenerate && (
          <button
            type="button"
            className={buttons.outline}
            disabled={disabled || busy}
            onClick={generate}
          >
            <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
            <span className="ml-2">
              {busy ? "Generating…" : "Generate password"}
            </span>
          </button>
        )}
        <button
          type="button"
          className={buttons.ghost}
          disabled={!value || disabled || busy}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              toast.success("Password copied.");
            } catch {
              toast.error("Select and copy the password manually.");
            }
          }}
        >
          <Copy size={15} />
          <span className="ml-2">Copy</span>
        </button>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        12–72 characters. Share it privately with the admin; passwords are not
        emailed automatically.
      </p>
    </div>
  );
}
