import type { Prisma, PrismaClient } from '@prisma/client';
import defaults from './defaults.json';
import { validateContent, type ContentDocument } from './policy';
import {
  listingDefinition,
  emptyListingContent,
  type ListingContent,
} from './listing';
import { ContentConflict } from './store';
type Database =
  | Pick<PrismaClient, '$queryRaw' | '$executeRaw'>
  | Pick<Prisma.TransactionClient, '$queryRaw' | '$executeRaw'>;
export type ListingContentInput = { revision: number; data: ListingContent };
export function parseListingContent(input: unknown): ListingContentInput {
  const value = typeof input === 'string' ? JSON.parse(input) : input;
  if (
    !value ||
    typeof value !== 'object' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0
  )
    throw Error('Load the listing content before saving');
  const data = validateContent(
    value.data,
    emptyListingContent,
  ) as ListingContent;
  if (
    data.faqs.some(
      (f) => Boolean(f.question.trim()) !== Boolean(f.answer.trim()),
    )
  )
    throw Error('Complete both the question and answer for each FAQ');
  return { revision: value.revision, data };
}
export async function readListingContent(
  db: Database,
  key: string,
): Promise<ListingContentInput> {
  const definition = listingDefinition(key);
  if (!definition) throw Error('Unknown listing');
  const [row] = await db.$queryRaw<
    Array<{ draft: unknown; revision: number }>
  >`SELECT draft,revision FROM commerce_content_documents WHERE documentKey=${key}`;
  if (row)
    return {
      revision: row.revision,
      data: validateContent(
        typeof row.draft === 'string'
          ? JSON.parse(row.draft)
          : (row.draft as ListingContent),
        emptyListingContent,
      ) as ListingContent,
    };
  const id = key.split('.').slice(2).join('.');
  const registry = defaults as ContentDocument[];
  const guide = key.startsWith('listing.vehicle.')
    ? registry.find((d) => d.key === 'vehicle.guide.' + id)
    : undefined;
  const seo = registry.find((d) => d.key === 'seo.vehicle.' + id);
  // Preserve saved legacy guide/SEO content when moving it into the vehicle form.
  const keys = key.startsWith('listing.vehicle.')
    ? ['vehicle.guide.' + id, 'seo.vehicle.' + id]
    : [];
  let guideData = guide?.data as
    | { title: string; paragraphs: string[]; checks: string[] }
    | undefined;
  let seoData = seo?.data as ListingContent['seo'] | undefined;
  for (const legacyKey of keys) {
    const [legacy] = await db.$queryRaw<
      Array<{ published: unknown }>
    >`SELECT published FROM commerce_content_documents WHERE documentKey=${legacyKey} AND published IS NOT NULL`;
    if (legacy) {
      const parsed =
        typeof legacy.published === 'string'
          ? JSON.parse(legacy.published)
          : legacy.published;
      if (legacyKey.startsWith('vehicle.guide.')) guideData = parsed;
      else seoData = parsed;
    }
  }
  return {
    revision: 0,
    data: {
      ...structuredClone(emptyListingContent),
      ...(guideData
        ? {
            heading: guideData.title,
            body: guideData.paragraphs.join('\n\n'),
            highlights: guideData.checks.join('\n'),
          }
        : {}),
      ...(seoData ? { seo: seoData } : {}),
    },
  };
}
/** Called inside the listing transaction: listing and public copy commit together. */
export async function saveListingContent(
  db: Database,
  key: string,
  input: ListingContentInput,
  actor: string,
) {
  if (!listingDefinition(key)) throw Error('Unknown listing');
  const valid = parseListingContent(input);
  const [row] = await db.$queryRaw<
    Array<{ revision: number }>
  >`SELECT revision FROM commerce_content_documents WHERE documentKey=${key} FOR UPDATE`;
  if ((row?.revision || 0) !== valid.revision)
    throw new ContentConflict(
      'This listing content changed. Reload the listing before saving.',
    );
  const revision = valid.revision + 1,
    encoded = JSON.stringify(valid.data);
  if (row)
    await db.$executeRaw`UPDATE commerce_content_documents SET draft=${encoded},published=${encoded},revision=${revision},publishedRevision=${revision},updatedBy=${actor},updatedAt=NOW(3),publishedAt=NOW(3) WHERE documentKey=${key}`;
  else
    await db.$executeRaw`INSERT INTO commerce_content_documents (documentKey,draft,published,revision,publishedRevision,updatedBy,publishedAt) VALUES (${key},${encoded},${encoded},${revision},${revision},${actor},NOW(3))`;
  await db.$executeRaw`INSERT INTO commerce_content_revisions (documentKey,revision,action,content,actor) VALUES (${key},${revision},'listing-save',${encoded},${actor})`;
}
