'use client';

import { useEffect, useState, useId, type FormEvent } from 'react';
import PasscodeInput from './PasscodeInput';
import { LockKeyhole } from 'lucide-react';

type Status = { configured: boolean; canManage: boolean; email: string | null };
type Props = { onSaved?: () => void; initiallyOpen?: boolean };

export default function PayoutPasscodeSettings({ onSaved, initiallyOpen = false }: Props) {
  const id = useId();
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(initiallyOpen);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [passcode, setPasscode] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/payout-requests/passcode', { cache: 'no-store', signal: controller.signal })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.message || 'Unable to load passcode settings.'); setStatus(data); })
      .catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Unable to load passcode settings.'); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!resendAt || now >= resendAt) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [resendAt, now]);

  function clearSecrets() { setCode(''); setPasscode(''); setConfirmation(''); }
  function close() { clearSecrets(); setOpen(false); setSent(false); setError(''); setMessage(''); }

  async function requestCode() {
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/payout-requests/passcode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'request-code' }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Unable to send verification code.');
      setSent(true); setCode(''); setNow(Date.now()); setResendAt(Date.now() + 60000);
      setMessage(`A verification code was sent to ${data.email}. It expires in 10 minutes.`);
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to send verification code.'); }
    finally { setBusy(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setMessage('');
    if (passcode !== confirmation) { setError('The new passcodes must match.'); return; }
    setBusy(true);
    try {
      const response = await fetch('/api/payout-requests/passcode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reset', code, newPasscode: passcode, confirmPasscode: confirmation }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Unable to save payout passcode.');
      clearSecrets(); setSent(false); setStatus(previous => previous ? { ...previous, configured: true } : previous);
      setMessage('Payout passcode saved. It is active immediately; the previous passcode no longer works.');
      onSaved?.();
    } catch (error) { setError(error instanceof Error ? error.message : 'Unable to save payout passcode.'); }
    finally { setBusy(false); }
  }

  if (!status) return error ? <p role="alert" data-si-notice="error">{error}</p> : <p className="text-sm text-muted-foreground">Checking passcode settings…</p>;
  if (!status.canManage) return <p className="text-sm text-muted-foreground">Ask a superadmin to set or reset the shared payout passcode.</p>;
  const cooldown = Math.max(0, Math.ceil((resendAt - now) / 1000));

  return (
    <section aria-label="Payout passcode settings" data-si-card className="overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border bg-muted/20 px-6 py-4">
        <LockKeyhole className="h-4 w-4 text-primary" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-foreground">Payout approval passcode</h3>
      </div>
      {!open ? (
        <div className="p-6">
          <button type="button" onClick={() => setOpen(true)} className="si-button si-button-default si-button-outline inline-flex items-center justify-center border px-4 py-2">{status.configured ? 'Set or reset payout passcode' : 'Set payout passcode'}</button>
        </div>
      ) : (
        <div className="space-y-4 p-6">
          <p className="text-sm font-semibold">{status.configured ? 'Reset payout passcode' : 'Set payout passcode'}</p>
          <p className="text-sm text-muted-foreground">This is the shared passcode for approving payouts. Verify your registered admin email ({status.email}) to change it. Your sign-in password stays the same.</p>
          <button type="button" onClick={requestCode} disabled={busy || cooldown > 0} className="si-button si-button-default si-button-outline inline-flex items-center justify-center border px-4 py-2 disabled:opacity-50">{busy ? 'Please wait…' : cooldown > 0 ? `Resend in ${cooldown}s` : sent ? 'Send another code' : 'Email verification code'}</button>
          {sent && (
            <form onSubmit={save} className="space-y-4">
              <div>
                <label htmlFor={`${id}-code`} className="mb-2 block text-xs font-semibold text-muted-foreground">Email verification code</label>
                <input id={`${id}-code`} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required disabled={busy} className="w-full rounded-md border border-input bg-background px-4 py-2.5" />
              </div>
              <PasscodeInput id={`${id}-new`} label="New payout passcode" value={passcode} onChange={event => setPasscode(event.target.value)} autoComplete="new-password" minLength={12} maxLength={72} required disabled={busy} />
              <PasscodeInput id={`${id}-confirm`} label="Confirm payout passcode" value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="new-password" minLength={12} maxLength={72} required disabled={busy} />
              <p className="text-xs text-muted-foreground">Use at least 12 characters. Changing this passcode affects all payout approvers.</p>
              <button type="submit" disabled={busy} className="si-button si-button-default si-button-primary inline-flex items-center justify-center px-4 py-2 disabled:opacity-50">{busy ? 'Saving…' : 'Save payout passcode'}</button>
            </form>
          )}
          <button type="button" onClick={close} disabled={busy} className="si-button si-button-default si-button-ghost inline-flex items-center justify-center px-4 py-2 text-muted-foreground">Close passcode settings</button>
        </div>
      )}
      {message && <div className="px-6 pb-6"><p role="status" data-si-notice="success">{message}</p></div>}
      {error && <div className="px-6 pb-6"><p role="alert" data-si-notice="error">{error}</p></div>}
    </section>
  );
}
