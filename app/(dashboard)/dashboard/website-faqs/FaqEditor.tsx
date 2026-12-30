"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  ChevronDown,
  Plus,
  Eye,
  Save,
  Send,
  Trash2,
  MessageCircle,
  ExternalLink,
} from "lucide-react";
import { adminButtons as buttons } from "@/lib/ui/admin-buttons";
import type { FaqDocument, FaqItem } from "@/lib/faqs/policy";
import {
  faqCount,
  matchesFaq,
  defaultFaqSeo,
  publicFaqDocument,
} from "@/lib/faqs/policy";
import { AdminSearchInput } from "@/components/search/AdminSearchInput";
import styles from "./FaqEditor.module.css";
type Snapshot = {
  draft: FaqDocument;
  published: FaqDocument | null;
  revision: number;
  publishedAt: string | null;
  canEdit: boolean;
};
const newId = () => "faq-" + crypto.randomUUID();
function move<T>(items: T[], from: number, offset: number) {
  const copy = [...items],
    to = from + offset;
  if (to < 0 || to >= copy.length) return copy;
  [copy[from], copy[to]] = [copy[to], copy[from]];
  return copy;
}
export default function FaqEditor() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [document, setDocument] = useState<FaqDocument | null>(null),
    [selected, setSelected] = useState(""),
    [query, setQuery] = useState(""),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [conflict, setConflict] = useState(false);
  const initialised = useRef(false);
  async function load() {
    setError("");
    const response = await fetch("/api/website-faqs", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw Error(data.message);
    setSnapshot(data);
    setDocument(structuredClone(data.draft));
    setSelected((previous) =>
      data.draft.sections.some((s: { id: string }) => s.id === previous)
        ? previous
        : data.draft.sections[0]?.id || "",
    );
    setDirty(false);
    setConflict(false);
  }
  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;
    void load().catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function edit(fn: (copy: FaqDocument) => void) {
    if (!document || !snapshot?.canEdit || busy) return;
    const next = structuredClone(document);
    fn(next);
    setDocument(next);
    setDirty(true);
    setMessage("");
  }
  async function save(action: "save" | "publish") {
    if (!snapshot || !document) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/website-faqs", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, revision: snapshot.revision, document }),
      });
      const data = await response.json();
      if (!response.ok) {
        setConflict(response.status === 409);
        throw Error(data.message);
      }
      setSnapshot({ ...data, canEdit: snapshot.canEdit });
      setDocument(structuredClone(data.draft));
      setDirty(false);
      setConflict(false);
      setMessage(data.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save FAQs.");
    } finally {
      setBusy(false);
    }
  }
  const section = document?.sections.find((section) => section.id === selected),
    sectionIndex =
      document?.sections.findIndex((section) => section.id === selected) ?? -1;
  function updateItem(index: number, patch: Partial<FaqItem>) {
    edit((doc) =>
      Object.assign(doc.sections[sectionIndex].items[index], patch),
    );
  }
  const needsPublish =
    document &&
    snapshot &&
    JSON.stringify(publicFaqDocument(document)) !==
      JSON.stringify(snapshot.published);
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>
            <MessageCircle size={15} /> WEBSITE CONTENT
          </span>
          <h1>Website FAQs</h1>
          <p>Keep the answers customers rely on clear, useful and current.</p>
        </div>
        <a
          className={buttons.outline}
          href={
            process.env.NODE_ENV === "development"
              ? "http://localhost:3024/faqs"
              : "https://www.sureimports.com/faqs"
          }
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink size={16} className="mr-2" /> View public page
        </a>
      </header>
      {error && (
        <div className={styles.error} role="alert">
          {error}
          {conflict && (
            <button
              className={buttons.outline}
              onClick={() => {
                if (
                  !dirty ||
                  window.confirm(
                    "Reload the latest saved FAQs? Your unsaved edits will be discarded.",
                  )
                )
                  void load().catch((e) => setError(e.message));
              }}
            >
              Load latest saved content
            </button>
          )}
        </div>
      )}
      {message && (
        <div className={styles.success} role="status">
          {message}
        </div>
      )}
      {!document || !snapshot ? (
        <div className={styles.panel}>
          {error ? (
            <button
              className={buttons.outline}
              onClick={() => void load().catch((e) => setError(e.message))}
            >
              Try again
            </button>
          ) : (
            "Loading FAQ content…"
          )}
        </div>
      ) : (
        <>
          <div className={styles.publishBar}>
            <div>
              <span className={dirty ? styles.unsaved : styles.saved}>
                {dirty ? "Unsaved edits" : "Draft saved"}
              </span>
              <p>
                {faqCount(document)} visible answers ·{" "}
                {document.sections.length} groups
                {snapshot.publishedAt
                  ? ` · Published ${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(snapshot.publishedAt))} WAT`
                  : " · Not yet published"}
              </p>
            </div>
            <div className={styles.actions}>
              <button
                className={buttons.outline}
                disabled={busy || !snapshot.canEdit || !dirty}
                onClick={() => save("save")}
              >
                <Save size={16} className="mr-2" />
                Save draft
              </button>
              <button
                className={buttons.primary}
                disabled={busy || !snapshot.canEdit || !needsPublish}
                onClick={() => save("publish")}
              >
                <Send size={16} className="mr-2" />
                {busy ? "Saving…" : "Publish answers"}
              </button>
            </div>
          </div>
          <p className={styles.publishNote}>
            {snapshot.canEdit
              ? "Draft changes stay private until published. Publish answers saves and publishes your current edits; hidden questions stay off the public page."
              : "You have view access. Ask a super admin for Website FAQs edit access to make changes."}
          </p>
          <fieldset
            disabled={!snapshot.canEdit || busy}
            className={styles.heroFields}
          >
            <label>
              Public page headline
              <input
                maxLength={120}
                value={document.title}
                onChange={(e) =>
                  edit((doc) => {
                    doc.title = e.target.value;
                  })
                }
              />
            </label>
            <label>
              Public page introduction
              <textarea
                maxLength={500}
                rows={2}
                value={document.intro}
                onChange={(e) =>
                  edit((doc) => {
                    doc.intro = e.target.value;
                  })
                }
              />
            </label>
          </fieldset>
          <details className={styles.seoSettings}>
            <summary>
              Search &amp; social preview{" "}
              <span>Page title and description</span>
            </summary>
            <fieldset
              disabled={!snapshot.canEdit || busy}
              className={styles.heroFields}
            >
              <label>
                Search result title
                <input
                  maxLength={80}
                  value={document.seo?.title || defaultFaqSeo.title}
                  onChange={(e) =>
                    edit((doc) => {
                      doc.seo = {
                        ...defaultFaqSeo,
                        ...doc.seo,
                        title: e.target.value,
                      };
                    })
                  }
                />
                <span className={styles.count}>
                  Use a specific title. Include Sure Imports once.
                </span>
              </label>
              <label>
                Search description
                <textarea
                  rows={3}
                  maxLength={200}
                  value={document.seo?.description || defaultFaqSeo.description}
                  onChange={(e) =>
                    edit((doc) => {
                      doc.seo = {
                        ...defaultFaqSeo,
                        ...doc.seo,
                        description: e.target.value,
                      };
                    })
                  }
                />
                <span className={styles.count}>
                  Published with your answers. Also used for the share preview.
                </span>
              </label>
            </fieldset>
          </details>
          <div className={styles.workspace}>
            <aside className={styles.sidebar}>
              <div className={styles.sidebarTitle}>
                <h2>Answer groups</h2>
                <button
                  className={buttons.icon}
                  title="Add a group"
                  aria-label="Add a group"
                  disabled={!snapshot.canEdit || busy}
                  onClick={() => {
                    const id = newId();
                    edit((doc) => {
                      doc.sections.push({
                        id,
                        title: "New group",
                        description: "",
                        items: [],
                      });
                    });
                    setSelected(id);
                  }}
                >
                  <Plus size={17} />
                </button>
              </div>
              <nav aria-label="Edit FAQ groups">
                {document.sections.map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    className={selected === group.id ? styles.activeGroup : ""}
                    onClick={() => {
                      setSelected(group.id);
                      setQuery("");
                    }}
                    aria-current={selected === group.id ? "true" : undefined}
                  >
                    <span>{group.title}</span>
                    <small>{group.items.length}</small>
                  </button>
                ))}
              </nav>
            </aside>
            {section && (
              <section
                className={styles.content}
                aria-label="Selected FAQ group"
              >
                <fieldset
                  disabled={!snapshot.canEdit || busy}
                  className={styles.groupFields}
                >
                  <div className={styles.groupTop}>
                    <span className={styles.eyebrow}>
                      GROUP {sectionIndex + 1}
                    </span>
                    <div className={styles.actions}>
                      <button
                        className={buttons.icon}
                        aria-label="Move group up"
                        disabled={sectionIndex === 0}
                        onClick={() =>
                          edit((doc) => {
                            doc.sections = move(doc.sections, sectionIndex, -1);
                          })
                        }
                      >
                        <ArrowUp size={15} />
                      </button>
                      <button
                        className={buttons.icon}
                        aria-label="Move group down"
                        disabled={sectionIndex === document.sections.length - 1}
                        onClick={() =>
                          edit((doc) => {
                            doc.sections = move(doc.sections, sectionIndex, 1);
                          })
                        }
                      >
                        <ArrowDown size={15} />
                      </button>
                      {section.items.length === 0 && (
                        <button
                          className={buttons.icon}
                          aria-label="Remove empty group"
                          onClick={() => {
                            edit((doc) => {
                              doc.sections.splice(sectionIndex, 1);
                            });
                            setSelected(
                              document.sections.find((s) => s.id !== selected)
                                ?.id || "",
                            );
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                  <label>
                    Group title
                    <input
                      value={section.title}
                      maxLength={100}
                      onChange={(e) =>
                        edit((doc) => {
                          doc.sections[sectionIndex].title = e.target.value;
                        })
                      }
                    />
                  </label>
                  <label>
                    Short introduction
                    <input
                      value={section.description}
                      maxLength={300}
                      onChange={(e) =>
                        edit((doc) => {
                          doc.sections[sectionIndex].description =
                            e.target.value;
                        })
                      }
                    />
                  </label>
                </fieldset>
                <div className={styles.questionToolbar}>
                  <div>
                    <h2>Questions & answers</h2>
                    <p>
                      Select a question to edit its answer and helpful links.
                    </p>
                  </div>
                  <button
                    className={buttons.outline}
                    disabled={!snapshot.canEdit || busy}
                    onClick={() =>
                      edit((doc) => {
                        doc.sections[sectionIndex].items.push({
                          id: newId(),
                          question: "",
                          answer: "",
                          enabled: false,
                          links: [],
                        });
                      })
                    }
                  >
                    <Plus size={16} className="mr-2" />
                    Add question
                  </button>
                </div>
                <div className={styles.search}>
                  <AdminSearchInput
                    aria-label="Search this FAQ group"
                    placeholder="Find a question in this group"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <div className={styles.questionList}>
                  {section.items.map(
                    (item, index) =>
                      matchesFaq(item, query) && (
                        <details
                          key={item.id}
                          className={styles.question}
                          open={query.trim() ? true : undefined}
                        >
                          <summary>
                            <span className={styles.questionNumber}>
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            <strong>
                              {item.question || "Untitled question"}
                            </strong>
                            <span
                              className={
                                item.enabled
                                  ? styles.visibleBadge
                                  : styles.hiddenBadge
                              }
                            >
                              {item.enabled ? "Visible" : "Hidden"}
                            </span>
                            <ChevronDown
                              size={16}
                              className={styles.chevron}
                              aria-hidden="true"
                            />
                          </summary>
                          <fieldset
                            disabled={!snapshot.canEdit || busy}
                            className={styles.questionBody}
                          >
                            <div className={styles.itemActions}>
                              <label className={styles.checkbox}>
                                <input
                                  type="checkbox"
                                  checked={item.enabled}
                                  onChange={(e) =>
                                    updateItem(index, {
                                      enabled: e.target.checked,
                                    })
                                  }
                                />
                                <Eye size={15} />
                                Show this answer when published
                              </label>
                              <div className={styles.actions}>
                                <button
                                  className={buttons.icon}
                                  aria-label={`Move question ${index + 1} up`}
                                  disabled={index === 0}
                                  onClick={() =>
                                    edit((doc) => {
                                      doc.sections[sectionIndex].items = move(
                                        section.items,
                                        index,
                                        -1,
                                      );
                                    })
                                  }
                                >
                                  <ArrowUp size={15} />
                                </button>
                                <button
                                  className={buttons.icon}
                                  aria-label={`Move question ${index + 1} down`}
                                  disabled={index === section.items.length - 1}
                                  onClick={() =>
                                    edit((doc) => {
                                      doc.sections[sectionIndex].items = move(
                                        section.items,
                                        index,
                                        1,
                                      );
                                    })
                                  }
                                >
                                  <ArrowDown size={15} />
                                </button>
                                <button
                                  className={buttons.icon}
                                  aria-label={`Remove question ${index + 1}`}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        "Remove this question from the draft? The public page changes only when you publish.",
                                      )
                                    )
                                      edit((doc) => {
                                        doc.sections[sectionIndex].items.splice(
                                          index,
                                          1,
                                        );
                                      });
                                  }}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            </div>
                            <label>
                              Question
                              <input
                                value={item.question}
                                maxLength={240}
                                onChange={(e) =>
                                  updateItem(index, {
                                    question: e.target.value,
                                  })
                                }
                              />
                            </label>
                            <label>
                              Answer
                              <textarea
                                rows={7}
                                value={item.answer}
                                maxLength={4000}
                                onChange={(e) =>
                                  updateItem(index, { answer: e.target.value })
                                }
                              />
                              <span className={styles.count}>
                                {item.answer.length.toLocaleString()} / 4,000
                              </span>
                              <small>
                                Use {'{{procurementMinimumOrderNgn}}'} for the Nigeria order minimum or {'{{purchasingFeePercent}}'} for the standard purchasing fee from Service Charges, or {'{{rmbRateStatement}}'} for the current RMB-to-naira rate from Exchange Rates. The public answer displays the current formatted amount or percentage automatically.
                              </small>
                            </label>
                            <div className={styles.related}>
                              <div className={styles.relatedTitle}>
                                <h3>Helpful links</h3>
                                <button
                                  className={buttons.compact}
                                  disabled={item.links.length >= 3}
                                  onClick={() =>
                                    updateItem(index, {
                                      links: [
                                        ...item.links,
                                        { label: "", href: "/" },
                                      ],
                                    })
                                  }
                                >
                                  <Plus size={14} className="mr-1" />
                                  Add link
                                </button>
                              </div>
                              {item.links.map((link, linkIndex) => (
                                <div className={styles.linkRow} key={linkIndex}>
                                  <label>
                                    Link text
                                    <input
                                      maxLength={90}
                                      value={link.label}
                                      onChange={(e) =>
                                        updateItem(index, {
                                          links: item.links.map((l, i) =>
                                            i === linkIndex
                                              ? { ...l, label: e.target.value }
                                              : l,
                                          ),
                                        })
                                      }
                                    />
                                  </label>
                                  <label>
                                    Page link
                                    <input
                                      maxLength={500}
                                      value={link.href}
                                      placeholder="/shipping-rate"
                                      onChange={(e) =>
                                        updateItem(index, {
                                          links: item.links.map((l, i) =>
                                            i === linkIndex
                                              ? { ...l, href: e.target.value }
                                              : l,
                                          ),
                                        })
                                      }
                                    />
                                  </label>
                                  <button
                                    className={buttons.icon}
                                    aria-label={`Remove related link ${linkIndex + 1}`}
                                    onClick={() =>
                                      updateItem(index, {
                                        links: item.links.filter(
                                          (_, i) => i !== linkIndex,
                                        ),
                                      })
                                    }
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </fieldset>
                        </details>
                      ),
                  )}
                </div>
                {!section.items.length && (
                  <div className={styles.panel}>
                    Add the first question for this group. Empty groups stay off
                    the public page.
                  </div>
                )}
                {section.items.length > 0 &&
                  !section.items.some((item) => matchesFaq(item, query)) && (
                    <div className={styles.panel}>
                      No questions match that search.
                    </div>
                  )}
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
