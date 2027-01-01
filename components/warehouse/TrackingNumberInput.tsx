'use client';
import { useId, useState } from 'react';
import TrackingScanner from './TrackingScanner';
export default function TrackingNumberInput({
  defaultValue = '',
  className,
  required = true,
  disabled = false,
}: {
  defaultValue?: string;
  className: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState(defaultValue);
  return (
    <div className="space-y-3">
      <input
        id={id}
        aria-label="Supplier tracking number"
        name="tracking"
        className={className}
        value={value}
        required={required}
        disabled={disabled}
        maxLength={160}
        onChange={(e) => setValue(e.target.value)}
      />
      <TrackingScanner disabled={disabled} onConfirm={setValue} />
    </div>
  );
}
