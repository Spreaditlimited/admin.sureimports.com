export type ContentValue =
  | string
  | number
  | boolean
  | null
  | ContentValue[]
  | { [key: string]: ContentValue };
export type ContentDocument = {
  key: string;
  title: string;
  area: 'shop' | 'cars';
  route: string;
  data: ContentValue;
};
export function literalKey(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++)
    hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return `text_${(hash >>> 0).toString(16)}`;
}
export function placeholders(value: string) {
  return [...new Set(value.match(/\{s\d+\}/g) || [])].sort();
}
const locked = new Set([
  'slug',
  'modelSlug',
  'model',
  'offerId',
  'variantsAnchor',
  'use',
  'value',
]);
export function validateContent(
  value: ContentValue,
  original: ContentValue,
  path = '',
): ContentValue {
  if (typeof original === 'string') {
    if (typeof value !== 'string' || value.length > 30000)
      throw Error(`Invalid text at ${path}`);
    if (
      /<\/?(?:script|iframe|style)\b/i.test(value) ||
      /^\s*(?:javascript|data|vbscript):/i.test(value)
    )
      throw Error(`Unsafe content at ${path}`);
    if (
      JSON.stringify(placeholders(value)) !==
      JSON.stringify(placeholders(original))
    )
      throw Error(`Keep dynamic placeholders at ${path}`);
    const field = path.split('.').pop() || '';
    if (/^(?:https:\/\/|\/|#)/.test(original)) {
      if (
        value.startsWith('//') ||
        (!value.startsWith('/') &&
          !value.startsWith('#') &&
          !/^https:\/\//.test(value))
      )
        throw Error(`Use a relative link or HTTPS URL at ${path}`);
    }
    if (
      field === 'id' &&
      !(
        path.startsWith('retail.videos.')
          ? /^[a-zA-Z0-9_-]{11}$/
          : /^[a-z0-9-]{1,80}$/
      ).test(value)
    )
      throw Error(`Invalid video or question identifier at ${path}`);
    if (field === 'kind' && !['demo', 'story'].includes(value))
      throw Error(`Choose a product demo or customer story at ${path}`);
    if (locked.has(field) && value !== original)
      throw Error(`The URL or identity field ${path} is protected`);
    if (
      /^(?:href|url|image|source|otherPath|shopHref|sourceUrl)$/i.test(field) &&
      value &&
      !value.startsWith('/') &&
      !value.startsWith('#')
    ) {
      const parsed = new URL(value);
      if (parsed.protocol !== 'https:')
        throw Error(`Use an HTTPS link at ${path}`);
    }
    return value;
  }
  if (Array.isArray(original)) {
    if (!Array.isArray(value) || value.length > 100)
      throw Error(`Invalid list at ${path}`);
    if (!original.length && value.some((x) => typeof x !== 'string'))
      throw Error(`Use text items at ${path}`);
    const identities = value.flatMap((item) =>
      item &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      typeof item.id === 'string'
        ? [item.id]
        : [],
    );
    if (new Set(identities).size !== identities.length)
      throw Error(`Duplicate identifiers at ${path}`);
    return value.map((item, index) => {
      let baseline = original[index] ?? original[0] ?? '';
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const identity = [...locked].find(
          (key) => typeof item[key] === 'string',
        );
        if (identity) {
          const match = original.find(
            (entry) =>
              entry &&
              typeof entry === 'object' &&
              !Array.isArray(entry) &&
              entry[identity] === item[identity],
          );
          if (!match)
            throw Error(`Unknown protected identity at ${path}.${index}`);
          baseline = match;
        }
      }
      return validateContent(item, baseline, `${path}.${index}`);
    });
  }
  if (original && typeof original === 'object') {
    if (!value || Array.isArray(value) || typeof value !== 'object')
      throw Error(`Invalid section at ${path}`);
    if (Object.keys(value).some((key) => !Object.hasOwn(original, key)))
      throw Error(`Unknown field at ${path}`);
    return Object.fromEntries(
      Object.entries(original).map(([key, fallback]) => [
        key,
        validateContent(
          value[key] ?? fallback,
          fallback,
          path ? `${path}.${key}` : key,
        ),
      ]),
    );
  }
  if (value !== original)
    throw Error(`This system value is protected: ${path}`);
  return value;
}
