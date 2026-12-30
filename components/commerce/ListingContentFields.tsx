'use client';

import { DisclosureSummary } from '@/components/ui/disclosure';
import { useEffect, useState } from 'react';
import {
  emptyListingContent,
  type ListingContent,
} from '@/lib/commerce-content/listing';
import type { ListingContentInput } from '@/lib/commerce-content/listing-store';
export default function ListingContentFields({
  kind,
  id,
  isNew = false,
  canEdit = true,
}: {
  kind: 'retail' | 'vehicle';
  id: string;
  isNew?: boolean;
  canEdit?: boolean;
}) {
  const [content, setContent] = useState<ListingContentInput>({
    revision: 0,
    data: structuredClone(emptyListingContent),
  });
  const [loaded, setLoaded] = useState(isNew),
    [error, setError] = useState('');
  const identity = isNew ? 'new' : id;
  useEffect(() => {
    if (isNew) {
      setLoaded(true);
      setContent({ revision: 0, data: structuredClone(emptyListingContent) });
      return;
    }
    const controller = new AbortController();
    setLoaded(false);
    setError('');
    void fetch(
      `/api/commerce-content/listing?kind=${kind}&id=${encodeURIComponent(identity)}`,
      { cache: 'no-store', signal: controller.signal },
    )
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok)
          throw Error(data.message || 'Unable to load listing content');
        setContent(data.content);
        setLoaded(true);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [kind, isNew, identity]);
  const update = (
    key: keyof ListingContent,
    value: ListingContent[keyof ListingContent],
  ) => setContent((c) => ({ ...c, data: { ...c.data, [key]: value } }));
  return (
    <section id={kind === 'vehicle' ? 'vehicle-buying' : undefined} data-si-card="" className="listing-content-fields space-y-5 p-5 sm:p-6">
      <header>
        <h3 className="text-lg font-semibold">
          Buying information, FAQs &amp; search details
        </h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Saved together with this listing. Use confirmed product facts and Sure
          Imports terms. {kind === 'vehicle' ? 'Prices are managed under configurations and supplier specifications.' : 'Prices remain in the product pricing fields.'}
        </p>
        {kind === 'retail' && (
          <p className="mt-2 text-sm text-muted-foreground">
            The overview, key features and specifications above describe this
            exact listing. Model buying guides are shared across storage and
            condition variants; manage those under Store Management → Shop
            content.
          </p>
        )}
      </header>
      <input
        type="hidden"
        name="listingContent"
        value={loaded ? JSON.stringify(content) : ''}
      />
      {error && (
        <div data-si-notice="error" role="alert">
          {error} Reload before saving; existing content will not be replaced
          with empty fields.
        </div>
      )}
      {!loaded && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading listing content…
        </p>
      )}
      <fieldset disabled={!loaded || !canEdit} className="space-y-5">
        <label className="block text-sm font-semibold">
          Buying section heading
          <input
            className="mt-2 w-full px-3 py-2.5"
            value={content.data.heading}
            onChange={(e) => update('heading', e.target.value)}
            placeholder={
              kind === 'vehicle'
                ? 'Why choose this vehicle'
                : 'Helpful buying information'
            }
          />
        </label>
        <label className="block text-sm font-semibold">
          {kind === 'vehicle'
            ? 'Vehicle buying guide'
            : 'Additional buying guidance'}
          <textarea
            className="mt-2 w-full px-3 py-2.5"
            rows={6}
            value={content.data.body}
            required={kind === 'vehicle' && isNew}
            onChange={(e) => update('body', e.target.value)}
            placeholder="Explain who it suits, useful trade-offs, sourcing and delivery. Separate paragraphs with a blank line."
          />
        </label>
        <label className="block text-sm font-semibold">
          {kind === 'vehicle' ? 'Buying considerations' : 'Helpful highlights'}{' '}
          · one per line
          <textarea
            className="mt-2 w-full px-3 py-2.5"
            rows={4}
            value={content.data.highlights}
            onChange={(e) => update('highlights', e.target.value)}
          />
        </label>
        <details className="space-y-4 rounded-lg border border-border p-4">
          <DisclosureSummary className="cursor-pointer text-sm font-semibold">Listing FAQs · {content.data.faqs.filter(f => f.question.trim()).length} questions</DisclosureSummary>
          <p className="text-sm text-muted-foreground">Answer common questions about this exact listing. Empty questions are omitted.</p>
          {content.data.faqs.map((faq, index) => (
            <fieldset
              key={index}
              className="space-y-3 rounded-lg border border-border p-4"
            >
              <legend className="px-1 text-sm">Question {index + 1}</legend>
              <label className="block text-sm">
                Question
                <input
                  className="mt-2 w-full px-3 py-2.5"
                  value={faq.question}
                  onChange={(e) =>
                    update(
                      'faqs',
                      content.data.faqs.map((f, i) =>
                        i === index ? { ...f, question: e.target.value } : f,
                      ),
                    )
                  }
                />
              </label>
              <label className="block text-sm">
                Answer
                <textarea
                  className="mt-2 w-full px-3 py-2.5"
                  rows={3}
                  value={faq.answer}
                  onChange={(e) =>
                    update(
                      'faqs',
                      content.data.faqs.map((f, i) =>
                        i === index ? { ...f, answer: e.target.value } : f,
                      ),
                    )
                  }
                />
              </label>
              <button
                type="button"
                className="si-button si-button-default si-button-ghost"
                onClick={() =>
                  update(
                    'faqs',
                    content.data.faqs.filter((_, i) => i !== index),
                  )
                }
              >
                Remove question
              </button>
            </fieldset>
          ))}
          <button
            type="button"
            className="si-button si-button-default si-button-outline"
            disabled={content.data.faqs.length >= 20}
            onClick={() =>
              update('faqs', [
                ...content.data.faqs,
                { question: '', answer: '' },
              ])
            }
          >
            Add question
          </button>
        </details>
        <details className="space-y-4 rounded-lg border border-border p-4">
          <DisclosureSummary className="cursor-pointer text-sm font-semibold">Search and social appearance · optional</DisclosureSummary>
          <p className="text-sm text-muted-foreground">
            Leave blank to use the automatic listing title and description. The
            listing URL stays unchanged.
          </p>
          {(
            [
              'title',
              'description',
              'socialTitle',
              'socialDescription',
            ] as const
          ).map((key) => (
            <label key={key} className="block text-sm font-semibold">
              {
                {
                  title: 'Search title',
                  description: 'Search description',
                  socialTitle: 'Social title',
                  socialDescription: 'Social description',
                }[key]
              }
              <input
                className="mt-2 w-full px-3 py-2.5"
                value={content.data.seo[key]}
                onChange={(e) =>
                  update('seo', { ...content.data.seo, [key]: e.target.value })
                }
              />
            </label>
          ))}
        </details>
      </fieldset>
    </section>
  );
}
