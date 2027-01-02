"use client";

import { useWarehouseConfirmation } from "@/components/warehouse/useWarehouseConfirmation";
import { usesDeviceFlatFee } from "@/lib/procurement/deviceShipping";
import {
  goodsCategories,
  isShippingPlanAllowed,
} from "@/lib/procurement/shippingEligibility";
import { FormEvent, useEffect, useState, useRef } from "react";
import {
  ChevronDown,
  Handshake,
  Loader2,
  MessageCircle,
  PackagePlus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { buildWhatsAppUrl, normalizeWhatsAppNumber } from "@/lib/whatsapp";

type Product = { pidProduct: string; productName: string | null };
type Order = {
  destinationCountry: string | null;
  pidOrder: string;
  orderName: string | null;
  orderCategory: string | null;
  shippingAddress: string | null;
  products: Product[];
};
type Country = {
  pidCountry: string;
  countryName: string | null;
  shippingPlans: Array<{
    pidShippingPlan: string;
    shippingPlanName: string | null;
  }>;
};
type Case = {
  pidCase: string;
  supportNote: string | null;
  expiresAt: string;
  assignedAdminPidUser: string | null;
  assignedAdminName: string | null;
  canCreateOrder: boolean;
  canMergeOrders: boolean;
  user: {
    userFirstname: string | null;
    userLastname: string | null;
    userEmail: string;
    userPhone: string | number | null;
    phone: string | number | null;
    userCountry: string | null;
    country: string | null;
  };
  orders: Order[];
};

export default function ProcurementAssistancePanel() {
  const { user } = useAuth();
  const { confirm, confirmationDialog } = useWarehouseConfirmation();
  const acting = useRef(false);
  const [items, setItems] = useState<Case[]>([]),
    [open, setOpen] = useState(""),
    [busy, setBusy] = useState("");
  const [productTypes, setProductTypes] = useState<Record<string, string>>({});
  const [createCountry, setCreateCountry] = useState("");
  const [createCategory, setCreateCategory] = useState("Other Goods");
  const [createPlan, setCreatePlan] = useState("");
  const [countries, setCountries] = useState<Country[]>([]);
  const load = async () => {
    const response = await fetch("/api/procurement/assistance", {
      cache: "no-store",
    });
    if (response.ok) setItems(await response.json());
  };
  useEffect(() => {
    void load();
    fetch("/api/get-data/countries-shippingplan")
      .then((response) => (response.ok ? response.json() : []))
      .then(setCountries);
    const id = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(id);
  }, []);
  const act = async (
    pidCase: string,
    payload: Record<string, unknown>,
    success: string,
  ) => {
    if (acting.current) return false;
    acting.current = true;
    try {
      const titles: Record<string, string> = {
        claim: "Claim this assistance request?",
        release: "Complete assistance and release access?",
        createOrder: "Create this customer order?",
        updateOrder: "Save these order details?",
        addProduct: "Add this product to the customer’s order?",
        merge: "Merge these customer orders?",
      };
      if (
        !(await confirm({
          title:
            titles[String(payload.action)] || "Save this assistance update?",
          description: success,
          confirmLabel: "Confirm and continue",
          details: [
            { label: "Request", value: pidCase },
            ...(typeof payload.productName === "string"
              ? [{ label: "Product", value: payload.productName }]
              : []),
            ...(typeof payload.orderName === "string"
              ? [{ label: "Order", value: payload.orderName }]
              : []),
          ],
        }))
      )
        return false;
      setBusy(`${pidCase}-${payload.action}`);
      const response = await fetch(`/api/procurement/assistance/${pidCase}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || "Action failed.");
      toast.success(success);
      await load();
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to save assistance update.",
      );
      return false;
    } finally {
      acting.current = false;
      setBusy("");
    }
  };
  const submitOrder = (
    event: FormEvent<HTMLFormElement>,
    item: Case,
    order: Order,
  ) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void act(
      item.pidCase,
      {
        action: "updateOrder",
        pidOrder: order.pidOrder,
        orderName: data.get("orderName"),
        orderCategory: data.get("orderCategory"),
        shippingAddress: data.get("shippingAddress"),
      },
      "Order updated within the customer’s authorization.",
    );
  };
  const submitProduct = (
    event: FormEvent<HTMLFormElement>,
    item: Case,
    order: Order,
  ) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    void act(
      item.pidCase,
      { action: "addProduct", pidOrder: order.pidOrder, ...data },
      "Product added to the customer’s draft.",
    ).then((saved) => {
      if (saved) form.reset();
    });
  };
  const submitCreateOrder = (event: FormEvent<HTMLFormElement>, item: Case) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    void act(
      item.pidCase,
      { action: "createOrder", ...data },
      "A saved order was created for the customer.",
    ).then((saved) => {
      if (saved) form.reset();
    });
  };
  if (!items.length) return null;
  return (
    <section className="procurement-assistance-panel rounded-xl border border-border bg-card shadow-soft">
      {confirmationDialog}
      <div className="flex flex-col gap-3 border-b border-border p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-primary">
            Customer-authorized access
          </p>
          <h2 className="mt-1 text-xl font-bold text-foreground">
            Order assistance requests
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Every change is scope-checked and recorded. Access expires
            automatically.
          </p>
        </div>
        <button
          onClick={() => void load()}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>
      <div className="divide-y divide-border">
        {items.map((item) => {
          const claimedByMe = item.assignedAdminPidUser === user?.pidUser;
          const name =
            [item.user.userFirstname, item.user.userLastname]
              .filter(Boolean)
              .join(" ") || item.user.userEmail;
          const rawPhone = item.user.userPhone || item.user.phone;
          const phone = normalizeWhatsAppNumber(
            rawPhone,
            item.user.userCountry || item.user.country || "",
          );
          return (
            <article key={item.pidCase} className="p-4 sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <button
                  onClick={() =>
                    setOpen(open === item.pidCase ? "" : item.pidCase)
                  }
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className="rounded-xl bg-primary/10 p-3 text-primary">
                    <Handshake className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <b className="block truncate text-foreground">{name}</b>
                    <span className="block truncate text-sm text-muted-foreground">
                      {item.orders.length} authorized order(s) · expires{" "}
                      {new Date(item.expiresAt).toLocaleDateString("en-GB")}
                    </span>
                  </span>
                  <ChevronDown
                    className={`ml-auto h-5 w-5 transition ${open === item.pidCase ? "rotate-180" : ""}`}
                  />
                </button>
                <div className="flex flex-wrap gap-2">
                  {phone && (
                    <a
                      href={buildWhatsAppUrl(
                        phone.digits,
                        `Hello ${name}, this is Sure Imports regarding your order assistance request.`,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-emerald-500/30 px-4 text-sm font-bold text-emerald-700 dark:text-emerald-300"
                    >
                      <MessageCircle className="h-4 w-4" />
                      WhatsApp
                    </a>
                  )}
                  {!item.assignedAdminPidUser && (
                    <button
                      onClick={() =>
                        void act(
                          item.pidCase,
                          { action: "claim" },
                          "Assistance request claimed.",
                        )
                      }
                      className="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground"
                    >
                      Claim request
                    </button>
                  )}
                  {item.assignedAdminPidUser && (
                    <span className="inline-flex min-h-11 items-center rounded-lg bg-muted px-4 text-sm font-semibold">
                      {claimedByMe
                        ? "Claimed by you"
                        : `Claimed by ${item.assignedAdminName}`}
                    </span>
                  )}
                </div>
              </div>
              {open === item.pidCase && (
                <div className="mt-5 rounded-xl border border-border bg-muted/30 p-4 sm:p-5">
                  <div className="mb-5 flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                    <ShieldCheck className="h-5 w-5 shrink-0" />
                    <span>
                      <b>Customer note:</b>{" "}
                      {item.supportNote || "No note supplied."}
                    </span>
                  </div>
                  {claimedByMe ? (
                    <div className="space-y-5">
                      {item.canCreateOrder && item.orders.length === 0 && (
                        <form
                          onSubmit={(event) => submitCreateOrder(event, item)}
                          className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2"
                        >
                          <h3 className="font-bold text-foreground sm:col-span-2">
                            Create the customer’s saved order
                          </h3>
                          <input
                            name="orderName"
                            required
                            placeholder="Order name"
                            className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
                          />
                          <select
                            name="currencyType"
                            className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
                          >
                            <option value="USD">USD</option>
                            <option value="CNY">CNY</option>
                          </select>
                          <select
                            name="destinationCountry"
                            value={createCountry}
                            onChange={(e) => {
                              setCreateCountry(e.target.value);
                              setCreatePlan("");
                            }}
                            required
                            className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
                          >
                            <option value="">Destination country…</option>
                            {countries.map((country) => (
                              <option
                                key={country.pidCountry}
                                value={country.pidCountry}
                              >
                                {country.countryName}
                              </option>
                            ))}
                          </select>
                          <select
                            name="shippingPlan"
                            value={createPlan}
                            onChange={(e) => setCreatePlan(e.target.value)}
                            required
                            className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
                          >
                            <option value="">Shipping plan…</option>
                            {countries
                              .filter(
                                (country) =>
                                  country.pidCountry === createCountry,
                              )
                              .flatMap((country) =>
                                country.shippingPlans
                                  .filter((plan) =>
                                    isShippingPlanAllowed(
                                      createCategory,
                                      plan.shippingPlanName,
                                    ),
                                  )
                                  .map((plan) => (
                                    <option
                                      key={plan.pidShippingPlan}
                                      value={plan.pidShippingPlan}
                                    >
                                      {country.countryName} ·{" "}
                                      {plan.shippingPlanName}
                                    </option>
                                  )),
                              )}
                          </select>
                          <select
                            name="orderCategory"
                            required
                            aria-label="Goods category"
                            value={createCategory}
                            onChange={(e) => {
                              setCreateCategory(e.target.value);
                              setCreatePlan("");
                            }}
                            className="min-h-11 rounded-lg border border-input bg-background px-3 pr-10 text-sm"
                          >
                            {goodsCategories.map((category) => (
                              <option key={category} value={category}>
                                {category === "Other Goods"
                                  ? "Non Battery/liquid"
                                  : category}
                              </option>
                            ))}
                          </select>
                          <textarea
                            name="shippingAddress"
                            required
                            placeholder="Customer delivery address"
                            className="min-h-20 rounded-lg border border-input bg-background p-3 text-sm sm:col-span-2"
                          />
                          <button
                            disabled={!!busy}
                            className="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground sm:col-span-2"
                          >
                            Create saved order
                          </button>
                        </form>
                      )}
                      {item.orders.map((order) => (
                        <div
                          key={order.pidOrder}
                          className="rounded-xl border border-border bg-card p-4"
                        >
                          <div className="mb-4">
                            <b className="text-foreground">
                              {order.orderName || order.pidOrder}
                            </b>
                            <p className="text-xs text-muted-foreground">
                              {order.pidOrder} · {order.products.length}{" "}
                              products
                            </p>
                          </div>
                          <form
                            onSubmit={(event) =>
                              submitOrder(event, item, order)
                            }
                            className="grid gap-3 md:grid-cols-2"
                          >
                            <input
                              name="orderName"
                              defaultValue={order.orderName || ""}
                              required
                              aria-label="Order name"
                              className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
                            />
                            <select
                              name="orderCategory"
                              defaultValue={
                                order.orderCategory || "Other Goods"
                              }
                              required
                              aria-label="Order category"
                              className="min-h-11 rounded-lg border border-input bg-background px-3 pr-10 text-sm"
                            >
                              {goodsCategories.map((category) => (
                                <option key={category} value={category}>
                                  {category === "Other Goods"
                                    ? "Non Battery/liquid"
                                    : category}
                                </option>
                              ))}
                            </select>
                            <textarea
                              name="shippingAddress"
                              defaultValue={order.shippingAddress || ""}
                              required
                              aria-label="Shipping address"
                              className="min-h-20 rounded-lg border border-input bg-background p-3 text-sm md:col-span-2"
                            />
                            <button
                              disabled={!!busy}
                              className="min-h-11 rounded-lg border border-primary px-4 text-sm font-bold text-primary md:col-span-2"
                            >
                              Save order details
                            </button>
                          </form>
                          <form
                            onSubmit={(event) =>
                              submitProduct(event, item, order)
                            }
                            className="mt-5 grid gap-3 border-t border-border pt-5 sm:grid-cols-2 lg:grid-cols-3"
                          >
                            <input
                              name="productName"
                              required
                              placeholder="Product name"
                              className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
                            />
                            <input
                              name="productLink"
                              required
                              type="url"
                              placeholder="Product link"
                              className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm sm:col-span-2"
                            />
                            <input
                              name="productPrice"
                              required
                              type="number"
                              min="0"
                              step="any"
                              placeholder="Unit price"
                              className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
                            />
                            {countries
                              .find(
                                (country) =>
                                  country.pidCountry ===
                                  order.destinationCountry,
                              )
                              ?.countryName?.trim()
                              .toLowerCase() === "nigeria" && (
                              <select
                                name="productCategory"
                                value={productTypes[order.pidOrder] || "OTHER"}
                                onChange={(e) =>
                                  setProductTypes((types) => ({
                                    ...types,
                                    [order.pidOrder]: e.target.value,
                                  }))
                                }
                                className="min-h-11 rounded-lg border border-input bg-background px-3 pr-10 text-sm"
                              >
                                <option value="OTHER">
                                  Other goods / accessories
                                </option>
                                <option value="PHONE">Phone</option>
                                <option value="LAPTOP">Laptop</option>
                              </select>
                            )}
                            <input
                              name="productQuantity"
                              required
                              type="number"
                              min="1"
                              step="any"
                              placeholder="Quantity"
                              className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
                            />
                            {usesDeviceFlatFee(
                              countries.find(
                                (country) =>
                                  country.pidCountry ===
                                  order.destinationCountry,
                              )?.countryName,
                              productTypes[order.pidOrder],
                            ) ? (
                              <p className="text-sm text-muted-foreground">
                                Per-device shipping fee. No weight required.
                              </p>
                            ) : (
                              <input
                                name="productWeight"
                                required
                                type="number"
                                min="0.001"
                                step="any"
                                placeholder="Weight / CBM per unit"
                                className="min-h-11 rounded-lg border border-input bg-background px-3 text-sm"
                              />
                            )}
                            <textarea
                              name="productInfo"
                              placeholder="Specifications (optional)"
                              className="min-h-20 rounded-lg border border-input bg-background p-3 text-sm sm:col-span-2 lg:col-span-3"
                            />
                            <button
                              disabled={!!busy}
                              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground sm:col-span-2 lg:col-span-3"
                            >
                              <PackagePlus className="h-4 w-4" />
                              Add product
                            </button>
                          </form>
                        </div>
                      ))}
                      {item.canMergeOrders && item.orders.length > 1 && (
                        <button
                          onClick={() =>
                            void act(
                              item.pidCase,
                              {
                                action: "merge",
                                orderIds: item.orders.map(
                                  (order) => order.pidOrder,
                                ),
                                targetOrderId: item.orders[0].pidOrder,
                                idempotencyKey: `admin-${item.pidCase}-${Date.now()}`,
                              },
                              `Orders merged into ${item.orders[0].pidOrder}.`,
                            )
                          }
                          className="min-h-11 w-full rounded-lg border border-border px-4 text-sm font-bold"
                        >
                          Merge all into{" "}
                          {item.orders[0].orderName || item.orders[0].pidOrder}
                        </button>
                      )}
                      <button
                        onClick={() =>
                          void act(
                            item.pidCase,
                            {
                              action: "release",
                              resolutionNote: "Assistance completed by admin.",
                            },
                            "Access released and request completed.",
                          )
                        }
                        className="min-h-11 w-full rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white"
                      >
                        Complete help and release access
                      </button>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Claim this request before making changes. The server
                      checks the authorization again for every action.
                    </p>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
