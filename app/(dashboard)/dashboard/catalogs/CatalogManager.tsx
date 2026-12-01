"use client";
import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  ImageIcon,
  Loader2,
  LockKeyhole,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import CatalogueSearch from "@/components/catalogue/CatalogueSearch";
import styles from "./CatalogManager.module.css";

type Contact = { type: string; value: string; evidence?: string };
type Catalog = {
  id: string;
  version: number;
  slug: string;
  title: string;
  description: string;
  category: string;
  status: string;
  companyName: string;
  contactsJson: string;
  notes: string;
  pricingRate: string | number;
  pricingDate: string;
  qaApproved: boolean | number;
  pageCount: number;
  sourceFilename?: string;
  publicAsset?: string;
  coverAsset?: string;
  legacyCoverUrl?: string;
  updatedAt?: string;
};
const contactTypes = [
  "website",
  "email",
  "phone",
  "whatsapp",
  "wechat",
  "address",
  "other",
];
function contactsOf(value: string): Contact[] {
  try {
    const data = JSON.parse(value || "[]");
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
const blank: Catalog = {
  id: "",
  version: 0,
  slug: "",
  title: "",
  description: "",
  category: "",
  status: "DRAFT",
  companyName: "",
  contactsJson: "[]",
  notes: "",
  pricingRate: "",
  pricingDate: "",
  qaApproved: false,
  pageCount: 0,
};
const statusLabel = (status: string) =>
  ({ PUBLISHED: "Published", DRAFT: "Draft", ARCHIVED: "Archived" })[status] ||
  status;
const normalize = (r: Catalog): Catalog => ({
  ...r,
  pricingDate: r.pricingDate?.slice(0, 10) || "",
  qaApproved: Boolean(r.qaApproved),
});

export default function CatalogManager() {
  const [rows, setRows] = useState<Catalog[]>([]),
    [edit, setEdit] = useState<Catalog>(blank);
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState(""),
    [status, setStatus] = useState("ALL"),
    [category, setCategory] = useState("ALL");
  const [editing, setEditing] = useState(false),
    [section, setSection] = useState("details"),
    [baseline, setBaseline] = useState(JSON.stringify(blank));
  const dirty = JSON.stringify(edit) !== baseline;
  function selectRecord(record: Catalog) {
    const next = normalize(record);
    setEdit(next);
    setBaseline(JSON.stringify(next));
    setEditing(true);
    setSection("details");
    setMessage("");
  }
  function closeEditor() {
    if (dirty && !window.confirm("Discard unsaved catalog changes?")) return;
    setEditing(false);
    setMessage("");
  }
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function load(id?: string) {
    const r = await fetch("/api/catalogs", { cache: "no-store" });
    if (!r.ok)
      throw new Error("Could not load the catalog library. Please try again.");
    const data: Catalog[] = await r.json();
    setRows(data);
    setLoadError(false);
    if (id) {
      const record = data.find((x) => x.id === id);
      if (record) {
        const next = normalize(record);
        setEdit(next);
        setBaseline(JSON.stringify(next));
      }
    }
  }
  useEffect(() => {
    load()
      .catch((e) => {
        setMessage(e.message);
        setLoadError(true);
      })
      .finally(() => setLoading(false));
  }, []);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/catalogs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...edit,
          contacts: contactsOf(edit.contactsJson),
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Save failed.");
      await load(data.id);
      setMessage("Catalog saved successfully.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File, kind: string) {
    setBusy(true);
    setMessage("Uploading…");
    try {
      const endpoint = `/api/catalogs/${edit.id}/assets`;
      const sign = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sign",
          kind,
          bytes: file.size,
          extension: file.name.split(".").pop()?.toLowerCase(),
        }),
      });
      const signed = await sign.json();
      if (!sign.ok) throw new Error(signed.error);
      let offset = 0;
      for (const part of signed.parts || [{ ...signed, bytes: file.size }]) {
        const chunkSize = 6 * 1024 * 1024,
          uploadId = crypto.randomUUID();
        for (let start = 0; start < part.bytes; start += chunkSize) {
          const end = Math.min(start + chunkSize, part.bytes);
          const body = new FormData();
          body.append(
            "file",
            file.slice(offset + start, offset + end),
            file.name,
          );
          for (const key of [
            "public_id",
            "timestamp",
            "type",
            "overwrite",
            "signature",
          ])
            body.append(key, String(part[key]));
          body.append("api_key", signed.apiKey);
          const r = await fetch(
            `https://api.cloudinary.com/v1_1/${signed.cloudName}/raw/upload`,
            {
              method: "POST",
              headers: {
                "X-Unique-Upload-Id": uploadId,
                "Content-Range": `bytes ${start}-${end - 1}/${part.bytes}`,
              },
              body,
            },
          );
          if (!r.ok) throw new Error("File transfer failed. Retry the upload.");
        }
        offset += part.bytes;
      }
      const attach = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "attach",
          kind,
          publicId: signed.public_id,
          partCount: signed.parts?.length,
          version: signed.version,
          filename: file.name,
          pageCount: edit.pageCount,
        }),
      });
      const result = await attach.json();
      if (!attach.ok) throw new Error(result.error);
      await load(edit.id);
      setMessage("Uploaded privately. Catalog returned to draft for review.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }
  const contacts = contactsOf(edit.contactsJson);
  const categories = Array.from(
    new Set(rows.map((r) => r.category).filter(Boolean)),
  ).sort();
  const filtered = rows.filter(
    (r) =>
      (status === "ALL" || r.status === status) &&
      (category === "ALL" || r.category === category) &&
      `${r.title} ${r.category} ${r.companyName || ""}`
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  );
  const hasPdf = Boolean(edit.publicAsset),
    hasCover = Boolean(edit.coverAsset || edit.legacyCoverUrl);
  const updateContacts = (next: Contact[]) =>
    setEdit({ ...edit, contactsJson: JSON.stringify(next) });
  const field = (
    key:
      | "title"
      | "slug"
      | "category"
      | "description"
      | "pricingRate"
      | "pricingDate"
      | "companyName"
      | "notes"
      | "pageCount",
    label: string,
    multiline = false,
  ) => (
    <label className={styles.field}>
      {label}
      {multiline ? (
        <textarea
          rows={key === "description" ? 5 : 4}
          value={edit[key] ?? ""}
          onChange={(e) => setEdit({ ...edit, [key]: e.target.value })}
        />
      ) : (
        <input
          required={key === "title" || key === "slug"}
          type={
            key === "pricingDate"
              ? "date"
              : key === "pageCount" || key === "pricingRate"
                ? "number"
                : "text"
          }
          min={
            key === "pageCount"
              ? 1
              : key === "pricingRate"
                ? 0.000001
                : undefined
          }
          step={
            key === "pricingRate" ? "any" : key === "pageCount" ? 1 : undefined
          }
          value={edit[key] ?? ""}
          onChange={(e) =>
            setEdit({
              ...edit,
              [key]:
                key === "pageCount" ? Number(e.target.value) : e.target.value,
            })
          }
        />
      )}
    </label>
  );
  const badge = (s: string) => (
    <span className={styles.badge} data-status={s}>
      {s === "PUBLISHED" && <span className={styles.dot} />} {statusLabel(s)}
    </span>
  );
  return (
    <div className={styles.root}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>CONTENT / PRODUCT CATALOGS</p>
          <h1>Catalog library</h1>
          <p className={styles.subtitle}>
            Manage your Sure Imports editions and the suppliers behind them.
          </p>
        </div>
        <span className={styles.access}>
          <LockKeyhole size={14} /> Super admin only
        </span>
      </header>
      {message && (
        <div className={styles.message} role="status">
          {message}
        </div>
      )}
      {!editing ? (
        <>
          <div className={styles.stats}>
            {[
              ["All catalogs", rows.length, "ALL"],
              [
                "Published",
                rows.filter((r) => r.status === "PUBLISHED").length,
                "PUBLISHED",
              ],
              [
                "Drafts",
                rows.filter((r) => r.status === "DRAFT").length,
                "DRAFT",
              ],
              [
                "Archived",
                rows.filter((r) => r.status === "ARCHIVED").length,
                "ARCHIVED",
              ],
            ].map(([label, count, value]) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatus(String(value))}
                aria-pressed={status === value}
              >
                <span>{label}</span>
                <strong>{loading ? "—" : count}</strong>
              </button>
            ))}
          </div>
          <section className={styles.library} aria-label="Catalog library">
            <div className={styles.toolbar}>
              <CatalogueSearch
                label="Search catalogs"
                placeholder="Search catalogs or suppliers…"
                value={search}
                onChange={setSearch}
                onSubmit={(event) => event.preventDefault()}
              />
              <label className={styles.category}>
                <span className={styles.srOnly}>Filter category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="ALL">All categories</option>
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <button
                className={styles.primary}
                onClick={() => selectRecord({ ...blank })}
              >
                <Plus size={17} /> New catalog
              </button>
            </div>
            <div className={styles.listHeading}>
              <p>
                {loading
                  ? "Loading library…"
                  : `${filtered.length} catalog${filtered.length === 1 ? "" : "s"}`}
                {status !== "ALL" ? ` · ${statusLabel(status)}` : ""}
              </p>
              {(search || status !== "ALL" || category !== "ALL") && (
                <button
                  onClick={() => {
                    setSearch("");
                    setStatus("ALL");
                    setCategory("ALL");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
            {loading ? (
              <div className={styles.empty}>
                <Loader2 className={styles.spin} size={26} />
                <p>Loading your catalogs…</p>
              </div>
            ) : loadError ? (
              <div className={styles.empty}>
                <BookOpen size={30} />
                <h2>The library could not load</h2>
                <button
                  className={styles.secondary}
                  onClick={() => {
                    setLoading(true);
                    setMessage("");
                    load()
                      .catch((e) => setMessage(e.message))
                      .finally(() => setLoading(false));
                  }}
                >
                  Try again
                </button>
              </div>
            ) : !filtered.length ? (
              <div className={styles.empty}>
                <BookOpen size={30} />
                <h2>
                  {rows.length
                    ? "No matching catalogs"
                    : "Your catalog library starts here"}
                </h2>
                <p>
                  {rows.length
                    ? "Try another title, supplier or category."
                    : "Create a catalog, add your files and prepare it for publication."}
                </p>
              </div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Catalog</th>
                      <th>Supplier</th>
                      <th>Status</th>
                      <th>Files</th>
                      <th>
                        <span className={styles.srOnly}>Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <button
                            className={styles.catalogName}
                            onClick={() => selectRecord(row)}
                          >
                            <span className={styles.thumbnail}>
                              {row.coverAsset || row.legacyCoverUrl ? (
                                <img
                                  src={`/api/catalogs/${row.id}/download?kind=cover`}
                                  alt=""
                                  loading="lazy"
                                />
                              ) : (
                                <BookOpen size={23} />
                              )}
                            </span>
                            <span>
                              <strong>{row.title}</strong>
                              <small>
                                {row.category || "Uncategorized"}
                                {row.pageCount
                                  ? ` · ${row.pageCount} pages`
                                  : ""}
                              </small>
                            </span>
                          </button>
                        </td>
                        <td>
                          <span
                            className={
                              !row.companyName ? styles.muted : undefined
                            }
                          >
                            {row.companyName || "Details pending"}
                          </span>
                        </td>
                        <td>{badge(row.status)}</td>
                        <td>
                          <div className={styles.fileStatus}>
                            <span data-ready={Boolean(row.publicAsset)}>
                              PDF {row.publicAsset ? "✓" : "—"}
                            </span>
                            <span
                              data-ready={Boolean(
                                row.coverAsset || row.legacyCoverUrl,
                              )}
                            >
                              Cover{" "}
                              {row.coverAsset || row.legacyCoverUrl ? "✓" : "—"}
                            </span>
                          </div>
                        </td>
                        <td>
                          <button
                            className={styles.editButton}
                            onClick={() => selectRecord(row)}
                            aria-label={`Edit ${row.title}`}
                          >
                            Edit <ArrowUpRight size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        <form onSubmit={save} noValidate>
          <div className={styles.editorBar}>
            <button
              type="button"
              className={styles.back}
              disabled={busy}
              onClick={closeEditor}
            >
              <ArrowLeft size={17} /> Library
            </button>
            <span className={styles.unsaved}>
              {dirty
                ? "Unsaved changes"
                : edit.id
                  ? "All changes saved"
                  : "New draft"}
            </span>
            <button className={styles.primary} disabled={busy}>
              {busy ? (
                <Loader2 size={17} className={styles.spin} />
              ) : (
                <Save size={17} />
              )}{" "}
              {busy ? "Working…" : "Save changes"}
            </button>
          </div>
          <div className={styles.editorTitle}>
            <div>
              <p className={styles.eyebrow}>
                {edit.id ? "EDIT CATALOG" : "NEW CATALOG"}
              </p>
              <h2>{edit.title || "Untitled catalog"}</h2>
            </div>
            {badge(edit.status)}
          </div>
          <nav className={styles.tabs} aria-label="Catalog editor sections">
            {[
              ["details", "Customer edition", BookOpen],
              ["files", "Files & cover", FileText],
              ["supplier", "Private supplier", LockKeyhole],
            ].map(([key, label, Icon]) => {
              const TabIcon = Icon as typeof BookOpen;
              return (
                <button
                  key={String(key)}
                  type="button"
                  disabled={busy}
                  aria-current={section === key ? "page" : undefined}
                  onClick={() => setSection(String(key))}
                >
                  <TabIcon size={17} />
                  {String(label)}
                </button>
              );
            })}
          </nav>
          <fieldset disabled={busy} className={styles.editorFields}>
            <div hidden={section !== "details"} className={styles.editorGrid}>
              <section className={styles.panel}>
                <div className={styles.panelHeading}>
                  <h3>Customer edition</h3>
                  <p>The information customers see in the catalog library.</p>
                </div>
                {field("title", "Catalog title")}
                {field("description", "Description", true)}
                <div className={styles.twoColumns}>
                  {field("category", "Category")}
                  {field("slug", "Page URL slug")}
                </div>
                <p className={styles.hint}>
                  sureimports.com/supplier-intelligence/catalogs/
                  {edit.slug || "your-catalog"}
                </p>
              </section>
              <aside className={styles.panel}>
                <div className={styles.panelHeading}>
                  <h3>Publication</h3>
                  <p>Control whether this catalog is visible to customers.</p>
                </div>
                <label className={styles.field}>
                  Visibility
                  <select
                    value={edit.status}
                    onChange={(e) =>
                      setEdit({ ...edit, status: e.target.value })
                    }
                  >
                    <option value="DRAFT">Draft · hidden from customers</option>
                    <option value="PUBLISHED" disabled={!edit.id}>
                      Published · visible to customers
                    </option>
                    <option value="ARCHIVED">
                      Archived · hidden from customers
                    </option>
                  </select>
                </label>
                <div className={styles.checklist}>
                  <p>
                    <CheckCircle2 size={16} data-ready={hasPdf} /> Customer PDF{" "}
                    {hasPdf ? "attached" : "needed"}
                  </p>
                  <p>
                    <CheckCircle2 size={16} data-ready={hasCover} /> Cover image{" "}
                    {hasCover ? "attached" : "needed"}
                  </p>
                </div>
                <label className={styles.review}>
                  <input
                    type="checkbox"
                    checked={Boolean(edit.qaApproved)}
                    onChange={(e) =>
                      setEdit({ ...edit, qaApproved: e.target.checked })
                    }
                  />
                  <span>
                    I have reviewed the prices and removed supplier details,
                    contacts, QR codes, links and metadata from the customer PDF
                    and cover.
                  </span>
                </label>
                {edit.id && edit.status === "PUBLISHED" && (
                  <a
                    className={styles.textLink}
                    target="_blank"
                    rel="noreferrer"
                    href={`https://www.sureimports.com/supplier-intelligence/catalogs/${edit.slug}`}
                  >
                    View customer page <ArrowUpRight size={15} />
                  </a>
                )}
              </aside>
              <section className={styles.panel}>
                <div className={styles.panelHeading}>
                  <h3>Edition pricing</h3>
                  <p>
                    Supplier prices +20%, displayed in USD and RMB. Shipping and
                    clearing are excluded.
                  </p>
                </div>
                <div className={styles.twoColumns}>
                  {field("pricingRate", "RMB per USD")}
                  {field("pricingDate", "Pricing date")}
                </div>
              </section>
            </div>
            <section hidden={section !== "files"} className={styles.panel}>
              <div className={styles.panelHeading}>
                <h3>Documents & cover</h3>
                <p>
                  Keep the supplier original separate from the customer edition.
                  Replacing a file returns the catalog to draft for review.
                </p>
              </div>
              {!edit.id ? (
                <div className={styles.notice}>
                  Save this draft first to attach its files.
                </div>
              ) : (
                <>
                  {dirty && (
                    <div className={styles.notice}>
                      Save changes to catalog details before uploading. The page
                      count below is applied when you upload the customer PDF.
                    </div>
                  )}
                  <div className={styles.pageCount}>
                    {field("pageCount", "Customer PDF page count")}
                  </div>
                  <div className={styles.assetGrid}>
                    {["source", "public", "cover"].map((kind) => {
                      const attached =
                        kind === "source"
                          ? edit.sourceFilename
                          : kind === "public"
                            ? edit.publicAsset
                            : edit.coverAsset || edit.legacyCoverUrl;
                      return (
                        <div className={styles.asset} key={kind}>
                          {kind === "cover" && attached ? (
                            <img
                              className={styles.coverPreview}
                              alt="Current catalog cover"
                              src={`/api/catalogs/${edit.id}/download?kind=cover`}
                            />
                          ) : (
                            <span className={styles.assetIcon}>
                              {kind === "cover" ? (
                                <ImageIcon size={26} />
                              ) : (
                                <FileText size={26} />
                              )}
                            </span>
                          )}
                          <h4>
                            {kind === "source"
                              ? "Supplier original"
                              : kind === "public"
                                ? "Customer PDF"
                                : "Catalog cover"}
                          </h4>
                          <p>
                            {kind === "source"
                              ? "Private · super admin only"
                              : kind === "public"
                                ? "Sure Imports edition · PDF"
                                : "Sure Imports artwork · PNG"}
                          </p>
                          <span className={styles.filename}>
                            {kind === "source" && attached
                              ? edit.sourceFilename
                              : attached
                                ? "File attached"
                                : "No file attached"}
                          </span>
                          <label className={styles.upload}>
                            <Upload size={15} />
                            {attached ? "Replace file" : "Choose file"}
                            <input
                              aria-label={`Upload ${kind}`}
                              type="file"
                              disabled={
                                busy ||
                                JSON.stringify({ ...edit, pageCount: 0 }) !==
                                  JSON.stringify({
                                    ...JSON.parse(baseline),
                                    pageCount: 0,
                                  })
                              }
                              accept={
                                kind === "source"
                                  ? ".pdf,.xlsx,.xls,.jpg,.jpeg,.png"
                                  : kind === "cover"
                                    ? ".png"
                                    : ".pdf"
                              }
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) upload(f, kind);
                                e.target.value = "";
                              }}
                            />
                          </label>
                          {attached && (
                            <a
                              className={styles.textLink}
                              href={`/api/catalogs/${edit.id}/download?kind=${kind}`}
                            >
                              <Download size={14} /> Download saved file
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
            <section hidden={section !== "supplier"} className={styles.panel}>
              <div className={styles.panelHeading}>
                <h3>Private supplier record</h3>
                <p>
                  <LockKeyhole size={14} /> Only super administrators can view
                  these details. They are never included in the public library.
                </p>
              </div>
              {!edit.companyName && (
                <div className={styles.notice}>
                  Supplier details are pending. Add them here whenever they
                  become available.
                </div>
              )}
              {field("companyName", "Company name")}
              <div className={styles.contactHeading}>
                <h4>Contact information</h4>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() =>
                    updateContacts([
                      ...contacts,
                      { type: "website", value: "", evidence: "" },
                    ])
                  }
                >
                  <Plus size={15} /> Add contact
                </button>
              </div>
              {!contacts.length && (
                <p className={styles.hint}>
                  No contacts added. Save a website, email, phone number, WeChat
                  or address.
                </p>
              )}
              {contacts.map((contact, index) => (
                <div key={index} className={styles.contact}>
                  <div className={styles.contactType}>
                    <label className={styles.field}>
                      Type
                      <select
                        value={contact.type}
                        onChange={(e) =>
                          updateContacts(
                            contacts.map((c, i) =>
                              i === index ? { ...c, type: e.target.value } : c,
                            ),
                          )
                        }
                      >
                        {contactTypes.map((type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className={styles.remove}
                      aria-label={`Remove contact ${index + 1}`}
                      onClick={() =>
                        updateContacts(contacts.filter((_, i) => i !== index))
                      }
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                  <label className={styles.field}>
                    Contact details
                    <textarea
                      required
                      rows={2}
                      value={contact.value}
                      onChange={(e) =>
                        updateContacts(
                          contacts.map((c, i) =>
                            i === index ? { ...c, value: e.target.value } : c,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className={styles.field}>
                    Source or page reference
                    <input
                      value={contact.evidence || ""}
                      placeholder="e.g. supplier catalog, page 2"
                      onChange={(e) =>
                        updateContacts(
                          contacts.map((c, i) =>
                            i === index
                              ? { ...c, evidence: e.target.value }
                              : c,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
              ))}
              {field("notes", "Private notes", true)}
            </section>
          </fieldset>
        </form>
      )}
    </div>
  );
}
