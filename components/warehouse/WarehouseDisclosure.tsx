'use client';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export default function WarehouseDisclosure({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <summary
      className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-primary [&::-webkit-details-marker]:hidden [&::after]:!hidden ${className}`}
    >
      <span className="inline-flex min-w-0 items-center gap-2">{children}</span>
      <ChevronDown
        aria-hidden="true"
        size={18}
        className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
      />
    </summary>
  );
}
