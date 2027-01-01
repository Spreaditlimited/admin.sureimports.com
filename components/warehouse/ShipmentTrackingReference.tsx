'use client';
import { useState } from 'react';
import { Copy, Check, ArrowUpRight, Truck } from 'lucide-react';
export default function ShipmentTrackingReference({
  reference,
  publicTracking = false,
}: {
  reference: string;
  publicTracking?: boolean;
}) {
  const [copied, setCopied] = useState(false),
    [error, setError] = useState('');
  return (
    <section
      className="rounded-2xl bg-primary/5 p-4 sm:p-5"
      aria-label="Sure Imports shipment tracking"
    >
      <div className="flex flex-col items-start gap-4 lg:flex-row lg:justify-between">
        <div className="w-full min-w-0 lg:flex-1">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
            <Truck size={16} />
            Sure Imports tracking number
          </p>
          <p className="mt-2 break-all font-mono text-sm font-semibold sm:text-base">
            {reference}
          </p>
          <p className="mt-2 max-w-2xl text-xs leading-5 text-muted-foreground">
            {publicTracking
              ? 'Use this number at sureimports.com/track under International, or select Track shipment. It stays the same across all your supplier parcels.'
              : 'Use this reference for your Sure Imports shipment. Follow its warehouse and shipping updates in your dashboard.'}
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-2 lg:w-auto lg:shrink-0">
          <button
            type="button"
            className="si-button si-button-outline inline-flex items-center gap-2 px-3 py-2 text-sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(reference);
                setCopied(true);
                setError('');
              } catch {
                setError('Select and copy the tracking number above.');
              }
            }}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}{' '}
            {copied ? 'Copied' : 'Copy number'}
          </button>
          {publicTracking && (
            <a
              className="si-button si-button-primary inline-flex items-center gap-2 px-3 py-2 text-sm"
              href={'/track/' + encodeURIComponent(reference)}
              target="_blank"
              rel="noopener noreferrer"
            >
              Track shipment
              <ArrowUpRight size={15} />
            </a>
          )}
        </div>
      </div>
      {copied && (
        <span className="sr-only" role="status">
          Tracking number copied.
        </span>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-muted-foreground">
          {error}
        </p>
      )}
    </section>
  );
}
