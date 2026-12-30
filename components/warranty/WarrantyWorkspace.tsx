"use client";

import { DisclosureSummary } from '@/components/ui/disclosure';
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import FezWarrantyPanel from "./FezWarrantyPanel";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  FileText,
  Loader2,
  Plus,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  stages,
  transitions,
  terminal,
  type Fault,
  type QuoteLine,
  type Stage,
} from "@/lib/warranty/policy";
import "./warranty.css";
type Summary = {
  id: string;
  reference: string;
  stage: Stage;
  productName: string;
  kind: string;
  updatedAt: string;
  nextUpdateAt: string | null;
  customerEmail?: string;
  eligibility: string;
  assignedTo?: string | null;
};
type Staff = {
  pidUser: string;
  userFirstname: string | null;
  userLastname: string | null;
};
type Purchase = {
  salePidStore: string;
  productName: string;
  quantity: number;
  kind: "phone" | "laptop";
  status: string;
};
type Quote = {
  id: string;
  version: number;
  costLines: QuoteLine[];
  totalMinor: number;
  status: string;
  paidAt: string | null;
};
type Detail = {
  claim: Summary & {
    fault: Fault;
    revision: number;
    submittedAt: string | null;
    outcome: string | null;
    remedy: string | null;
  };
  entitlement: {
    productName: string;
    kind: string;
    serial: string;
    conditionSnapshot: string | null;
    warrantyMonths: number | null;
    deliveredAt: string | null;
    verifiedAt: string | null;
    replacementSerial: string | null;
    salePidStore: string | null;
  };
  events: Array<{
    id: number;
    actorKind: string;
    kind: string;
    stage: Stage;
    body: string;
    internal?: boolean;
    createdAt: string;
  }>;
  quotes: Quote[];
  shipments: Array<{
    id: string;
    leg: string;
    carrier: string;
    trackingReference: string;
    trackingUrl: string | null;
    status: string;
    evidence: string;
  }>;
  files: Array<{
    id: string;
    name: string;
    bytes: number;
    resourceType: string;
  }>;
  notifications: Array<{ status: string; count: number }>;
  canEdit: boolean;
  canFinance: boolean;
};
const date = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleDateString("en-NG", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Needs verification";
const money = (minor: number) =>
  "₦" + (minor / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 });
const button = "si-button si-button-default si-button-outline";
const primary = "si-button si-button-default si-button-primary";
const emptyFault: Fault = {
  kind: "phone",
  productName: "",
  purchaseReference: "",
  serial: "",
  fault: "",
  faultDate: "",
  troubleshooting: "",
  contactPhone: "",
  address: "",
  batteryRisk: false,
};
const phases = [
  ["SUBMITTED", "REVIEW", "INFORMATION"],
  ["APPROVED", "COSTS", "PICKUP"],
  ["COLLECTED", "INSPECTION"],
  ["CHINA_OUTBOUND", "CHINA_RECEIVED", "REPAIR"],
  ["NIGERIA_RETURN", "QUALITY_CHECK", "REDELIVERY"],
  ["RESOLVED"],
];
const phaseNames = [
  "Review",
  "Collection",
  "Assessment",
  "Repair / replacement",
  "Return",
  "Resolved",
];
function nextAction(stage: Stage, admin: boolean) {
  const messages: Partial<Record<Stage, string>> = {
    DRAFT: "Complete the fault report and submit it when you are ready.",
    SUBMITTED:
      "Our team will verify your purchase and review the fault report.",
    REVIEW:
      "Your case is being reviewed. We will update this timeline with the next step.",
    INFORMATION:
      "Please reply below with the information requested by our team.",
    APPROVED:
      "Your return is approved. Wait for confirmed collection instructions before sending the device.",
    COSTS:
      "Review the latest itemised costs below. Any customer charge needs your approval.",
    PICKUP:
      "Follow the confirmed pickup instructions and keep the tracking reference.",
    COLLECTED: "Your device is returning to Sure Imports for assessment.",
    INSPECTION:
      "Our team is checking the received device and the reported fault.",
    CHINA_OUTBOUND:
      "Your device is on its way to China. Shipment updates appear below.",
    CHINA_RECEIVED: "Your device has arrived in China for assessment.",
    REPAIR:
      "Repair or replacement is in progress. We will record confirmed progress here.",
    NIGERIA_RETURN: "Your device is returning to Nigeria.",
    QUALITY_CHECK:
      "We are checking the repaired or replacement device before redelivery.",
    REDELIVERY:
      "Your device is on its way to you. Check the recorded delivery details.",
    RESOLVED:
      "Review the resolution below. Reply if the reported issue remains unresolved.",
    DECLINED:
      "Review the decision and its reason. You can reply with further evidence for review.",
    CANCELLED:
      "This claim is cancelled. Contact our team if you need to reopen it.",
  };
  return admin
    ? "Record the next verified action, supporting evidence and a customer update."
    : messages[stage];
}
async function api(path: string, body?: unknown) {
  const response = await fetch(path, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await response.json();
  if (!response.ok)
    throw Error(data.error || "Unable to complete this request.");
  return data;
}
function Fields({ children }: { children: React.ReactNode }) {
  return <div className="wc-fields">{children}</div>;
}
function TextField({
  label,
  name,
  type = "text",
  required = false,
  defaultValue = "",
  placeholder = "",
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  defaultValue?: string;
  placeholder?: string;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        placeholder={placeholder}
      />
    </label>
  );
}
function Note({ label = "Update / supporting evidence" }: { label?: string }) {
  return (
    <label>
      {label}
      <textarea
        name="note"
        required
        minLength={10}
        rows={3}
        placeholder="Record what has been confirmed and what happens next."
      />
    </label>
  );
}
function amount(value: FormDataEntryValue | null) {
  const s = String(value || "");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s))
    throw Error("Enter an amount with up to two decimal places.");
  const [whole, part = ""] = s.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}
