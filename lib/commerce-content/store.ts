import type { PrismaClient } from '@prisma/client';
import defaults from './defaults.json';
import {
  validateContent,
  type ContentDocument,
  type ContentValue,
} from './policy';

export class ContentConflict extends Error {}
type Row = {
  documentKey: string;
  draft: ContentValue | string;
  published: ContentValue | string | null;
  revision: number;
  publishedRevision: number | null;
  updatedAt: Date;
  publishedAt: Date | null;
};
const parse = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);
export function commerceContentStore(db: PrismaClient) {
  const registry = defaults as ContentDocument[];
  return {
    async list() {
      const rows = await db.$queryRaw<
        Row[]
      >`SELECT documentKey,draft,published,revision,publishedRevision,updatedAt,publishedAt FROM commerce_content_documents`;
      return registry.map((d) => {
        const row = rows.find((r) => r.documentKey === d.key);
        return {
          ...d,
          draft: row ? parse(row.draft) : d.data,
          published: row?.published ? parse(row.published) : null,
          revision: row?.revision || 0,
          publishedRevision: row?.publishedRevision || null,
          updatedAt: row?.updatedAt || null,
          publishedAt: row?.publishedAt || null,
        };
      });
    },
    async history(key: string) {
      if (!registry.some((d) => d.key === key)) throw Error('Unknown document');
      return db.$queryRaw<
        Array<{
          revision: number;
          action: string;
          actor: string;
          createdAt: Date;
        }>
      >`SELECT revision,action,actor,createdAt FROM commerce_content_revisions WHERE documentKey=${key} ORDER BY revision DESC LIMIT 30`;
    },
    async write(input: {
      key: string;
      revision: number;
      action: 'draft' | 'publish' | 'restore';
      data?: ContentValue;
      restoreRevision?: number;
      actor: string;
    }) {
      const definition = registry.find((d) => d.key === input.key);
      if (!definition) throw Error('Unknown content document');
      if (!Number.isSafeInteger(input.revision) || input.revision < 0)
        throw Error('Invalid revision');
      return db
        .$transaction(
          async (tx) => {
            const [row] = await tx.$queryRaw<
              Row[]
            >`SELECT documentKey,draft,published,revision,publishedRevision,updatedAt,publishedAt FROM commerce_content_documents WHERE documentKey=${input.key} FOR UPDATE`;
            if ((row?.revision || 0) !== input.revision)
              throw new ContentConflict(
                'Someone else edited this content. Reload before saving.',
              );
            let data =
              input.action === 'publish'
                ? row
                  ? parse(row.draft)
                  : definition.data
                : input.data;
            if (input.action === 'restore') {
              const [previous] = await tx.$queryRaw<
                Array<{ content: unknown }>
              >`SELECT content FROM commerce_content_revisions WHERE documentKey=${input.key} AND revision=${input.restoreRevision || 0}`;
              if (!previous) throw Error('Revision not found');
              data = parse(previous.content);
            }
            const valid = validateContent(
              data as ContentValue,
              definition.data,
              definition.key,
            );
            const encoded = JSON.stringify(valid),
              revision = input.revision + 1;
            if (!row)
              await tx.$executeRaw`INSERT INTO commerce_content_documents (documentKey,draft,published,revision,publishedRevision,updatedBy,publishedAt) VALUES (${input.key},${encoded},${input.action === 'publish' ? encoded : null},${revision},${input.action === 'publish' ? revision : null},${input.actor},${input.action === 'publish' ? new Date() : null})`;
            else if (input.action === 'publish')
              await tx.$executeRaw`UPDATE commerce_content_documents SET published=${encoded},publishedRevision=${revision},revision=${revision},updatedBy=${input.actor},updatedAt=NOW(3),publishedAt=NOW(3) WHERE documentKey=${input.key} AND revision=${input.revision}`;
            else
              await tx.$executeRaw`UPDATE commerce_content_documents SET draft=${encoded},revision=${revision},updatedBy=${input.actor},updatedAt=NOW(3) WHERE documentKey=${input.key} AND revision=${input.revision}`;
            await tx.$executeRaw`INSERT INTO commerce_content_revisions (documentKey,revision,action,content,actor) VALUES (${input.key},${revision},${input.action},${encoded},${input.actor})`;
            return {
              revision,
              data: valid,
              published: input.action === 'publish',
            };
          },
          { timeout: 15000 },
        )
        .catch((error) => {
          if ((error as { code?: string }).code === 'P2002')
            throw new ContentConflict(
              'Someone else created this draft. Reload before saving.',
            );
          throw error;
        });
    },
  };
}
