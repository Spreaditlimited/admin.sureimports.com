'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Upload, X } from 'lucide-react';

const secondary =
  'si-button si-button-default si-button-outline inline-flex items-center justify-center gap-2 px-4 py-2.5';
const primary =
  'si-button si-button-default si-button-primary inline-flex items-center justify-center gap-2 px-4 py-2.5';

export default function WarehouseCamera({
  disabled,
  onCapture,
  deferUpload = false,
}: {
  disabled: boolean;
  onCapture: (file: File) => Promise<boolean>;
  deferUpload?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    video = useRef<HTMLVideoElement>(null),
    stream = useRef<MediaStream | null>(null),
    request = useRef(0);
  const [ready, setReady] = useState(false),
    [error, setError] = useState(''),
    [captured, setCaptured] = useState<File | null>(null),
    [preview, setPreview] = useState(''),
    [saving, setSaving] = useState(false);
  function stop() {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setReady(false);
  }
  function close() {
    request.current++;
    stop();
    setCaptured(null);
    setError('');
  }
  useEffect(
    () => () => {
      request.current++;
      stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  useEffect(() => {
    if (!captured) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(captured);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [captured]);
  async function start() {
    const current = ++request.current;
    stop();
    setError('');
    setCaptured(null);
    if (!dialog.current?.open) dialog.current?.showModal();
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        'Camera access is unavailable here. Use a supported browser over HTTPS, or choose Upload photos to select an existing image.',
      );
      return;
    }
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      if (current !== request.current || !dialog.current?.open) {
        next.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = next;
      if (!video.current) throw Error('Camera preview unavailable.');
      video.current.srcObject = next;
      await video.current.play();
    } catch (e) {
      if (current !== request.current) return;
      stop();
      const name = (e as Error).name;
      setError(
        name === 'NotAllowedError'
          ? 'Camera permission was not granted. Allow camera access in your browser, then retry, or use Upload photos.'
          : name === 'NotFoundError'
            ? 'No camera was found on this device. Connect a camera or use Upload photos.'
            : name === 'NotReadableError'
              ? 'The camera is busy or unavailable. Close other apps using it, then retry.'
              : 'Unable to start the camera. Please retry, or use Upload photos.',
      );
    }
  }
  async function capture() {
    const source = video.current;
    if (!ready || !source?.videoWidth) return;
    const current = request.current,
      canvas = document.createElement('canvas'),
      ratio = Math.min(
        1,
        1600 / Math.max(source.videoWidth, source.videoHeight),
      );
    canvas.width = Math.round(source.videoWidth * ratio);
    canvas.height = Math.round(source.videoHeight * ratio);
    const context = canvas.getContext('2d');
    if (!context) {
      setError('Unable to capture this photo. Please retry.');
      return;
    }
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.88),
    );
    if (current !== request.current || !dialog.current?.open) return;
    if (!blob) {
      setError('Unable to capture this photo. Please retry.');
      return;
    }
    stop();
    setCaptured(
      new File([blob], 'inspection-photo.jpg', { type: 'image/jpeg' }),
    );
  }
  async function save() {
    if (!captured || saving) return;
    setSaving(true);
    setError('');
    try {
      if (await onCapture(captured)) {
        dialog.current?.close();
        close();
      } else
        setError(
          deferUpload
            ? 'The photo could not be added. Close this preview to check the arrival form, then try again.'
            : 'The photo was not uploaded. Please retry, or close this preview to check the shipment message.',
        );
    } catch {
      setError('The photo was not uploaded. Please retry.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={secondary}
        disabled={disabled}
        onClick={() => void start()}
      >
        <Camera size={17} />
        Take a photo
      </button>
      <dialog
        ref={dialog}
        aria-label="Take an inspection photo"
        onClose={close}
        onCancel={(e) => {
          if (saving) e.preventDefault();
        }}
        className="max-h-[92dvh] w-[min(94vw,720px)] overflow-y-auto rounded-2xl bg-background p-5 text-foreground backdrop:bg-black/70 sm:p-6"
      >
        <header className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">
              {captured ? 'Review your photo' : 'Take an inspection photo'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {captured
                ? deferUpload
                  ? 'Check the goods are clear. This photo uploads when you save the arrival.'
                  : 'Check the goods are clear before uploading.'
                : 'Show the received goods clearly. Only a still photo will be saved.'}
            </p>
          </div>
          <button
            type="button"
            className={`${secondary} !px-3`}
            aria-label="Close camera"
            disabled={saving}
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        {error && (
          <p
            role="alert"
            className="mb-4 rounded-xl bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200"
          >
            {error}
          </p>
        )}
        {captured ? (
          <img
            src={preview}
            alt="Captured inspection photo ready for review"
            className="max-h-[52dvh] w-full rounded-xl bg-muted object-contain"
          />
        ) : (
          <div className="relative overflow-hidden rounded-xl bg-muted">
            <video
              ref={video}
              autoPlay
              playsInline
              muted
              onLoadedData={() => setReady(true)}
              className="max-h-[52dvh] w-full object-contain"
            />
            {!ready && !error && (
              <p
                role="status"
                className="p-6 text-center text-sm text-muted-foreground"
              >
                Opening camera… Allow access if your browser asks.
              </p>
            )}
          </div>
        )}
        <footer className="mt-5 flex flex-wrap justify-end gap-3">
          {captured ? (
            <>
              <button
                type="button"
                className={secondary}
                disabled={saving}
                onClick={() => void start()}
              >
                <RefreshCw size={16} />
                Retake
              </button>
              <button
                type="button"
                className={primary}
                disabled={saving || disabled}
                onClick={() => void save()}
              >
                <Upload size={16} />
                {saving
                  ? deferUpload
                    ? 'Adding…'
                    : 'Uploading…'
                  : deferUpload
                    ? 'Use this photo'
                    : 'Upload this photo'}
              </button>
            </>
          ) : error ? (
            <button
              type="button"
              className={secondary}
              onClick={() => void start()}
            >
              <RefreshCw size={16} />
              Retry camera
            </button>
          ) : (
            <button
              type="button"
              className={primary}
              disabled={!ready}
              onClick={() => void capture()}
            >
              <Camera size={17} />
              Capture photo
            </button>
          )}
        </footer>
      </dialog>
    </>
  );
}
