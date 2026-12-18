import type { ContentDocument } from './policy';
export type ListingContent = {
  heading: string;
  body: string;
  highlights: string;
  faqs: { question: string; answer: string }[];
  seo: {
    title: string;
    description: string;
    socialTitle: string;
    socialDescription: string;
  };
};
export const emptyListingContent: ListingContent = {
  heading: '',
  body: '',
  highlights: '',
  faqs: [{ question: '', answer: '' }],
  seo: { title: '', description: '', socialTitle: '', socialDescription: '' },
};
export function listingDefinition(key: string): ContentDocument | undefined {
  const match = /^(listing\.(retail|vehicle))\.([a-zA-Z0-9-]{1,100})$/.exec(
    key,
  );
  if (
    !match ||
    (match[2] === 'vehicle' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(match[3]))
  )
    return;
  return {
    key,
    title: 'Listing buying information',
    area: match[2] === 'vehicle' ? 'cars' : 'shop',
    route:
      match[2] === 'vehicle' ? `/cars/models/${match[3]}` : `/shop/${match[3]}`,
    data: emptyListingContent,
  };
}
export function listingKey(kind: 'retail' | 'vehicle', id: string) {
  const key = `listing.${kind}.${id}`;
  if (!listingDefinition(key)) throw Error('Invalid listing identifier');
  return key;
}
export function completeListingFaqs(content: ListingContent) {
  return content.faqs.filter((faq) => faq.question.trim() && faq.answer.trim());
}
