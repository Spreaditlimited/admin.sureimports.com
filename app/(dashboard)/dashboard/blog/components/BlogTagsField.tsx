"use client";

import { useId } from "react";

export function parseArticleTags(text: string): string[] {
  const unique = new Map<string, string>();
  for (const value of text.split(",")) {
    const tag = value.trim().replace(/\s+/g, " ");
    if (tag && !unique.has(tag.toLowerCase())) unique.set(tag.toLowerCase(), tag);
  }
  return [...unique.values()];
}

export default function BlogTagsField({ value, onChange }: {
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-xs font-semibold text-foreground">Article tags</label>
      <textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        maxLength={1000}
        aria-describedby={`${id}-help`}
        className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-sm text-foreground"
        placeholder="Separate topics with commas"
      />
      <p id={`${id}-help`} className="text-xs leading-relaxed text-muted-foreground">
        Use up to 10 specific topics, separated by commas. Tags help readers find related articles. SEO keywords are kept separately.
      </p>
    </div>
  );
}
