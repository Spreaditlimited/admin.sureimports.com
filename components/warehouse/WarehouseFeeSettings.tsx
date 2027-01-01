'use client';
import { useEffect, useState } from 'react';
import type { FeeSettings } from '@/lib/warehouse/policy';
export default function WarehouseFeeSettings() {
  const [settings, setSettings] = useState<FeeSettings | null>(null),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch('/api/warehouse/fees', { cache: 'no-store' })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.message);
        setSettings(d);
      })
      .catch((e) => setMessage(e.message));
  }, []);
  if (!settings)
    return <p role="status">{message || 'Loading warehouse fees…'}</p>;
  return (
    <section
      id="outside-shipper-fees"
      aria-labelledby="outside-shipper-fees-heading"
      className="scroll-mt-24 rounded-2xl border border-border bg-card p-5 sm:p-6"
    >
      <h2 id="outside-shipper-fees-heading" className="text-lg font-semibold">
        Outside-shipper fees
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        These fees apply only when goods are handed to another agent in China.
        Standard consolidation and checking are free for Buy from Chinese
        Websites and Ship With Us orders shipped by Sure Imports. Set the
        outside-agent fees in RMB; naira and USD quotes use the system exchange
        rates. The warehouse manager records forwarding against each order.
        Leave a fee blank until agreed.
      </p>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMessage('');
          try {
            const r = await fetch('/api/warehouse/fees', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(settings),
            });
            const d = await r.json();
            if (!r.ok) throw Error(d.message);
            setSettings((s) => (s ? { ...s, revision: d.revision } : s));
            setMessage(
              'RMB fees saved. Existing quotes keep their issued values.',
            );
          } catch (e) {
            setMessage((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {(['consolidationRmb', 'checkingRmb'] as const).map((key) => (
          <label key={key} className="grid gap-2 text-sm font-medium">
            {
              {
                consolidationRmb: 'Consolidation (RMB)',
                checkingRmb: 'Checks (RMB)',
              }[key]
            }
            <input
              className="w-full rounded-xl border border-input bg-background px-3.5 py-3"
              inputMode="decimal"
              placeholder="Not set"
              value={settings[key] ?? ''}
              onChange={(e) =>
                setSettings((s) =>
                  s ? { ...s, [key]: e.target.value.trim() || null } : s,
                )
              }
            />
          </label>
        ))}
        <button
          disabled={busy}
          className="si-button si-button-default si-button-primary px-4 py-3 sm:col-span-2 sm:justify-self-start"
        >
          Save RMB fees
        </button>
      </form>
      {message && (
        <p role="status" className="mt-4 text-sm">
          {message}
        </p>
      )}
    </section>
  );
}
