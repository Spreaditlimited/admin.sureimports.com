import {
  FaqInputError,
  validateFaqDocument,
  publicFaqDocument,
  faqCount,
} from './policy';
export class FaqConflict extends Error {
  constructor() {
    super(
      'Another admin updated these FAQs. Reload the latest content before saving.',
    );
  }
}
type Row = {
  draftJson: string;
  publishedJson: string | null;
  revision: number | bigint;
  publishedAt: Date | null;
  updatedAt: Date;
};
function parse(row: Row) {
  return {
    draft: validateFaqDocument(JSON.parse(row.draftJson)),
    published: row.publishedJson
      ? publicFaqDocument(validateFaqDocument(JSON.parse(row.publishedJson)))
      : null,
    revision: Number(row.revision),
    publishedAt: row.publishedAt,
    updatedAt: row.updatedAt,
  };
}
export function faqStore(db: any) {
  return {
    async read() {
      const rows =
        (await db.$queryRaw`SELECT draftJson,publishedJson,revision,publishedAt,updatedAt FROM website_faq_content WHERE id=1`) as Row[];
      if (!rows[0]) throw new Error('FAQ content has not been initialised.');
      return parse(rows[0]);
    },
    async save(
      value: unknown,
      revision: unknown,
      action: unknown,
      actor: string,
    ) {
      if (
        !Number.isSafeInteger(revision) ||
        Number(revision) < 0 ||
        (action !== 'save' && action !== 'publish')
      )
        throw new FaqInputError('Use the current editor to save or publish.');
      const doc = validateFaqDocument(value),
        published = publicFaqDocument(doc);
      if (action === 'publish' && faqCount(published) < 1)
        throw new FaqInputError(
          'Enable at least one answer before publishing.',
        );
      return db.$transaction(async (tx: any) => {
        const changed =
          action === 'publish'
            ? await tx.$executeRaw`UPDATE website_faq_content SET draftJson=${JSON.stringify(doc)},publishedJson=${JSON.stringify(published)},revision=revision+1,publishedAt=CURRENT_TIMESTAMP(3),updatedAt=CURRENT_TIMESTAMP(3),updatedBy=${actor} WHERE id=1 AND revision=${revision}`
            : await tx.$executeRaw`UPDATE website_faq_content SET draftJson=${JSON.stringify(doc)},revision=revision+1,updatedAt=CURRENT_TIMESTAMP(3),updatedBy=${actor} WHERE id=1 AND revision=${revision}`;
        if (Number(changed) !== 1) throw new FaqConflict();
        const rows =
          (await tx.$queryRaw`SELECT draftJson,publishedJson,revision,publishedAt,updatedAt FROM website_faq_content WHERE id=1`) as Row[];
        return parse(rows[0]);
      });
    },
  };
}
