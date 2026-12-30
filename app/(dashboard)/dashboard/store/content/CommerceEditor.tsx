'use client';

import { DisclosureSummary } from '@/components/ui/disclosure';
import './commerce-editor.css';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from 'lucide-react';
import type {
  ContentDocument,
  ContentValue,
} from '@/lib/commerce-content/policy';
type Document = ContentDocument & {
  draft: ContentValue;
  published: ContentValue | null;
  revision: number;
  publishedRevision: number | null;
  publishedAt: string | null;
};
const field = 'mt-2 w-full px-3 py-2.5';
const btn = 'si-button si-button-default si-button-outline';
const names: Record<string, string> = {
  intro: 'Introduction', why: 'Reasons to buy', whyHeading: 'Reasons to buy · heading',
  everyday: 'Everyday use', everydayHeading: 'Everyday use · heading',
  variants: 'Storage options', comparison: 'Model comparison', comparisonHeading: 'Comparison · heading',
  faqs: 'Frequently asked questions', source: 'Specification source', otherPath: 'Comparison page link',
  otherModel: 'Comparison model', variantsAnchor: 'Storage section identifier',
  body: 'Main content', href: 'Destination link', image: 'Image', id: 'Identifier',
};
const label = (key: string) => names[key] || (/^\d+$/.test(key) ? `Item ${Number(key) + 1}` :
  key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^./, c => c.toUpperCase()));
