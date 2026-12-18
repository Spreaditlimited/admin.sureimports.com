'use client';
import { useRef, useState } from 'react';
import Image from 'next/image';
import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Images,
  Loader2,
  Replace,
  Star,
  Trash2,
} from 'lucide-react';
import {
  appendVehicleImages,
  moveVehicleImage,
  removeVehicleImage,
  replaceVehicleImage,
  VEHICLE_IMAGE_LIMIT,
} from '@/lib/vehicles/gallery';
const button =
  'si-button si-button-default si-button-outline inline-flex items-center justify-center border px-3 py-2';
export function VehiclePhoto({
  src,
  name,
  className = '',
}: {
  src?: string;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={'relative overflow-hidden bg-muted ' + className}>
      {src && !failed ? (
        <Image
          src={src}
          alt={name}
          fill
          sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw"
          className="object-contain"
          unoptimized
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
          <Images size={30} />
          <span className="text-sm">
            {src ? 'Preview unavailable' : 'No photos yet'}
          </span>
        </div>
      )}
    </div>
  );
}
export default function VehicleGalleryEditor({
  images,
  name,
  disabled,
  onChange,
  onUploadingChange,
}: {
  images: string[];
  name: string;
  disabled: boolean;
  onChange: (images: string[]) => void;
  onUploadingChange: (busy: boolean) => void;
}) {
  const [uploading, setUploading] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const addInput = useRef<HTMLInputElement>(null);
  const replacements = useRef<Record<number, HTMLInputElement | null>>({});
  const locked = disabled || uploading;
  async function upload(files: FileList | null, replaceIndex?: number) {
    if (!files?.length) return;
    setError('');
    setNotice('');
    const selected = Array.from(files);
    if (
      replaceIndex === undefined &&
      images.length + selected.length > VEHICLE_IMAGE_LIMIT
    ) {
      setError('Choose fewer photos. Each vehicle can have up to 30.');
      return;
    }
    if (
      selected.some(
        (file) =>
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
          file.size > 3 * 1024 * 1024,
      )
    ) {
      setError('Choose JPG, PNG or WebP photos up to 3 MB each.');
      return;
    }
    setUploading(true);
    onUploadingChange(true);
    const urls: string[] = [];
    try {
      for (const file of selected) {
        const body = new FormData();
        body.set('image', file);
        const response = await fetch('/api/vehicles/media', {
          method: 'POST',
          body,
        });
        const data = await response.json();
        if (!response.ok) throw Error(data.message || 'Photo upload failed.');
        urls.push(data.url);
      }
      onChange(
        replaceIndex === undefined
          ? appendVehicleImages(images, urls)
          : replaceVehicleImage(images, replaceIndex, urls[0]),
      );
      setNotice(
        'Photos ready. Save this vehicle to apply the gallery changes.',
      );
    } catch (e) {
      if (urls.length && replaceIndex === undefined) {
        onChange(appendVehicleImages(images, urls));
        setNotice(
          `${urls.length} photo(s) uploaded successfully. Save the vehicle to keep them.`,
        );
      }
      setError((e as Error).message);
    } finally {
      setUploading(false);
      onUploadingChange(false);
    }
  }
  return (
    <section
      data-si-card=""
      id="vehicle-photos"
      data-vehicle-gallery=""
      className="space-y-5 p-5 sm:p-6"
      aria-labelledby="vehicle-gallery-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 id="vehicle-gallery-title" className="text-lg font-semibold">
            Photos{' '}
            <span className="text-sm font-normal text-muted-foreground">
              {images.length} / {VEHICLE_IMAGE_LIMIT}
            </span>
          </h3>
          <p className="mt-2 text-sm text-muted-foreground">
            The first photo is the cover shown in the shop. Gallery changes
            apply when you save this vehicle.
          </p>
        </div>
        <div>
          <button
            type="button"
            className={button}
            disabled={locked || images.length >= VEHICLE_IMAGE_LIMIT}
            onClick={() => addInput.current?.click()}
          >
            <ImagePlus size={18} />
            {uploading ? 'Uploading…' : 'Add photos'}
          </button>
          <input
            ref={addInput}
            aria-label="Add vehicle photos"
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            disabled={locked || images.length >= VEHICLE_IMAGE_LIMIT}
            onChange={(e) => {
              void upload(e.target.files);
              e.currentTarget.value = '';
            }}
          />
        </div>
      </div>
      {error && (
        <div data-si-notice="error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div data-si-notice="success" role="status">
          {notice}
        </div>
      )}
      {uploading && (
        <p
          className="flex items-center gap-2 text-sm text-muted-foreground"
          role="status"
        >
          <Loader2 size={16} className="animate-spin" />
          Uploading photos…
        </p>
      )}
      {!images.length ? (
        <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border p-6 text-center text-muted-foreground">
          <ImagePlus size={32} />
          <p>
            Add exterior, interior and detail photos for{' '}
            {name || 'this vehicle'}.
          </p>
        </div>
      ) : (
        <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {images.map((src, index) => (
            <article
              key={src + index}
              className="min-w-0 overflow-hidden rounded-lg border border-border"
            >
              <a
                href={src}
                target="_blank"
                rel="noreferrer"
                aria-label={`View ${name} photo ${index + 1} full size`}
              >
                <VehiclePhoto
                  key={src}
                  src={src}
                  name={`${name} photo ${index + 1}`}
                  className="aspect-[4/3]"
                />
              </a>
              <div className="space-y-3 p-3">
                <p className="text-sm font-semibold">
                  {index === 0 ? 'Cover photo' : `Photo ${index + 1}`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={button}
                    disabled={locked}
                    aria-label={`Replace photo ${index + 1}`}
                    onClick={() => replacements.current[index]?.click()}
                  >
                    <Replace size={15} />
                    Replace
                  </button>
                  <input
                    ref={(node) => {
                      replacements.current[index] = node;
                    }}
                    aria-label={`Replacement file for photo ${index + 1}`}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    tabIndex={-1}
                    disabled={locked}
                    onChange={(e) => {
                      void upload(e.target.files, index);
                      e.currentTarget.value = '';
                    }}
                  />
                  <button
                    type="button"
                    className={button}
                    disabled={locked}
                    onClick={() => {
                      onChange(removeVehicleImage(images, index));
                      setNotice(
                        'Photo removed from this gallery. Save the vehicle to apply.',
                      );
                    }}
                    aria-label={`Remove photo ${index + 1}`}
                  >
                    <Trash2 size={15} />
                    Remove
                  </button>
                  {index > 0 && (
                    <button
                      type="button"
                      className={button}
                      disabled={locked}
                      onClick={() =>
                        onChange(moveVehicleImage(images, index, 0))
                      }
                    >
                      <Star size={15} />
                      Use as cover
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="si-button si-button-icon si-button-ghost inline-flex items-center justify-center"
                    disabled={locked || index === 0}
                    aria-label={`Move photo ${index + 1} earlier`}
                    onClick={() =>
                      onChange(moveVehicleImage(images, index, index - 1))
                    }
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="si-button si-button-icon si-button-ghost inline-flex items-center justify-center"
                    disabled={locked || index === images.length - 1}
                    aria-label={`Move photo ${index + 1} later`}
                    onClick={() =>
                      onChange(moveVehicleImage(images, index, index + 1))
                    }
                  >
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        JPG, PNG or WebP · up to 3 MB each. Removing a photo here removes it
        from this listing; it does not delete the original media file.
      </p>
    </section>
  );
}
