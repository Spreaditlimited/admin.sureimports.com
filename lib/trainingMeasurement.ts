export type TrainingSource = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  campaign_id?: string;
  adset_id?: string;
  ad_id?: string;
  referrer?: string;
};
export type TrainingMeasurement = {
  registrationId: string;
  consent: string;
  source: unknown;
  eventId: string | null;
  status: string;
  reason: string | null;
  attempts: number;
  hasFbp: number | boolean;
  hasFbc: number | boolean;
  eventsReceived: number | null;
  providerTrace: string | null;
  lastError: string | null;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};
export type SourceGroup = {
  consent: string | null;
  sourceLabel: string | null;
  mediumLabel: string | null;
  referrerLabel: string | null;
  campaignLabel: string | null;
  total: bigint;
  received: bigint;
  failed: bigint;
  pending: bigint;
  skipped: bigint;
  unrecorded: bigint;
};
export function trainingSource(raw: unknown): TrainingSource {
  let data = raw;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return {};
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const result: TrainingSource = {};
  for (const key of [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
    "campaign_id",
    "adset_id",
    "ad_id",
    "referrer",
  ] as const) {
    const value = (data as Record<string, unknown>)[key];
    if (typeof value === "string" && /^[a-zA-Z0-9_ .-]{1,100}$/.test(value))
      result[key] = value;
  }
  return result;
}
export function sourceSummary(consent: string | null, raw: unknown) {
  if (consent === null)
    return { label: "Source not recorded", group: "Source not recorded" };
  if (consent !== "ACCEPTED" && consent !== "DEFAULT")
    return { label: "Optional tracking off", group: "Optional tracking off" };
  const s = trainingSource(raw),
    source = (s.utm_source || "").toLowerCase(),
    medium = (s.utm_medium || "").toLowerCase();
  const facebook = ["fb", "facebook"].includes(source),
    instagram = ["ig", "instagram"].includes(source);
  if (source === "whatsapp" || s.referrer === "whatsapp")
    return { label: "WhatsApp", group: "WhatsApp" };
  if (
    ["paid_social", "paidsocial"].includes(medium) ||
    (["cpc", "ppc", "paid"].includes(medium) && (facebook || instagram))
  )
    return {
      label: facebook
        ? "Facebook ad"
        : instagram
          ? "Instagram ad"
          : "Social ad",
      group: "Paid social",
    };
  if (
    ["cpc", "ppc", "paid_search"].includes(medium) &&
    ["google", "bing"].includes(source)
  )
    return {
      label: source === "google" ? "Google ad" : "Bing ad",
      group: "Paid search",
    };
  if (medium === "organic_social")
    return {
      label: facebook
        ? "Facebook post"
        : instagram
          ? "Instagram post"
          : "Social post",
      group: "Organic social",
    };
  if (
    facebook ||
    instagram ||
    ["facebook", "instagram"].includes(s.referrer || "")
  )
    return {
      label:
        facebook || s.referrer === "facebook"
          ? "Facebook · unlabelled"
          : "Instagram · unlabelled",
      group: "Social · unlabelled",
    };
  if (["google", "bing"].includes(source || s.referrer || ""))
    return { label: "Search referral", group: "Search referral" };
  if (source || medium || s.utm_campaign)
    return {
      label: s.utm_source || "Tagged campaign",
      group: "Other campaigns",
    };
  if (s.referrer) return { label: "Other referral", group: "Other referrals" };
  return { label: "Direct or unlabelled", group: "Direct or unlabelled" };
}
export function measurementStatus(m?: TrainingMeasurement) {
  if (!m)
    return {
      label: "Not recorded",
      tone: "muted",
      detail:
        "No detailed measurement record exists for this registration. Its source and Meta delivery outcome cannot be established here.",
    };
  if (m.status === "SENT")
    return {
      label: "Received by Meta",
      tone: "success",
      detail:
        "Meta acknowledged this event. This does not confirm that Meta credited it to an ad.",
    };
  if (m.status === "FAILED")
    return {
      label: "Delivery failed",
      tone: "danger",
      detail:
        "Meta did not acknowledge this event after the recorded attempts. Review the failure code below.",
    };
  if (m.status === "SKIPPED")
    return { label: "Not sent", tone: "muted", detail: skipReason(m.reason) };
  if (["PENDING", "SENDING"].includes(m.status)) {
    const stale = Date.now() - new Date(m.updatedAt).getTime() > 10 * 60000;
    return {
      label: stale
        ? "Check delivery"
        : m.status === "SENDING"
          ? "Sending"
          : "Awaiting send",
      tone: stale ? "warning" : "pending",
      detail: stale
        ? "No final outcome has been recorded for more than 10 minutes. Processing may have been interrupted; do not assume delivery succeeded."
        : "No final Meta acknowledgment has been recorded yet.",
    };
  }
  return {
    label: "Needs review",
    tone: "warning",
    detail:
      "The saved delivery state is not recognised. Review this registration before drawing a conclusion.",
  };
}
export function skipReason(reason: string | null) {
  return (
    (
      {
        CONSENT_UNSET:
          "No optional-cookie choice was recorded. No tracking event was sent.",
        CONSENT_DECLINED:
          "The visitor declined optional cookies. No tracking event was sent.",
        NON_PRODUCTION: "Tracking is disabled in the local preview.",
        NOT_CONFIGURED:
          "The Meta connection was not configured when this registration was processed.",
      } as Record<string, string>
    )[reason || ""] ||
    "No tracking event was sent. A more detailed reason was not recorded."
  );
}
export function consentLabel(value?: string | null) {
  if (value === "DEFAULT") return "Enabled by default";
  return value === "ACCEPTED"
    ? "Accepted"
    : value === "DECLINED"
      ? "Declined"
      : value === "UNSET"
        ? "No choice recorded"
        : "Not recorded";
}
export function snapshot(groups: SourceGroup[]) {
  const sources = new Map<string, number>();
  const totals = {
    registered: 0,
    received: 0,
    failed: 0,
    pending: 0,
    skipped: 0,
    unrecorded: 0,
  };
  for (const g of groups) {
    const name = sourceSummary(g.consent, {
      utm_source: g.sourceLabel,
      utm_medium: g.mediumLabel,
      utm_campaign: g.campaignLabel,
      referrer: g.referrerLabel,
    }).group;
    sources.set(name, (sources.get(name) || 0) + Number(g.total));
    totals.registered += Number(g.total);
    for (const key of [
      "received",
      "failed",
      "pending",
      "skipped",
      "unrecorded",
    ] as const)
      totals[key] += Number(g[key] || 0);
  }
  return {
    totals,
    sources: [...sources]
      .map(([label, total]) => ({ label, total }))
      .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label)),
  };
}
export const measurementTone = (tone: string) =>
  (
    ({
      success: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      danger: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
      warning: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
      pending: "bg-primary/10 text-primary",
    }) as Record<string, string>
  )[tone] || "bg-secondary text-muted-foreground";
export function measurementDate(value?: Date | null) {
  return value
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Lagos",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value)) + " WAT"
    : "Not recorded";
}