export default function WarrantyWorkspace({
  admin = false,
}: {
  admin?: boolean;
}) {
  const base = "/api/warranty";
  const [claims, setClaims] = useState<Summary[]>([]),
    [selected, setSelected] = useState(""),
    [detail, setDetail] = useState<Detail | null>(null),
    [creating, setCreating] = useState(false),
    [purchases, setPurchases] = useState<Purchase[]>([]),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("ALL"),
    [dirty, setDirty] = useState(false),
    [staff, setStaff] = useState<Staff[]>([]),
    [canEdit, setCanEdit] = useState(!admin),
    [sendingEnabled, setSendingEnabled] = useState(false),
    [fezEnabled, setFezEnabled] = useState(false),
    [videoEnabled, setVideoEnabled] = useState(false);
  const selectedRef = useRef("");
  async function loadList() {
    const data = await api(base + "/claims");
    setClaims(data.claims);
    setCanEdit(data.canEdit);
    setStaff(data.staff || []);
    setSendingEnabled(data.notificationsEnabled);
    setFezEnabled(data.fezEnabled);
    setVideoEnabled(data.videoEnabled);
  }
  async function loadCase(id: string) {
    const data = await api(base + "/claims/" + id);
    if (selectedRef.current === id) setDetail(data);
  }
  useEffect(() => {
    void loadList()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    if (!admin)
      void api(base + "/purchases")
        .then((d) => setPurchases(d.purchases))
        .catch(() => {});
    const id = new URLSearchParams(window.location.search).get("claim");
    if (id) {
      selectedRef.current = id;
      setSelected(id);
    }
  }, []);
  useEffect(() => {
    if (selected) {
      setDetail(null);
      void loadCase(selected).catch((e) => setError(e.message));
    }
  }, [selected]);
  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  function navigate(id = "", create = false, alreadySaved = false) {
    if (
      dirty &&
      !alreadySaved &&
      !window.confirm("Discard these unsaved warranty details?")
    )
      return;
    setDirty(false);
    setError("");
    setNotice("");
    setCreating(create);
    setSelected(id);
    selectedRef.current = id;
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("claim", id);
    else url.searchParams.delete("claim");
    window.history.replaceState(null, "", url);
  }
  async function perform(body: Record<string, unknown>) {
    if (!detail) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(base + "/claims/" + selected, {
        ...body,
        revision: detail.claim.revision,
      });
      setDirty(false);
      await Promise.all([loadCase(selected), loadList()]);
      setNotice("Case updated.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function create(form: HTMLFormElement) {
    setBusy(true);
    setError("");
    try {
      const data = new FormData(form),
        sale = purchases.find((p) => p.salePidStore === data.get("sale"));
      const f = {
        ...emptyFault,
        kind: sale?.kind || data.get("kind"),
        productName: sale?.productName || data.get("productName"),
        purchaseReference: sale?.salePidStore || data.get("purchaseReference"),
      };
      const result = await api(base + "/claims", {
        requestKey: crypto.randomUUID(),
        salePidStore: sale?.salePidStore || null,
        unitIndex: Number(data.get("unitIndex") || 1),
        fault: f,
      });
      setDirty(false);
      navigate(result.id, false, true);
      await loadList();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File) {
    if (file.size > 3 * 1024 * 1024) {
      setError("Choose a photo or PDF up to 3 MB.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${base}/claims/${selected}/evidence`, {
        method: "POST",
        headers: { "x-file-name": encodeURIComponent(file.name) },
        body: file,
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      await loadCase(selected);
      setNotice("Evidence added privately.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function uploadVideo(file: File) {
    if (
      file.size > 50 * 1024 * 1024 ||
      !["video/mp4", "video/webm", "video/quicktime"].includes(file.type)
    ) {
      setError("Choose an MP4, WebM or MOV video up to 50 MB and 60 seconds.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const ticket = await api(`${base}/claims/${selected}/video`, {
        action: "prepare",
      });
      const data = new FormData();
      data.set("file", file);
      data.set("api_key", ticket.apiKey);
      data.set("signature", ticket.signature);
      Object.entries(ticket.params).forEach(([key, value]) =>
        data.set(key, String(value)),
      );
      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${ticket.cloudName}/video/upload`,
        { method: "POST", body: data },
      );
      if (!response.ok)
        throw Error(
          "Video upload failed. Your claim is saved; contact our team if the upload cannot be retried.",
        );
      await api(`${base}/claims/${selected}/video`, {
        action: "complete",
        fileId: ticket.fileId,
      });
      await loadCase(selected);
      setNotice("Private fault video added.");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const visible = claims.filter(
    (c) =>
      (filter === "ALL" ||
        (filter === "OPEN" ? !terminal(c.stage) : c.stage === filter)) &&
      `${c.reference} ${c.productName} ${c.customerEmail || ""}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="wc-workspace" aria-busy={busy || loading}>
      <header className="wc-page-heading">
        <div>
          <p className="wc-eyebrow">
            {admin ? "Store management" : "Sure Imports care"}
          </p>
          <h1>
            <ShieldCheck aria-hidden size={26} />
            {admin ? "Warranty claims" : "Your warranty claims"}
          </h1>
          <p>
            {admin
              ? "Review retail phone and laptop claims, manage returns and keep customers informed."
              : "Report a fault with your retail phone or laptop and follow every step of your claim."}
          </p>
        </div>
        {!selected && !creating && !admin && (
          <button
            className={primary}
            disabled={busy || loading}
            onClick={() => navigate("", true)}
          >
            <Plus size={17} />
            New claim
          </button>
        )}
      </header>
      {admin && !sendingEnabled && (
        <div data-si-notice="info">
          Local review: customer emails and automatic courier bookings are
          inactive. Recorded shipments are staff-managed.
        </div>
      )}
      {error && (
        <div data-si-notice="error" role="alert">
          {error}{" "}
          <button
            className={button}
            disabled={busy}
            onClick={() => {
              setError("");
              void (selected ? loadCase(selected) : loadList()).catch((e) =>
                setError(e.message),
              );
            }}
          >
            Reload
          </button>
        </div>
      )}
      {notice && (
        <div data-si-notice="success" role="status">
          {notice}
        </div>
      )}
      {loading ? (
        <div className="wc-empty" role="status">
          <Loader2 className="animate-spin" />
          Loading warranty workspace…
        </div>
      ) : creating ? (
        <NewClaim
          busy={busy}
          purchases={purchases}
          onBack={() => navigate()}
          onCreate={create}
          onDirty={() => setDirty(true)}
        />
      ) : selected ? (
        <>
          <button className={button} disabled={busy} onClick={() => navigate()}>
            <ArrowLeft size={16} />
            All claims
          </button>
          {!detail ? (
            <p role="status">Loading claim details…</p>
          ) : (
            <div onChangeCapture={() => setDirty(true)}>
              <div className="wc-case-heading" data-si-card="">
                <div>
                  <span className="wc-badge">{stages[detail.claim.stage]}</span>
                  <h2>{detail.entitlement.productName}</h2>
                  <p className="wc-reference">{detail.claim.reference}</p>
                </div>
                <div>
                  <p className="wc-small">Next update</p>
                  <strong>
                    {detail.claim.nextUpdateAt
                      ? date(detail.claim.nextUpdateAt)
                      : "Our team will confirm"}
                  </strong>
                </div>
              </div>
              <div className="wc-progress" aria-label="Claim progress">
                {phaseNames.map((name, index) => {
                  const active = phases.findIndex((p) =>
                    p.includes(detail.claim.stage),
                  );
                  return (
                    <div
                      key={name}
                      data-active={index === active}
                      data-complete={index < active}
                    >
                      <span>
                        {index < active ? <Check size={14} /> : index + 1}
                      </span>
                      {name}
                    </div>
                  );
                })}
              </div>
              <div className="wc-next" role="status">
                <strong>
                  {admin ? "Next staff action" : "What happens next"}
                </strong>
                <p>{nextAction(detail.claim.stage, admin)}</p>
              </div>
              <div className="wc-detail-grid">
                <div className="wc-stack">
                  {detail.claim.stage === "DRAFT" && !admin ? (
                    <FaultEditor
                      key={detail.claim.id + ":" + detail.claim.revision}
                      fault={detail.claim.fault}
                      busy={busy}
                      onSave={(fault) => perform({ action: "draft", fault })}
                      onSubmit={() =>
                        perform({ action: "submit", termsAcknowledged: true })
                      }
                      onCancel={() => perform({ action: "cancel" })}
                    />
                  ) : (
                    <section data-si-card="" className="wc-card">
                      <h3>Reported fault</h3>
                      <p className="wc-copy">{detail.claim.fault.fault}</p>
                      <dl className="wc-facts">
                        <div>
                          <dt>Started</dt>
                          <dd>{date(detail.claim.fault.faultDate)}</dd>
                        </div>
                        <div>
                          <dt>Troubleshooting</dt>
                          <dd>
                            {detail.claim.fault.troubleshooting ||
                              "None recorded"}
                          </dd>
                        </div>
                      </dl>
                      {detail.claim.fault.batteryRisk && (
                        <div data-si-notice="warning">
                          Battery safety concern reported. Wait for staff and
                          carrier handling instructions before sending the
                          device.
                        </div>
                      )}
                    </section>
                  )}
                  <section data-si-card="" className="wc-card">
                    <h3>Evidence</h3>
                    <p className="wc-small">
                      Private photos and invoice PDFs · up to 3 MB each, 12
                      files per claim. Keep passwords, OTPs and unrelated
                      personal information out of uploads.
                    </p>
                    <ul className="wc-file-list">
                      {detail.files.map((f) => (
                        <li key={f.id}>
                          <FileText size={17} />
                          <a
                            href={`${base}/claims/${selected}/evidence/${f.id}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {f.name}
                          </a>
                          <span>{Math.ceil(f.bytes / 1024)} KB</span>
                        </li>
                      ))}
                    </ul>
                    {!detail.files.length && (
                      <p className="wc-small">
                        No evidence added yet. You can submit a claim without a
                        fault video.
                      </p>
                    )}
                    {detail.canEdit && !terminal(detail.claim.stage) && (
                      <label className="wc-upload">
                        <Upload size={17} />
                        Add photo or invoice
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          disabled={busy}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void upload(file);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    )}
                    {detail.canEdit &&
                      videoEnabled &&
                      !terminal(detail.claim.stage) &&
                      !detail.files.some(
                        (file) => file.resourceType === "video",
                      ) && (
                        <label className="wc-upload">
                          Optional fault video · 60 seconds / 50 MB maximum
                          <input
                            type="file"
                            accept="video/mp4,video/webm,video/quicktime"
                            disabled={busy}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (file) void uploadVideo(file);
                              event.target.value = "";
                            }}
                          />
                        </label>
                      )}
                  </section>
                  {!!detail.quotes.length && (
                    <CostQuotes
                      quotes={detail.quotes}
                      customer={!admin}
                      busy={busy}
                      onAccept={(quoteId) =>
                        perform({ action: "accept", quoteId, accepted: true })
                      }
                    />
                  )}
                  {!!detail.shipments.length && (
                    <section data-si-card="" className="wc-card">
                      <h3>Shipments</h3>
                      {detail.shipments.map((s) => (
                        <article key={s.id} className="wc-shipment">
                          <strong>{s.leg.replaceAll("_", " ")}</strong>
                          <p>
                            {s.carrier} · {s.trackingReference}
                          </p>
                          <span className="wc-badge">
                            {s.status.replaceAll("_", " ")}
                          </span>
                          <p className="wc-copy wc-small">{s.evidence}</p>
                          {s.trackingUrl && (
                            <a
                              href={s.trackingUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Track shipment ↗
                            </a>
                          )}
                        </article>
                      ))}
                    </section>
                  )}
                  {detail.claim.outcome && (
                    <section data-si-card="" className="wc-card">
                      <h3>
                        {terminal(detail.claim.stage)
                          ? "Resolution"
                          : "Previous resolution"}
                      </h3>
                      <p className="wc-copy">{detail.claim.outcome}</p>
                    </section>
                  )}
                  {detail.claim.stage !== "DRAFT" && (
                    <section data-si-card="" className="wc-card">
                      <h3>Case timeline</h3>
                      <ol className="wc-timeline">
                        {detail.events.map((event) => (
                          <li key={event.id}>
                            <div>
                              <strong>
                                {event.internal
                                  ? "Private staff note"
                                  : event.actorKind === "CUSTOMER"
                                    ? "Customer update"
                                    : event.stage
                                      ? stages[event.stage]
                                      : "Case update"}
                              </strong>
                              <time>
                                {new Date(event.createdAt).toLocaleString(
                                  "en-NG",
                                )}
                              </time>
                            </div>
                            <p className="wc-copy">{event.body}</p>
                          </li>
                        ))}
                      </ol>
                      <form
                        className="wc-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const form = event.currentTarget;
                          const data = new FormData(form);
                          void perform({
                            action:
                              data.get("internal") === "on" ? "note" : "reply",
                            note: data.get("note"),
                          });
                        }}
                      >
                        <Note
                          label={
                            admin ? "Message to customer" : "Reply to the team"
                          }
                        />
                        {admin && (
                          <label className="wc-check">
                            <input type="checkbox" name="internal" />
                            Private staff note
                          </label>
                        )}
                        <button
                          disabled={busy || !detail.canEdit}
                          className={primary}
                        >
                          Send update
                        </button>
                      </form>
                    </section>
                  )}
                </div>
                <aside className="wc-stack">
                  <section data-si-card="" className="wc-card">
                    <h3>Purchase &amp; coverage</h3>
                    <span className="wc-badge">
                      {detail.entitlement.verifiedAt
                        ? "Purchase verified"
                        : "Needs verification"}
                    </span>
                    <dl className="wc-facts">
                      <div>
                        <dt>Purchase reference</dt>
                        <dd>{detail.claim.fault.purchaseReference}</dd>
                      </div>
                      <div>
                        <dt>Device</dt>
                        <dd>
                          {detail.entitlement.kind === "phone"
                            ? "Retail phone"
                            : "Retail laptop"}
                        </dd>
                      </div>
                      <div>
                        <dt>Warranty</dt>
                        <dd>
                          {detail.entitlement.warrantyMonths
                            ? `${detail.entitlement.warrantyMonths} months`
                            : "Terms need verification"}
                        </dd>
                      </div>
                      <div>
                        <dt>Delivered</dt>
                        <dd>{date(detail.entitlement.deliveredAt)}</dd>
                      </div>
                      <div>
                        <dt>Serial / IMEI</dt>
                        <dd>
                          {detail.entitlement.serial ||
                            detail.claim.fault.serial ||
                            "Not yet provided"}
                        </dd>
                      </div>
                      {detail.entitlement.replacementSerial && (
                        <div>
                          <dt>Replacement serial</dt>
                          <dd>{detail.entitlement.replacementSerial}</dd>
                        </div>
                      )}
                    </dl>
                    <p className="wc-small">
                      Coverage is assessed against the terms of this purchase. A
                      claim is not an automatic approval.
                    </p>
                  </section>
                  <section data-si-card="" className="wc-card">
                    <h3>Return contact</h3>
                    <p>
                      {detail.claim.fault.contactPhone || "Not yet provided"}
                    </p>
                    <p className="wc-copy">
                      {detail.claim.fault.address || "Address not yet provided"}
                    </p>
                    <p className="wc-small">
                      Confirm collection instructions before sending your
                      device. Eligible devices may be repaired or replaced in
                      China; any customer-paid shipping or applicable fees
                      require agreement.
                    </p>
                  </section>
                  {admin && fezEnabled && (
                    <section data-si-card="" className="wc-card">
                      <FezWarrantyPanel
                        claimId={detail.claim.id}
                        stage={detail.claim.stage}
                        canEdit={detail.canEdit}
                        revision={detail.claim.revision}
                        onRefresh={async () => {
                          await Promise.all([loadCase(selected), loadList()]);
                        }}
                      />
                    </section>
                  )}
                  {admin && (
                    <AdminActions
                      key={detail.claim.id + ":" + detail.claim.revision}
                      detail={detail}
                      staff={staff}
                      busy={busy}
                      onAction={perform}
                    />
                  )}
                  {!admin &&
                    ["SUBMITTED", "INFORMATION"].includes(
                      detail.claim.stage,
                    ) && (
                      <button
                        className={button}
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm("Cancel this warranty claim?"))
                            void perform({ action: "cancel" });
                        }}
                      >
                        Cancel claim
                      </button>
                    )}
                </aside>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="wc-filters" data-si-card="">
            <label>
              Find a claim
              <AdminSearchInput
                showAction={false}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  admin
                    ? "Device, reference or customer"
                    : "Device or reference"
                }
              />
            </label>
            <label>
              Status
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="ALL">All claims</option>
                <option value="OPEN">Open claims</option>
                {Object.entries(stages)
                  .filter(([key]) => !admin || key !== "DRAFT")
                  .map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <p role="status">
              {visible.length} {visible.length === 1 ? "claim" : "claims"}
            </p>
          </div>
          {!visible.length ? (
            <div className="wc-empty" data-si-card="">
              <ShieldCheck size={38} />
              <h2>
                {claims.length
                  ? "No matching claims"
                  : "Care for your next chapter"}
              </h2>
              <p>
                {admin
                  ? "Customer claims will appear here for review."
                  : "Your retail phone and laptop warranty cases will appear here. Have your order reference or invoice ready."}
              </p>
              {!admin && (
                <button className={primary} onClick={() => navigate("", true)}>
                  Start a claim
                </button>
              )}
            </div>
          ) : (
            <div className="wc-claim-grid">
              {visible.map((c) => (
                <button
                  key={c.id}
                  className="wc-claim-card"
                  data-si-card=""
                  onClick={() => navigate(c.id)}
                >
                  <span className="wc-badge">{stages[c.stage]}</span>
                  <h2>{c.productName}</h2>
                  <p>{c.reference}</p>
                  {admin && (
                    <p>{c.customerEmail || "Account email unavailable"}</p>
                  )}
                  <div>
                    <span>Updated {date(c.updatedAt)}</span>
                    <strong>Open claim →</strong>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <footer className="wc-footer">
        <Link href="https://www.sureimports.com/contact-us#contact-options">
          Contact our team
        </Link>
        <span>Retail phones and laptops</span>
        {admin && !canEdit && <span>View-only access</span>}
      </footer>
    </section>
  );
}
function NewClaim({
  busy,
  purchases,
  onBack,
  onCreate,
  onDirty,
}: {
  busy: boolean;
  purchases: Purchase[];
  onBack: () => void;
  onCreate: (form: HTMLFormElement) => Promise<void>;
  onDirty: () => void;
}) {
  const [sale, setSale] = useState("");
  const chosen = purchases.find((p) => p.salePidStore === sale);
  return (
    <div className="wc-new">
      <button className={button} onClick={onBack} disabled={busy}>
        <ArrowLeft size={16} />
        All claims
      </button>
      <form
        data-si-card=""
        className="wc-card wc-form"
        onChange={onDirty}
        onSubmit={(event) => {
          event.preventDefault();
          void onCreate(event.currentTarget);
        }}
      >
        <div>
          <h2>Choose your device</h2>
          <p>
            Start with the purchase. You can save the fault report as a draft
            and return to it.
          </p>
        </div>
        <label>
          Purchase
          <select
            name="sale"
            value={sale}
            onChange={(e) => setSale(e.target.value)}
          >
            <option value="">Use an invoice or older purchase</option>
            {purchases.map((p) => (
              <option key={p.salePidStore} value={p.salePidStore}>
                {p.productName} · {p.salePidStore}
              </option>
            ))}
          </select>
        </label>
        {chosen ? (
          <>
            <p className="wc-small">
              {chosen.productName} · {chosen.quantity}{" "}
              {chosen.quantity === 1 ? "device" : "devices"} purchased. A
              separate claim is used for each device.
            </p>
            <label>
              Device number
              <input
                name="unitIndex"
                type="number"
                min={1}
                max={chosen.quantity}
                defaultValue={1}
                required
              />
            </label>
          </>
        ) : (
          <>
            <Fields>
              <label>
                Device type
                <select name="kind">
                  <option value="phone">Retail phone</option>
                  <option value="laptop">Retail laptop</option>
                </select>
              </label>
              <TextField label="Product / model" name="productName" required />
            </Fields>
            <TextField
              label="Sure Imports order or invoice reference"
              name="purchaseReference"
              required
            />
            <p className="wc-small">
              Our team will verify your retail phone or laptop purchase. Contact
              us for help with other products.
            </p>
          </>
        )}
        <div data-si-notice="info">
          Returns require approval. Do not send your device until the team
          confirms the return instructions.
        </div>
        <button className={primary} disabled={busy}>
          {busy ? "Creating draft…" : "Continue to fault report"}
        </button>
      </form>
    </div>
  );
}
function FaultEditor({
  fault,
  busy,
  onSave,
  onSubmit,
  onCancel,
}: {
  fault: Fault;
  busy: boolean;
  onSave: (fault: Fault) => Promise<void>;
  onSubmit: () => Promise<void>;
  onCancel: () => Promise<void>;
}) {
  const [value, setValue] = useState(fault),
    [agreed, setAgreed] = useState(false);
  const changed = JSON.stringify(value) !== JSON.stringify(fault);
  const update = (key: keyof Fault, v: string | boolean) =>
    setValue({ ...value, [key]: v });
  return (
    <form
      data-si-card=""
      className="wc-card wc-form"
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit();
      }}
    >
      <h3>Tell us what happened</h3>
      <Fields>
        <label>
          Serial / IMEI · if available
          <input
            value={value.serial}
            onChange={(e) => update("serial", e.target.value)}
          />
        </label>
        <label>
          When did the fault start?
          <input
            type="date"
            value={value.faultDate}
            required
            onChange={(e) => update("faultDate", e.target.value)}
          />
        </label>
      </Fields>
      <label>
        Fault description
        <textarea
          rows={5}
          minLength={15}
          required
          value={value.fault}
          onChange={(e) => update("fault", e.target.value)}
          placeholder="Explain the symptoms, when they occur and how they affect the device."
        />
      </label>
      <label>
        Troubleshooting tried
        <textarea
          rows={3}
          value={value.troubleshooting}
          onChange={(e) => update("troubleshooting", e.target.value)}
        />
      </label>
      <Fields>
        <label>
          Contact number
          <input
            type="tel"
            required
            value={value.contactPhone}
            onChange={(e) => update("contactPhone", e.target.value)}
          />
        </label>
        <label>
          Collection address
          <textarea
            rows={3}
            required
            minLength={10}
            value={value.address}
            onChange={(e) => update("address", e.target.value)}
          />
        </label>
      </Fields>
      <label className="wc-check">
        <input
          type="checkbox"
          checked={value.batteryRisk}
          onChange={(e) => update("batteryRisk", e.target.checked)}
        />
        The battery is swollen, overheating or otherwise unsafe.
      </label>
      <div className="wc-notice">
        <p>
          Eligible returns may go to China for repair or replacement. Any
          customer-paid shipping or applicable fees will be itemised for
          approval. Do not send the device until instructions are confirmed.
        </p>
        <label className="wc-check">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
          I have read these return instructions.
        </label>
      </div>
      {changed && (
        <p className="wc-small" role="status">
          Save your draft before submitting.
        </p>
      )}
      <div className="wc-actions">
        <button
          type="button"
          className={button}
          disabled={busy || !changed}
          onClick={() => void onSave(value)}
        >
          Save draft
        </button>
        <button className={primary} disabled={busy || changed || !agreed}>
          Submit claim
        </button>
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => {
            if (window.confirm("Cancel this draft?")) void onCancel();
          }}
        >
          Cancel draft
        </button>
      </div>
    </form>
  );
}
function CostQuotes({
  quotes,
  customer,
  busy,
  onAccept,
}: {
  quotes: Quote[];
  customer: boolean;
  busy: boolean;
  onAccept: (id: string) => Promise<void>;
}) {
  const [accepted, setAccepted] = useState(false);
  return (
    <section data-si-card="" className="wc-card">
      <h3>Itemised costs</h3>
      {quotes.map((q, index) => (
        <article className="wc-quote" key={q.id}>
          <div className="wc-row">
            <strong>Quote {q.version}</strong>
            <span className="wc-badge">
              {q.status === "ACCEPTED" && q.paidAt
                ? "Payment verified"
                : q.status.toLowerCase()}
            </span>
          </div>
          {q.costLines.map((line, i) => (
            <div className="wc-cost-line" key={i}>
              <div>
                <strong>{line.label}</strong>
                <small>
                  {line.payer === "CUSTOMER"
                    ? "Customer pays"
                    : "Sure Imports pays"}
                </small>
              </div>
              <span>{money(line.amountMinor)}</span>
            </div>
          ))}
          <div className="wc-row">
            <strong>Your total</strong>
            <strong>{money(q.totalMinor)}</strong>
          </div>
          {index === 0 && customer && q.status === "PENDING" && (
            <>
              <label className="wc-check">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                />
                I accept this itemised quote.
              </label>
              <button
                className={primary}
                disabled={busy || !accepted}
                onClick={() => void onAccept(q.id)}
              >
                Accept quote
              </button>
            </>
          )}
          {index === 0 &&
            q.status === "ACCEPTED" &&
            !q.paidAt &&
            q.totalMinor > 0 && (
              <p className="wc-small">
                The team will confirm payment instructions and verify receipt
                before arranging collection.
              </p>
            )}
        </article>
      ))}
    </section>
  );
}
function AdminActions({
  detail,
  staff,
  busy,
  onAction,
}: {
  detail: Detail;
  staff: Staff[];
  busy: boolean;
  onAction: (body: Record<string, unknown>) => Promise<void>;
}) {
  const c = detail.claim,
    e = detail.entitlement;
  const submit =
    (action: string, convert?: (data: FormData) => Record<string, unknown>) =>
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      try {
        const values = Object.fromEntries(data.entries());
        void onAction({ action, ...values, ...convert?.(data) });
      } catch (error) {
        window.alert((error as Error).message);
      }
    };
  return (
    <section data-si-card="" className="wc-card wc-admin-actions">
      <h3>Manage this claim</h3>
      <p className="wc-small">
        Record confirmed actions. Operational stages do not change the original
        order or extend its warranty.
      </p>
      <fieldset disabled={busy || !detail.canEdit}>
        <details open={!e.verifiedAt}>
          <DisclosureSummary>Verify purchase &amp; coverage</DisclosureSummary>
          <form
            className="wc-form"
            onSubmit={submit("verify", (data) => ({
              months: Number(data.get("months")),
              invoiceVerified: data.get("invoiceVerified") === "on",
            }))}
          >
            <label>
              Warranty sold with this purchase
              <select
                name="months"
                required
                defaultValue={e.warrantyMonths || ""}
              >
                <option value="" disabled>
                  Verify the sold warranty
                </option>
                {[3, 6, 12, 24, 36].map((n) => (
                  <option key={n} value={n}>
                    {n} months
                  </option>
                ))}
              </select>
            </label>
            <TextField
              name="deliveredAt"
              label="Verified delivery date"
              type="date"
              required
              defaultValue={e.deliveredAt?.slice(0, 10) || ""}
            />
            <TextField
              name="serial"
              label="Verified serial / IMEI"
              required
              defaultValue={e.serial}
            />
            <label>
              Evidence of purchase, terms and delivery
              <textarea name="evidence" required minLength={25} rows={4} />
            </label>
            {!e.salePidStore && (
              <label className="wc-check">
                <input type="checkbox" name="invoiceVerified" required />I
                verified this is a Sure Imports retail phone or laptop invoice.
              </label>
            )}
            <button className={button}>Save verification</button>
          </form>
        </details>
        <details>
          <DisclosureSummary>Eligibility decision</DisclosureSummary>
          <form
            className="wc-form"
            onSubmit={submit("eligibility", (data) => ({
              override: data.get("override") === "on",
            }))}
          >
            <label>
              Decision
              <select name="decision">
                <option value="ELIGIBLE">Eligible</option>
                <option value="NOT_ELIGIBLE">Not eligible</option>
              </select>
            </label>
            <Note label="Decision and customer-facing reason" />
            <label className="wc-check">
              <input name="override" type="checkbox" />
              Authorise exceptional coverage outside the verified dates
            </label>
            <label>
              Exceptional coverage reason
              <textarea name="overrideReason" rows={3} />
            </label>
            <button className={button}>Record decision</button>
          </form>
        </details>
        <details>
          <DisclosureSummary>Update stage</DisclosureSummary>
          <form
            className="wc-form"
            onSubmit={submit("stage", (data) => ({
              noFees: data.get("noFees") === "on",
              identityConfirmed: data.get("identityConfirmed") === "on",
            }))}
          >
            <label>
              Next stage
              <select name="stage" required defaultValue="">
                <option value="" disabled>
                  Choose the next stage
                </option>
                {transitions[c.stage]
                  .filter((s) => s !== "COSTS")
                  .map((s) => (
                    <option key={s} value={s}>
                      {stages[s]}
                    </option>
                  ))}
              </select>
            </label>
            <Note label="Verified progress / evidence" />
            <label className="wc-check">
              <input type="checkbox" name="noFees" />
              No customer fees are due where no quote exists
            </label>
            <label className="wc-check">
              <input type="checkbox" name="identityConfirmed" />
              Received device identity and condition have been checked
            </label>
            <label>
              Remedy · for repair stage
              <select
                name="remedy"
                defaultValue={detail.claim.remedy || "REPAIR"}
              >
                <option value="REPAIR">Repair</option>
                <option value="REPLACEMENT">Replacement</option>
              </select>
            </label>
            <TextField
              label="Replacement serial · for quality check"
              name="replacementSerial"
            />
            <label>
              Resolution outcome · required when resolving
              <textarea name="outcome" rows={3} />
            </label>
            <button className={primary}>Save stage update</button>
          </form>
        </details>
        <details>
          <DisclosureSummary>Record shipment / tracking</DisclosureSummary>
          <form
            className="wc-form"
            onSubmit={submit("shipment", (data) => ({
              noFees: data.get("noFees") === "on",
            }))}
          >
            <label>
              Shipment leg
              <select name="leg">
                {[
                  "PICKUP",
                  "CHINA_OUTBOUND",
                  "NIGERIA_RETURN",
                  "REDELIVERY",
                ].map((v) => (
                  <option key={v} value={v}>
                    {v.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              name="carrier"
              label="Carrier"
              required
              placeholder="Fez Delivery or international carrier"
            />
            <TextField
              name="reference"
              label="Booked shipment / tracking reference"
              required
            />
            <TextField
              name="url"
              label="HTTPS tracking link · optional"
              type="url"
            />
            <label>
              Confirmed shipment status
              <select name="status">
                {[
                  "SCHEDULED",
                  "COLLECTED",
                  "IN_TRANSIT",
                  "DELIVERED",
                  "FAILED",
                  "CANCELLED",
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <Note label="Booking / tracking evidence and instructions" />
            <label className="wc-check">
              <input name="noFees" type="checkbox" />
              No customer fees are due where no quote exists
            </label>
            {c.fault.batteryRisk && (
              <TextField
                name="carrierClearance"
                label="Carrier clearance for battery handling"
                required
              />
            )}
            <button className={button}>Record shipment</button>
            <p className="wc-small">
              This records an existing booking; it does not book or pay a
              courier.
            </p>
          </form>
        </details>
        <details>
          <DisclosureSummary>Assignment &amp; next update</DisclosureSummary>
          <form className="wc-form" onSubmit={submit("assign")}>
            <label>
              Assigned team member
              <select name="assignedTo" defaultValue={c.assignedTo || ""}>
                <option value="">Unassigned</option>
                {staff.map((person) => (
                  <option key={person.pidUser} value={person.pidUser}>
                    {[person.userFirstname, person.userLastname]
                      .filter(Boolean)
                      .join(" ") || person.pidUser}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              name="nextUpdateAt"
              label="Next customer update"
              type="date"
              defaultValue={c.nextUpdateAt?.slice(0, 10) || ""}
            />
            <button className={button}>Save assignment</button>
          </form>
        </details>
      </fieldset>
      {detail.canFinance && (
        <FinanceActions
          detail={detail}
          busy={busy || !detail.canEdit}
          onAction={onAction}
        />
      )}
      {!detail.canEdit && (
        <p className="wc-small">You have view-only access.</p>
      )}
      <details>
        <DisclosureSummary>Notification delivery</DisclosureSummary>
        <p className="wc-small">
          Updates are queued independently from case changes.
        </p>
        {detail.notifications.map((n) => (
          <p key={n.status}>
            {n.status}: {n.count}
          </p>
        ))}
      </details>
    </section>
  );
}
function FinanceActions({
  detail,
  busy,
  onAction,
}: {
  detail: Detail;
  busy: boolean;
  onAction: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [lines, setLines] = useState([
    { label: "Nigerian pickup", amount: "", payer: "CUSTOMER" },
  ]);
  return (
    <fieldset disabled={busy}>
      <details>
        <DisclosureSummary>Itemised cost quote</DisclosureSummary>
        <form
          className="wc-form"
          onSubmit={(event) => {
            event.preventDefault();
            try {
              const costLines = lines.map((l) => ({
                label: l.label,
                payer: l.payer,
                amountMinor: amount(l.amount),
              }));
              void onAction({ action: "quote", lines: costLines });
            } catch (e) {
              window.alert((e as Error).message);
            }
          }}
        >
          {lines.map((line, i) => (
            <div className="wc-cost-editor" key={i}>
              <label>
                Cost description
                <input
                  required
                  value={line.label}
                  onChange={(event) =>
                    setLines(
                      lines.map((l, j) =>
                        i === j ? { ...l, label: event.target.value } : l,
                      ),
                    )
                  }
                />
              </label>
              <label>
                Amount · NGN
                <input
                  required
                  inputMode="decimal"
                  value={line.amount}
                  onChange={(event) =>
                    setLines(
                      lines.map((l, j) =>
                        i === j ? { ...l, amount: event.target.value } : l,
                      ),
                    )
                  }
                />
              </label>
              <label>
                Who pays?
                <select
                  value={line.payer}
                  onChange={(event) =>
                    setLines(
                      lines.map((l, j) =>
                        i === j ? { ...l, payer: event.target.value } : l,
                      ),
                    )
                  }
                >
                  <option value="CUSTOMER">Customer</option>
                  <option value="SURE_IMPORTS">Sure Imports</option>
                </select>
              </label>
              {lines.length > 1 && (
                <button
                  type="button"
                  className={button}
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}
                >
                  Remove line
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className={button}
            disabled={lines.length >= 12}
            onClick={() =>
              setLines([...lines, { label: "", amount: "", payer: "CUSTOMER" }])
            }
          >
            <Plus size={15} />
            Add cost
          </button>
          <button className={primary}>Issue quote for customer approval</button>
        </form>
      </details>
      {!!detail.quotes.length && (
        <>
          <details>
            <DisclosureSummary>Verify received payment</DisclosureSummary>
            <form
              className="wc-form"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                try {
                  void onAction({
                    action: "payment",
                    reference: data.get("reference"),
                    amountMinor: amount(data.get("amount")),
                    note: data.get("note"),
                  });
                } catch (e) {
                  window.alert((e as Error).message);
                }
              }}
            >
              <TextField
                label="Unique bank/provider reference"
                name="reference"
                required
              />
              <TextField label="Amount received · NGN" name="amount" required />
              <Note label="Bank/payment evidence verified" />
              <button className={button}>Confirm payment received</button>
            </form>
          </details>
          <details>
            <DisclosureSummary>Waive unpaid customer fees</DisclosureSummary>
            <form
              className="wc-form"
              onSubmit={(event) => {
                event.preventDefault();
                void onAction({
                  action: "waive",
                  note: new FormData(event.currentTarget).get("note"),
                });
              }}
            >
              <Note label="Reason for waiver" />
              <button className={button}>Record fee waiver</button>
            </form>
          </details>
        </>
      )}
    </fieldset>
  );
}