const order = ['model', 'title', 'heading', 'intro', 'question', 'answer', 'whyHeading', 'why', 'everydayHeading', 'everyday', 'variants', 'comparisonHeading', 'comparison', 'faqs'];
function category(key: string) {
  if (key.startsWith('seo.')) return 'Search & social';
  if (key.startsWith('guide.')) return 'Model buying guides';
  if (key.startsWith('specs.')) return 'Specification references';
  if (key.startsWith('wholesale.model.')) return 'Wholesale models';
  if (key.startsWith('wholesale.offer.')) return 'Wholesale offers';
  if (key.startsWith('guidance.')) return 'Buying & delivery';
  return 'Storefront sections';
}
const protectedKeys = new Set([
  'slug',
  'modelSlug',
  'offerId',
  'variantsAnchor',
  'use',
  'model',
]);
function Fields({
  value,
  original,
  onChange,
  disabled,
  path = '',
  allowUploads = true,
  depth = 0,
}: {
  value: ContentValue;
  original: ContentValue;
  onChange: (value: ContentValue) => void;
  disabled: boolean;
  path?: string;
  allowUploads?: boolean;
  depth?: number;
}) {
  if (typeof value === 'string') {
    const key = path.split('.').pop() || '',
      locked = protectedKeys.has(key);
    const multiline = value.length > 100 || value.includes('\n');
    return (
      <div className="space-y-2">
        {multiline ? (
          <textarea
            aria-label={label(key)}
            className={field}
            rows={Math.min(12, Math.max(3, value.split('\n').length))}
            disabled={disabled || locked}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <input
            aria-label={label(key)}
            className={field}
            value={value}
            disabled={disabled || locked}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
        {/\{s\d+\}/.test(value) && (
          <p className="text-xs text-muted-foreground">
            Keep the dynamic fields (
            {[...new Set(value.match(/\{s\d+\}/g) || [])].join(', ')}). They
            insert live products, prices or links.
          </p>
        )}
        {locked && (
          <p className="text-xs text-muted-foreground">
            This identifies the existing URL or configuration.
          </p>
        )}
        {(key === 'image' ||
          /\.(?:png|jpe?g|webp)(?:\?|$)|\/image\/upload\//i.test(value)) && (
          <div className="space-y-3">
            {/^https:\/\//.test(value) && <a href={value} target="_blank" rel="noreferrer" className="relative block aspect-[4/3] w-full max-w-xs overflow-hidden rounded-lg border border-border bg-muted" aria-label="View current image full size"><Image src={value} alt="Current content image" fill sizes="320px" unoptimized className="object-contain" /></a>}
          <label className="block text-sm font-medium">
            Upload replacement image
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={disabled || !allowUploads}
              className="mt-2 block w-full"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (!['image/png','image/jpeg','image/webp'].includes(f.type) || f.size > 3 * 1024 * 1024) {
                  window.alert('Choose a JPG, PNG or WebP image up to 3 MB.');
                  e.currentTarget.value = '';
                  return;
                }
                const body = new FormData();
                body.set('file', f);
                const r = await fetch('/api/commerce-content/media', {
                  method: 'POST',
                  body,
                });
                const d = await r.json();
                if (r.ok) onChange(d.url);
                else window.alert(d.message || 'Upload failed');
              }}
            />
          </label>
          </div>
        )}
      </div>
    );
  }
  if (Array.isArray(value))
    return (
      <div className="space-y-4">
        {value.map((item, index) => (
          <div key={index} className="rounded-lg border border-border p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-muted-foreground">
                {path.includes('faqs') ? 'Question' : 'Item'} {index + 1}
              </p>
              <div className="flex gap-1">
                {[-1, 1].map((direction) => (
                  <button
                    key={direction}
                    type="button"
                    className="si-button si-button-icon si-button-ghost"
                    disabled={
                      disabled ||
                      index + direction < 0 ||
                      index + direction >= value.length
                    }
                    aria-label={direction < 0 ? 'Move up' : 'Move down'}
                    onClick={() => {
                      const next = [...value];
                      [next[index], next[index + direction]] = [
                        next[index + direction],
                        next[index],
                      ];
                      onChange(next);
                    }}
                  >
                    {direction < 0 ? (
                      <ArrowUp size={16} />
                    ) : (
                      <ArrowDown size={16} />
                    )}
                  </button>
                ))}
                <button
                  type="button"
                  className="si-button si-button-icon si-button-ghost"
                  disabled={disabled}
                  aria-label="Remove item"
                  onClick={() => onChange(value.filter((_, i) => i !== index))}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
            <Fields
              value={item}
              original={
                Array.isArray(original)
                  ? (original[index] ?? original[0] ?? '')
                  : ''
              }
              path={path + '.' + index}
              onChange={(next) =>
                onChange(value.map((x, i) => (i === index ? next : x)))
              }
              disabled={disabled}
              allowUploads={allowUploads}
              depth={depth + 1}
            />
          </div>
        ))}
        <button
          type="button"
          className={btn}
          disabled={
            disabled ||
            value.length >= 100 ||
            value.some(
              (item) =>
                item &&
                typeof item === 'object' &&
                !Array.isArray(item) &&
                Object.keys(item).some((key) => protectedKeys.has(key)),
            )
          }
          onClick={() => {
            const sample = Array.isArray(original) ? (original[0] ?? '') : '';
            const next = structuredClone(sample);
            if (
              next &&
              typeof next === 'object' &&
              !Array.isArray(next) &&
              typeof next.id === 'string'
            )
              next.id =
                path === 'retail.videos' ? '' : `question-${Date.now()}`;
            onChange([...value, next]);
          }}
        >
          <Plus size={16} /> Add item
        </button>
      </div>
    );
  if (value && typeof value === 'object')
    return (
      <div className="space-y-5">
        {Object.entries(value).sort(([a], [b]) => {
          const rank = (key: string) => { const i = order.indexOf(key); return i < 0 ? 100 : i; };
          return rank(a) - rank(b);
        }).map(([key, item]) => {
          const Group = depth === 0 ? 'details' : 'fieldset';
          const Heading = depth === 0 ? 'summary' : 'legend';
          return (

          <Group key={key} className={depth === 0 ? "commerce-field-group" : "min-w-0"} {...(depth === 0 ? { open: ["intro", "description", "heading"].includes(key) } : {})}>
            <Heading className="mb-1 max-w-full text-sm font-semibold text-foreground">
              {key.startsWith('text_')
                ? String(
                    (original as Record<string, ContentValue>)?.[key] || item,
                  ).slice(0, 100)
                : label(key)}
            </Heading>
            <Fields
              value={item}
              original={
                original &&
                typeof original === 'object' &&
                !Array.isArray(original)
                  ? (original[key] ?? item)
                  : item
              }
              path={path ? path + '.' + key : key}
              onChange={(next) => onChange({ ...value, [key]: next })}
              disabled={disabled}
              allowUploads={allowUploads}
              depth={depth + 1}
            />
          </Group>
        );})}
      </div>
    );
  return (
    <p className="text-sm text-muted-foreground">
      {String(value ?? 'Not set')} · managed by the system
    </p>
  );
}
export default function CommerceEditor({
  initialDocuments = [],
  designPreview = false,
  scope = 'shop',
  embedded = false,
}: {
  initialDocuments?: Document[];
  designPreview?: boolean;
  scope?: 'shop' | 'cars';
  embedded?: boolean;
}) {
  const [documents, setDocuments] = useState<Document[]>(
      initialDocuments.filter(
        (d) =>
          d.area === scope &&
          !d.key.startsWith('vehicle.guide.') &&
          !d.key.startsWith('seo.vehicle.'),
      ),
    ),
    [selected, setSelected] = useState(
      initialDocuments.filter(
        (d) =>
          d.area === scope &&
          !d.key.startsWith('vehicle.guide.') &&
          !d.key.startsWith('seo.vehicle.'),
      )[0]?.key || '',
    ),
    [draft, setDraft] = useState<ContentValue>(
      initialDocuments.filter(
        (d) =>
          d.area === scope &&
          !d.key.startsWith('vehicle.guide.') &&
          !d.key.startsWith('seo.vehicle.'),
      )[0]?.draft || {},
    ),
    [canEdit, setCanEdit] = useState(designPreview),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [query, setQuery] = useState(''),
    [group, setGroup] = useState('All content'),
    [showLibrary, setShowLibrary] = useState(true),
    [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [conflict, setConflict] = useState(false),
    [history, setHistory] = useState<
      Array<{ revision: number; action: string; createdAt: string }>
    >([]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);
  function scrollToEditor() {
    requestAnimationFrame(() => {
      const target = document.querySelector('.commerce-action-bar');
      const scroller = target?.closest('main.admin-theme-surface');
      if (target && scroller instanceof HTMLElement) scroller.scrollTo({
        top: scroller.scrollTop + target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16,
        behavior: 'smooth',
      });
    });
  }
  const PageHeading = embedded ? 'h2' : 'h1';
  const SectionHeading = embedded ? 'h3' : 'h2';
  const current = documents.find((d) => d.key === selected);
  async function load(key?: string) {
    const r = await fetch('/api/commerce-content', { cache: 'no-store' });
    const d = await r.json();
    if (!r.ok) throw Error(d.message);
    d.documents = d.documents.filter(
      (doc: Document) =>
        doc.area === scope &&
        !doc.key.startsWith('vehicle.guide.') &&
        !doc.key.startsWith('seo.vehicle.'),
    );
    setDocuments(d.documents);
    setCanEdit(d.canEdit);
    const chosen = key || selected || d.documents[0]?.key || '';
    setSelected(chosen);
    setDraft(d.documents.find((x: Document) => x.key === chosen)?.draft || {});
    setDirty(false);
    setConflict(false);
  }
  useEffect(() => {
    if (!designPreview) void load().catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!selected || designPreview) return;
    void fetch(
      '/api/commerce-content?history=' + encodeURIComponent(selected),
      { cache: 'no-store' },
    )
      .then((r) => r.json())
      .then((d) => setHistory(d.history || []));
  }, [selected, documents]);
  async function action(
    kind: 'draft' | 'publish' | 'preview' | 'restore',
    restoreRevision?: number,
  ) {
    if (!current) return;
    if (designPreview) {
      if (kind === 'draft') {
        setDocuments(
          documents.map((d) =>
            d.key === selected ? { ...d, draft, revision: d.revision + 1 } : d,
          ),
        );
        setDirty(false);
        setNotice(
          'Saved in this browser preview only. No live content changed.',
        );
      }
      return;
    }
    const tab =
      kind === 'preview' ? window.open('about:blank', '_blank') : null;
    if (tab) tab.opener = null;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await fetch('/api/commerce-content', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          key: selected,
          revision: current.revision,
          action: kind,
          ...(kind === 'draft' ? { data: draft } : {}),
          restoreRevision,
        }),
      });
      const d = await r.json();
      if (r.status === 409) setConflict(true);
      if (!r.ok) throw Error(d.message);
      if (kind === 'preview') {
        if (tab) {
          tab.location.assign(d.url);
          setNotice(
            'Preview opened. It is private and expires after 15 minutes.',
          );
        } else setNotice('Please allow a new tab for the preview.');
      } else {
        await load(selected);
        setNotice(d.message);
      }
    } catch (e) {
      tab?.close();
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const visible = documents.filter(
    (d) =>
      d.area === scope &&
      (group === 'All content' || category(d.key) === group) &&
      `${d.title} ${d.key} ${d.route}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <div className="commerce-editor space-y-6" data-editing={!showLibrary}>
      <header className="flex flex-wrap items-start justify-between gap-4 px-1">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">
            {scope === 'cars' ? 'Vehicles' : 'Store management'}
          </p>
          <PageHeading className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            {scope === 'cars' ? 'Vehicle page content' : 'Shop content'}
          </PageHeading>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Edit shared page sections, buying guides, FAQs, videos and featured
            selections. Listing-specific content is edited with each listing.
            Save a draft, preview it, then publish.
          </p>
        </div>
        <nav
          style={embedded ? { display: 'none' } : undefined}
          className="flex flex-wrap gap-3 text-sm font-medium text-primary"
        >
          <Link href="/dashboard/store/view">Retail products</Link>
          <Link href="/dashboard/store/wholesale">Wholesale prices</Link>
          <Link href="/dashboard/vehicles">Vehicles &amp; configurations</Link>
        </nav>
      </header>
      {designPreview && (
        <div data-si-notice="info">
          Local design preview. Edits stay in this browser; publishing and
          website previews are disabled.
        </div>
      )}
      {error && (
        <div data-si-notice="error" role="alert">
          {error}
          {conflict && (
            <button
              className={btn + ' ml-3'}
              onClick={() => void load(selected)}
            >
              Reload latest content
            </button>
          )}
        </div>
      )}
      {notice && (
        <div data-si-notice="success" role="status">
          {notice}
        </div>
      )}
      <div className="grid min-w-0 gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        <aside data-si-card="" className={(showLibrary ? "" : "hidden xl:block ") + "commerce-library space-y-4 p-5"}>
          <label className="block text-sm font-semibold">
            Search content
            <input
              className={field}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Model, guide, page or FAQ"
            />
          </label>
          <label className="block text-sm font-semibold">Content type
            <select className={field} value={group} onChange={e => setGroup(e.target.value)}>
              <option>All content</option>
              {[...new Set(documents.map(d => category(d.key)))].map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          <p className="text-xs text-muted-foreground" role="status">
            {visible.length} sections
          </p>
          <nav
            aria-label="Content sections"
            className="commerce-section-list space-y-1 overflow-auto"
          >
            {!visible.length && <p className="p-3 text-sm text-muted-foreground">No matching sections. Try another search or content type.</p>}
            {visible.map((d) => (
              <button
                key={d.key}
                type="button"
                aria-current={selected === d.key ? 'page' : undefined}
                className={
                  'w-full rounded-lg px-3 py-3 text-left text-sm ' +
                  (selected === d.key
                    ? 'bg-primary/10 font-semibold text-primary'
                    : 'text-foreground hover:bg-muted')
                }
                onClick={() => {
                  if (
                    dirty &&
                    !window.confirm('Discard these unsaved changes?')
                  )
                    return;
                  setShowLibrary(false);
                  scrollToEditor();
                  setSelected(d.key);
                  setDraft(d.draft);
                  setDirty(false);
                  setConflict(false);
                  setError('');
                  setNotice('');
                }}
              >
                {d.title}
                <span className="mt-1 block text-xs text-muted-foreground">
                  {d.publishedRevision
                    ? 'Published · revision ' + d.publishedRevision
                    : 'Bundled content · not yet published'}
                </span>
              </button>
            ))}
          </nav>
        </aside>
        <div className={(showLibrary ? "hidden xl:block " : "") + "min-w-0 space-y-6"}>
          {current && (
            <>
              <section data-si-card="" className="commerce-action-bar p-4 sm:p-5">
                <button type="button" className={btn + ' commerce-back mb-3'} onClick={() => setShowLibrary(true)}>← All content</button>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <SectionHeading className="text-lg font-semibold">
                      {current.title}
                    </SectionHeading>
                    <p className="mt-1 break-words text-sm text-muted-foreground">
                      {current.route} ·{' '}
                      {dirty
                        ? 'Unsaved changes'
                        : 'Revision ' + current.revision}
                    </p>
                  </div>
                  <div className="commerce-actions flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={btn}
                      disabled={busy || !canEdit || !dirty || conflict}
                      onClick={() => void action('draft')}
                    >
                      Save draft
                    </button>
                    <button
                      type="button"
                      className={btn}
                      disabled={
                        busy ||
                        dirty ||
                        current.revision === 0 ||
                        conflict ||
                        !canEdit ||
                        designPreview
                      }
                      onClick={() => void action('preview')}
                    >
                      <ExternalLink size={16} /> Preview on website
                    </button>
                    <button
                      type="button"
                      className="si-button si-button-default si-button-primary"
                      disabled={
                        busy ||
                        dirty ||
                        conflict ||
                        !canEdit ||
                        current.revision === 0 ||
                        current.publishedRevision === current.revision ||
                        designPreview
                      }
                      onClick={() => void action('publish')}
                    >
                      {current.publishedRevision === current.revision ? 'Published' : 'Publish content'}
                    </button>
                  </div>
                </div>
                <p className="mt-4 text-xs text-muted-foreground">
                  Prices and order calculations remain in the existing pricing
                  controls. Drafts do not change the public website.
                </p>
              </section>
              <section data-si-card="" className="p-5 sm:p-6">
                <Fields
                  path={current.key}
                  value={draft}
                  original={current.data}
                  onChange={(value) => {
                    setDraft(value);
                    setDirty(true);
                  }}
                  disabled={busy || !canEdit || conflict}
                  allowUploads={!designPreview}
                />
              </section>
              <details data-si-card="" className="p-5 sm:p-6">
                <DisclosureSummary className="cursor-pointer text-lg font-semibold">
                  Revision history
                </DisclosureSummary>
                <p className="mt-1 text-sm text-muted-foreground">
                  Restore creates a new draft for review. It does not publish an
                  old revision automatically.
                </p>
                <ul className="mt-4 divide-y divide-border">
                  {history.map((h) => (
                    <li
                      key={h.revision}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                    >
                      <span>
                        Revision {h.revision} · {h.action} ·{' '}
                        {new Date(h.createdAt).toLocaleString()}
                      </span>
                      <button
                        type="button"
                        className={btn}
                        disabled={busy || dirty || !canEdit || conflict}
                        onClick={() => void action('restore', h.revision)}
                      >
                        Restore as draft
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}
          {!documents.length && !error && (
            <div data-si-card="" className="p-6 text-sm text-muted-foreground">
              Loading content…
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
