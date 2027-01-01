'use client';
import { useState } from 'react';
import { Check, Copy, MapPin, Package, Truck } from 'lucide-react';
import { chinaReceivingAddress as address } from '@/lib/shipping/warehouse-address';
import WarehouseDisclosure from './WarehouseDisclosure';

export default function WarehouseDeliveryAddress({
  reference,
  expanded = true,
}: {
  reference?: string;
  expanded?: boolean;
}) {
  const [copied, setCopied] = useState(''),
    [error, setError] = useState('');
  const supplierDetails = [
    `收件人 / Contact: ${address.contact}`,
    `电话 / Phone: ${address.phone}`,
    `地址 / Address: ${address.chinese}`,
    `邮编 / Postal code: ${address.postalCode}`,
    reference ? `Sure Imports shipment reference: ${reference}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setError('');
    } catch {
      setError(
        'Copy is unavailable in this browser. Select and copy the details below.',
      );
    }
  }
  return (
    <details
      className="group rounded-2xl border border-border bg-card p-5 sm:p-6"
      open={expanded}
    >
      <WarehouseDisclosure>
        <MapPin size={19} className="shrink-0" />
        Send your goods here
      </WarehouseDisclosure>
      <div className="mt-4 space-y-5">
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          Give your supplier these receiving details so they can send your goods
          to our China warehouse. This is the address for delivery within China.
        </p>
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl bg-muted/40 p-4 sm:p-5">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Chinese address · share with your supplier
              </p>
              <p
                lang="zh-CN"
                className="mt-2 break-words text-base font-semibold leading-7"
              >
                {address.chinese}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                English address
              </p>
              <p className="mt-1 text-sm leading-6">{address.english}</p>
            </div>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">
                  Receiving contact
                </dt>
                <dd className="mt-1 font-medium">{address.contact}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Postal code</dt>
                <dd className="mt-1 font-medium">{address.postalCode}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-muted-foreground">
                  China phone number
                </dt>
                <dd className="mt-1 font-medium">{address.phone}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="si-button si-button-default si-button-primary inline-flex items-center justify-center gap-2 px-4 py-2.5"
                onClick={() => void copy(supplierDetails, 'warehouse details')}
              >
                {copied === 'warehouse details' ? (
                  <Check size={16} />
                ) : (
                  <Copy size={16} />
                )}
                Copy warehouse details
              </button>
              <button
                type="button"
                className="si-button si-button-default si-button-outline inline-flex items-center justify-center gap-2 px-4 py-2.5"
                onClick={() => void copy(address.chinese, 'Chinese address')}
              >
                Copy Chinese address
              </button>
            </div>
            {copied && (
              <p role="status" className="text-xs font-medium text-primary">
                {copied === 'warehouse details'
                  ? 'Warehouse details'
                  : 'Chinese address'}{' '}
                copied.
              </p>
            )}
            {error && (
              <p
                role="alert"
                className="text-xs text-red-700 dark:text-red-300"
              >
                {error}
              </p>
            )}
          </div>
          <div className="space-y-4">
            <h3 className="text-sm font-semibold">What to do next</h3>
            <div className="flex items-start gap-3">
              <Package size={19} className="mt-1 shrink-0 text-primary" />
              <p className="text-sm leading-6">
                Ask your supplier to include your Sure Imports shipment
                reference with the parcel
                {reference && (
                  <>
                    :{' '}
                    <strong className="break-all font-mono">{reference}</strong>
                  </>
                )}
                .
              </p>
            </div>
            <div className="flex items-start gap-3">
              <Truck size={19} className="mt-1 shrink-0 text-primary" />
              <p className="text-sm leading-6">
                Once the supplier ships, add the parcel’s tracking number and
                select the products inside under{' '}
                <strong>Supplier parcels</strong>. Record each tracking number
                separately.
              </p>
            </div>
            <p className="text-sm leading-6 text-muted-foreground">
              We will record arrivals and share inspection photos in this
              dashboard. Sending a parcel to the warehouse does not
              automatically record its supplier tracking number here.
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              Unused requests are removed from active requests after 14 days if
              no supplier dispatch or warehouse arrival has been recorded. You
              can create a new request when you are ready.
            </p>
          </div>
        </div>
      </div>
    </details>
  );
}
