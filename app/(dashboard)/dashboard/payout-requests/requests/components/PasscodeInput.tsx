'use client';

import { useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string; id: string };

export default function PasscodeInput({ label, id, className = '', ...props }: Props) {
  const [revealed, setRevealed] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-xs font-semibold text-muted-foreground">{label}</label>
      <div className="relative">
        <input {...props} id={id} type={revealed ? 'text' : 'password'} className={`w-full rounded-md border border-input bg-background px-4 py-2.5 pr-14 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`} />
        <button type="button" onClick={() => setRevealed(value => !value)} aria-label={`${revealed ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={revealed} aria-controls={id} disabled={props.disabled} className="si-button si-button-icon si-button-ghost absolute right-0 top-1/2 inline-flex -translate-y-1/2 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
          {revealed ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
