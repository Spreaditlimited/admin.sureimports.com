'use client';
import { useState } from 'react';
import { ScanLine, X } from 'lucide-react';
import WarehouseCamera from './WarehouseCamera';
import { scanTrackingImage } from '@/lib/warehouse/scan';
export default function TrackingScanner({
  onConfirm,
  expected = [],
  disabled = false,
}: {
  onConfirm: (tracking: string) => void;
  expected?: string[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [candidates, setCandidates] = useState<string[]>([]),
    [number, setNumber] = useState(''),
    [error, setError] = useState('');
  async function read(file: File) {
    setBusy(true);
    setError('');
    setCandidates([]);
    setNumber('');
    try {
      const result = await scanTrackingImage(file, expected);
      setCandidates(result);
      setNumber(result[0] || '');
      if (!result.length)
        setError(
          'No clear tracking number found. Retake a close, well-lit photo or enter the number manually.',
        );
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <button
        aria-label="Scan parcel label"
        type="button"
        className="si-button si-button-outline inline-flex items-center gap-2 px-4 py-2.5 text-sm"
        disabled={disabled || busy}
        onClick={() => setOpen(!open)}
      >
        <ScanLine size={17} />
        Scan parcel label
      </button>
      {open && (
        <section
          className="space-y-4 rounded-xl border border-border bg-muted/30 p-4"
          aria-label="Scan supplier tracking"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="font-semibold">Read a tracking number</h4>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Photograph the barcode and printed number. The photo is
                processed on this device and is not saved as an inspection
                photo. Check the result before using it.
              </p>
            </div>
            <button
              type="button"
              className="si-button si-button-icon si-button-ghost p-2"
              disabled={busy}
              onClick={() => setOpen(false)}
              aria-label="Close tracking scanner"
            >
              <X size={17} />
            </button>
          </div>
          <div className="flex flex-wrap gap-3">
            <WarehouseCamera
              disabled={disabled || busy}
              deferUpload
              onCapture={read}
            />
            <label className="si-button si-button-outline cursor-pointer px-4 py-2.5 text-sm">
              Choose label photo
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={busy || disabled}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void read(file);
                }}
              />
            </label>
          </div>
          {busy && (
            <p role="status" className="text-sm">
              Reading label… First-time text recognition may take a moment.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {!!candidates.length && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Check against the parcel label. Scanning can misread letters and
                digits.
              </p>
              {candidates.length > 1 && (
                <select
                  aria-label="Detected tracking numbers"
                  className="w-full rounded-xl border border-input bg-background px-3.5 py-3 text-base"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                >
                  {candidates.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
              <label className="grid gap-2 text-sm">
                Tracking number to use
                <input
                  className="w-full rounded-xl border border-input bg-background px-3.5 py-3 font-mono text-base"
                  value={number}
                  maxLength={160}
                  onChange={(e) => setNumber(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="si-button si-button-primary px-4 py-2.5"
                disabled={disabled || busy || !number.trim()}
                onClick={() => {
                  onConfirm(number.trim());
                  setOpen(false);
                  setCandidates([]);
                }}
              >
                Use this tracking number
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
