import { BarChart3, Radio, ArrowUpRight } from "lucide-react";
import { snapshot, type SourceGroup } from "@/lib/trainingMeasurement";
export default function TrainingSnapshot({
  groups,
  available,
  scope = "All time",
}: {
  groups: SourceGroup[];
  available: boolean;
  scope?: string;
}) {
  const { sources, totals } = snapshot(groups);
  return (
    <section
      className="grid gap-5 lg:grid-cols-[1.4fr_1fr]"
      aria-label="Registration measurement overview"
    >
      <div className="rounded-2xl bg-card p-5 sm:p-7">
        <div className="flex items-start gap-3">
          <BarChart3 className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div>
            <h2 className="text-lg font-semibold">
              Where registrations come from
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {scope} · saved sources, not conversions credited by Meta.
            </p>
          </div>
        </div>
        {!available ? (
          <p className="mt-5 text-sm text-muted-foreground">
            Source measurements are temporarily unavailable. Registration and
            email controls remain available.
          </p>
        ) : sources.length ? (
          <div className="mt-6 space-y-4">
            {sources.map((s) => (
              <div key={s.label}>
                <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">{s.label}</span>
                  <span className="shrink-0 tabular-nums">
                    <strong className="font-semibold">
                      {s.total.toLocaleString()}
                    </strong>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {new Intl.NumberFormat("en-NG", {
                        maximumFractionDigits: 1,
                      }).format((s.total / totals.registered) * 100)}
                      %
                    </span>
                  </span>
                </div>
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-secondary"
                  aria-hidden="true"
                >
                  <div
                    className={
                      "h-full rounded-full " +
                      ([
                        "Source not recorded",
                        "Optional tracking off",
                        "Direct or unlabelled",
                      ].includes(s.label)
                        ? "bg-muted-foreground/35"
                        : "bg-primary")
                    }
                    style={{ width: `${(s.total / totals.registered) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-5 text-sm text-muted-foreground">
            Sources will appear when people register.
          </p>
        )}
        {available && totals.unrecorded > 0 && (
          <p className="mt-5 text-xs leading-5 text-muted-foreground">
            {totals.unrecorded.toLocaleString()}{" "}
            {totals.unrecorded === 1
              ? "registration has"
              : "registrations have"}{" "}
            no detailed tracking record. Their sources are unknown.
          </p>
        )}
      </div>
      <div className="rounded-2xl bg-card p-5 sm:p-7">
        <div className="flex items-start gap-3">
          <Radio className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div>
            <h2 className="text-lg font-semibold">Meta event delivery</h2>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Server acknowledgment of registration events.
            </p>
          </div>
        </div>
        {available ? (
          <>
            <div className="mt-6 flex items-end justify-between gap-4">
              <div>
                <p className="text-4xl font-semibold tracking-tight tabular-nums">
                  {totals.received.toLocaleString()}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Received by Meta
                </p>
              </div>
              <ArrowUpRight
                className="h-8 w-8 text-primary/40"
                aria-hidden="true"
              />
            </div>
            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
              {[
                ["Delivery failed", totals.failed],
                ["Awaiting outcome", totals.pending],
                ["Not sent", totals.skipped],
                ["Not recorded", totals.unrecorded],
              ].map(([label, count]) => (
                <div key={String(label)}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 font-semibold tabular-nums">
                    {Number(count).toLocaleString()}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-5 text-xs leading-5 text-muted-foreground">
              A receipt confirms that Meta received an event. Check Ads Manager
              for conversions credited to your campaign. “Not recorded” does not
              mean an earlier event was never sent.
            </p>
          </>
        ) : (
          <p className="mt-5 text-sm text-muted-foreground">
            Delivery measurements are temporarily unavailable.
          </p>
        )}
      </div>
    </section>
  );
}
