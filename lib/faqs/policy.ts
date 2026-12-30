export type FaqLink = { label: string; href: string };
export type FaqItem = {
  id: string;
  question: string;
  answer: string;
  enabled: boolean;
  links: FaqLink[];
};
export type FaqSection = {
  id: string;
  title: string;
  description: string;
  items: FaqItem[];
};
export const defaultFaqSeo = {
  title: "Importing from China to Nigeria FAQs | Sure Imports",
  description:
    "Answers about 1688 orders, our Guangzhou warehouse, free consolidation, shipping to Nigeria, batteries, naira payments, gadgets and business sourcing.",
};
export type FaqDocument = {
  seo: { title: string; description: string };
  title: string;
  intro: string;
  sections: FaqSection[];
};
export const FAQ_BODY_LIMIT = 350000;
export class FaqInputError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
function text(value: unknown, label: string, max: number, optional = false) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!optional && !value.trim()) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  )
    throw new FaqInputError(
      `${label}: enter ${optional ? "up to" : "between 1 and"} ${max} characters.`,
    );
  return value.trim();
}
function id(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) ||
    value.length > 80
  )
    throw new FaqInputError(
      "Use a valid, stable identifier for each group and question.",
    );
  return value;
}
export function validFaqHref(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length > 500 ||
    /[\s\\<>"']/.test(value) ||
    /%0[ad]/i.test(value)
  )
    return false;
  if (/^\/(?!\/)/.test(value)) return true;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      (url.hostname === "sureimports.com" ||
        url.hostname.endsWith(".sureimports.com"))
    );
  } catch {
    return false;
  }
}
export function validateFaqDocument(value: unknown): FaqDocument {
  if (!value || typeof value !== "object")
    throw new FaqInputError("Enter the FAQ content.");
  const doc = value as Record<string, unknown>;
  if (
    !Array.isArray(doc.sections) ||
    doc.sections.length < 1 ||
    doc.sections.length > 20
  )
    throw new FaqInputError("Add between 1 and 20 groups.");
  const identifiers = new Set<string>(),
    questions = new Set<string>();
  let count = 0;
  function unique(value: unknown) {
    const key = id(value);
    if (identifiers.has(key))
      throw new FaqInputError("Group and question identifiers must be unique.");
    identifiers.add(key);
    return key;
  }
  const seo =
    doc.seo === undefined
      ? defaultFaqSeo
      : (doc.seo as Record<string, unknown>);
  if (!seo || typeof seo !== "object" || Array.isArray(seo))
    throw new FaqInputError("Enter the search preview settings.");
  const result = {
    seo: {
      title: text(seo.title, "Search result title", 80),
      description: text(seo.description, "Search description", 200),
    },
    title: text(doc.title, "Page headline", 120),
    intro: text(doc.intro, "Page introduction", 500),
    sections: doc.sections.map((input: unknown) => {
      if (!input || typeof input !== "object")
        throw new FaqInputError("Check each FAQ group.");
      const section = input as Record<string, unknown>;
      if (!Array.isArray(section.items) || section.items.length > 40)
        throw new FaqInputError("Each group can contain up to 40 questions.");
      return {
        id: unique(section.id),
        title: text(section.title, "Group title", 100),
        description: text(section.description, "Group introduction", 300, true),
        items: section.items.map((input: unknown) => {
          if (++count > 200 || !input || typeof input !== "object")
            throw new FaqInputError(
              "Keep the library to 200 complete questions or fewer.",
            );
          const item = input as Record<string, unknown>;
          if (typeof item.enabled !== "boolean")
            throw new FaqInputError("Choose whether each question is visible.");
          const question = text(item.question, "Question", 240, !item.enabled),
            normalized = question.toLocaleLowerCase("en").replace(/\s+/g, " ");
          if (normalized && questions.has(normalized))
            throw new FaqInputError(
              "This question already exists. Edit the existing answer instead.",
            );
          if (normalized) questions.add(normalized);
          if (!Array.isArray(item.links) || item.links.length > 3)
            throw new FaqInputError(
              "Use no more than 3 related links per answer.",
            );
          return {
            id: unique(item.id),
            question,
            answer: text(item.answer, "Answer", 4000, !item.enabled),
            enabled: item.enabled,
            links: item.links.map((input: unknown) => {
              const link = input as Record<string, unknown>;
              if (!link || !validFaqHref(link.href))
                throw new FaqInputError(
                  "Use an internal page or an HTTPS Sure Imports service link.",
                );
              return {
                label: text(link.label, "Link label", 90),
                href: link.href,
              };
            }),
          };
        }),
      };
    }),
  };
  if (JSON.stringify(result).length > FAQ_BODY_LIMIT)
    throw new FaqInputError("The FAQ library is too large.", 413);
  return result;
}
export function publicFaqDocument(doc: FaqDocument): FaqDocument {
  return {
    ...doc,
    sections: doc.sections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => item.enabled),
      }))
      .filter((section) => section.items.length),
  };
}
export function faqCount(doc: FaqDocument) {
  return doc.sections.reduce(
    (sum, section) => sum + section.items.filter((item) => item.enabled).length,
    0,
  );
}
export function matchesFaq(item: FaqItem, query: string, group = "") {
  const normalize = (value: string) =>
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const haystack = normalize([item.question, item.answer, group].join(" "));
  return normalize(query)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}
