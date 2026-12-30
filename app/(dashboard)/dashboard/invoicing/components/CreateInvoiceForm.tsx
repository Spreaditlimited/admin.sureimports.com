"use client";

import { DisclosureSummary, DisclosureIndicator } from '@/components/ui/disclosure';
import {shippingLine,type PartnerShippingBasis} from "@/lib/partner-core/shipping-invoice-policy";
import InvoiceProductPicker, {
  type InvoiceShopProduct,
} from "./InvoiceProductPicker";
import { adminButtons } from "@/lib/ui/admin-buttons";

import {
  AdminSearchInput,
  AdminSearchButton,
} from "@/components/search/AdminSearchInput";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Search,
  UserPlus,
  Plus,
  Trash2,
  FileText,
  User,
  Calendar,
  Calculator,
  RefreshCw,
  Save,
  Send,
} from "lucide-react";

interface Customer {
  pidUser: string;
  userFirstname: string | null;
  userLastname: string | null;
  userEmail: string;
  userPhone?: string | null;
  phone?: string | null;
  businessName?: string | null;
  address?: string | null;
  userShippingAddress?: string | null;
  userShippingAddress2?: string | null;
  userState?: string | null;
  userCountry?: string | null;
  country?: string | null;
}

interface ItemRow {
  pidInvoiceItem?: string;
  shopProductId?: string | null;
  shopProductName?: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

interface QuickUserForm {
  userFirstname: string;
  userLastname: string;
  userEmail: string;
  businessName: string;
  phone: string;
  country: string;
  sendSetupLink: boolean;
}

interface CreateInvoiceFormProps {
  pidInvoice?: string;
}

interface InvoiceEditPayload {
  partnerShipping?: PartnerShippingBasis | null;
  amountPaid?: string | number;
  linkedRequestId?: string | null;
  status?: string | null;
  currency?: string | null;
  user?: {
    pidUser?: string;
    userFirstname?: string | null;
    userLastname?: string | null;
    userEmail?: string;
  };
  headerSnapshot?: string | null;
  footerSnapshot?: string | null;
  customerBusinessName?: string | null;
  customerContactName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerAddress?: string | null;
  customerNotes?: string | null;
  notes?: string | null;
  dueAt?: string | null;
  discountTotal?: string | number | null;
  taxTotal?: string | number | null;
  items?: Array<{
    pidInvoiceItem?: string;
    shopProductId?: string | null;
    shopSnapshot?: { productName?: string };
    description?: string;
    quantity?: string | number;
    unitPrice?: string | number;
  }>;
  pidQuotation?: string | null;
}

export default function CreateInvoiceForm({
  pidInvoice,
}: CreateInvoiceFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isEditMode = Boolean(pidInvoice);
  const linkedRequestId = searchParams.get("linkedRequestId") || "";
  const linkedShippingOnlyId = searchParams.get("linkedShippingOnlyId") || "";
  const requestedPidQuotation = searchParams.get("pidQuotation") || "";

  const [customerSearch, setCustomerSearch] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(
    null,
  );
  const [showQuickAddUser, setShowQuickAddUser] = useState(false);
  const [quickUserSaving, setQuickUserSaving] = useState(false);
  const [quickUser, setQuickUser] = useState<QuickUserForm>({
    userFirstname: "",
    userLastname: "",
    userEmail: "",
    businessName: "",
    phone: "",
    country: "Nigeria",
    sendSetupLink: true,
  });

  const [headerSnapshot, setHeaderSnapshot] = useState("");
  const [footerSnapshot, setFooterSnapshot] = useState("");
  const [customerBusinessName, setCustomerBusinessName] = useState("");
  const [customerContactName, setCustomerContactName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerNotes, setCustomerNotes] = useState("");
  const [notes, setNotes] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [discountTotal, setDiscountTotal] = useState(0);
  const [taxTotal, setTaxTotal] = useState(0);
  const [currency, setCurrency] = useState("NGN");
  const [partnerShipping,setPartnerShipping]=useState<PartnerShippingBasis|null>(null);
  const [partnerShippingQuantity,setPartnerShippingQuantity]=useState('');
  const [shippingCommissionQuantity, setShippingCommissionQuantity] =
    useState("");
  const [shippingCommissionInfo, setShippingCommissionInfo] = useState<{
    ownerReferralCode: string;
    sourceType: string;
    billingUnit: string;
    destinationCountry: string;
    shippingMode: string;
  } | null>(null);
  const [items, setItems] = useState<ItemRow[]>([
    { description: "", quantity: 1, unitPrice: 0 },
  ]);
  const [invoiceStatus, setInvoiceStatus] = useState("");
  const [pidQuotation, setPidQuotation] = useState("");
  const [availableQuotations, setAvailableQuotations] = useState<
    Array<{
      pidQuotation: string;
      quotationNumber: string;
      customerName: string;
    }>
  >([]);
  const [saving, setSaving] = useState(false);
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [financialLocked, setFinancialLocked] = useState(false);
  const [invoiceAmountPaid, setInvoiceAmountPaid] = useState(0);
  const [invoiceLink, setInvoiceLink] = useState("");
  const hasShopProducts = items.some((item) => Boolean(item.shopProductId));
  const canAddShopProducts =
    invoiceAmountPaid === 0 &&
    currency === "NGN" &&
    !linkedRequestId &&
    !linkedShippingOnlyId &&
    !invoiceLink &&
    !pidQuotation &&
    !financialLocked;
  function addShopProduct(product: InvoiceShopProduct) {
    setItems((previous) => {
      const index = previous.findIndex(
        (row) => row.shopProductId === product.pidProduct,
      );
      if (index >= 0)
        return previous.map((row, i) =>
          i === index
            ? { ...row, quantity: Math.min(999, row.quantity + 1) }
            : row,
        );
      const row = {
        shopProductId: product.pidProduct,
        shopProductName: product.productName || "Shop product",
        description: product.productName || "Shop product",
        quantity: product.minimumQuantity,
        unitPrice: Number(product.productPrice),
      };
      return previous.length === 1 &&
        !previous[0].description &&
        !previous[0].shopProductId
        ? [row]
        : [...previous, row];
    });
    setShowProductPicker(false);
    toast.success("Shop product added to invoice");
  }
  const isIssuedEdit = isEditMode && invoiceStatus && invoiceStatus !== "DRAFT";

  useEffect(() => {
    const loadSettings = async () => {
      if (isEditMode) return;
      const res = await fetch("/api/invoicing/settings");
      const data = await res.json();
      if (data?.data) {
        const settings = data.data;
        setHeaderSnapshot(
          `${settings.businessName}\n${settings.businessContactDetails}`,
        );
        setFooterSnapshot(settings.footerNotes || "");
      }
    };
    loadSettings();
  }, [isEditMode]);

  useEffect(() => {
    const loadExistingInvoice = async () => {
      if (!pidInvoice) return;
      const res = await fetch(
        `/api/invoicing/invoices/${encodeURIComponent(pidInvoice)}`,
      );
      const json = await res.json();
      if (!res.ok || !json?.data) {
        toast.error(json?.message || "Failed to load invoice");
        return;
      }

      const invoice = json.data as InvoiceEditPayload;
      if (!invoice.user?.pidUser || !invoice.user?.userEmail) {
        toast.error("Invoice is missing customer linkage");
        return;
      }
      const customer: Customer = {
        pidUser: invoice.user.pidUser,
        userFirstname: invoice.user?.userFirstname || null,
        userLastname: invoice.user?.userLastname || null,
        userEmail: invoice.user.userEmail,
      };
      setSelectedCustomer(customer);
      setCustomers([customer]);
      setCustomerSearch(customer.userEmail || "");
      setHeaderSnapshot(invoice.headerSnapshot || "");
      setFooterSnapshot(invoice.footerSnapshot || "");
      setCustomerBusinessName(invoice.customerBusinessName || "");
      setCustomerContactName(
        invoice.customerContactName ||
          `${customer.userFirstname || ""} ${customer.userLastname || ""}`.trim(),
      );
      setCustomerEmail(invoice.customerEmail || customer.userEmail);
      setCustomerPhone(invoice.customerPhone || "");
      setCustomerAddress(invoice.customerAddress || "");
      setCustomerNotes(invoice.customerNotes || "");
      setNotes(invoice.notes || "");
      setPartnerShipping(invoice.partnerShipping||null);setPartnerShippingQuantity(invoice.partnerShipping?.quantity||'');
      setInvoiceStatus(invoice.status || "");
      setInvoiceLink(invoice.linkedRequestId || "");
      setInvoiceAmountPaid(Number(invoice.amountPaid || 0));
      setFinancialLocked(
        Number(invoice.amountPaid || 0) > 0 &&
          Boolean(invoice.partnerShipping || invoice.items?.some((item) => item.shopProductId)),
      );
      setPidQuotation(invoice.pidQuotation || "");
      setDueAt(
        invoice.dueAt ? new Date(invoice.dueAt).toISOString().slice(0, 10) : "",
      );
      setDiscountTotal(Number(invoice.discountTotal || 0));
      setTaxTotal(Number(invoice.taxTotal || 0));
      setCurrency(String(invoice.currency || "NGN").toUpperCase());
      setItems(
        Array.isArray(invoice.items) && invoice.items.length > 0
          ? invoice.items.map((item) => ({
              pidInvoiceItem: item.pidInvoiceItem,
              shopProductId: item.shopProductId,
              shopProductName: item.shopSnapshot?.productName,
              description: item.description || "",
              quantity: Number(item.quantity || 0),
              unitPrice: Number(item.unitPrice || 0),
            }))
          : [{ description: "", quantity: 1, unitPrice: 0 }],
      );
    };

    void loadExistingInvoice();
  }, [pidInvoice]);

  useEffect(() => {
    const loadQuotation = async () => {
      if (isEditMode || !requestedPidQuotation) return;
      const response = await fetch(
        `/api/invoicing/quotation-builder/${encodeURIComponent(requestedPidQuotation)}/prefill`,
      );
      const json = await response.json();
      if (!response.ok || !json?.data?.user) return;
      const quotation = json.data;
      const customer = quotation.user as Customer;
      selectCustomer(customer);
      setCustomerSearch(customer.userEmail || quotation.customerName || "");
      setPidQuotation(quotation.pidQuotation);
      setAvailableQuotations([
        {
          pidQuotation: quotation.pidQuotation,
          quotationNumber: quotation.quotationNumber,
          customerName: quotation.customerName,
        },
      ]);
      const quoteData = quotation.quoteData || {};
      setNotes(
        (current) => current || `Quotation: ${quotation.quotationNumber}`,
      );
      if (Array.isArray(quoteData.products) && quoteData.products.length) {
        setItems(
          quoteData.products.map((product: any) => ({
            description:
              product.name ||
              product.description ||
              quoteData.title ||
              "Quoted products",
            quantity: Number(product.quantity || 1),
            unitPrice: Number(product.unitPrice || 0),
          })),
        );
      }
    };
    void loadQuotation();
  }, [isEditMode, requestedPidQuotation]);

  useEffect(() => {
    const loadCustomerQuotations = async () => {
      if (!selectedCustomer?.pidUser) return;
      const response = await fetch("/api/invoicing/quotation-builder", {
        cache: "no-store",
      });
      const json = await response.json();
      setAvailableQuotations(
        (json?.data || []).filter(
          (quote: any) => quote.pidUser === selectedCustomer.pidUser,
        ),
      );
    };
    void loadCustomerQuotations();
  }, [selectedCustomer?.pidUser]);

  useEffect(() => {
    const loadCorporateGiftPrefill = async () => {
      if (isEditMode) return;
      if (!linkedRequestId) return;
      const res = await fetch(
        `/api/invoicing/corporate-gifts/${linkedRequestId}/prefill`,
      );
      const data = await res.json();
      if (!res.ok || !data?.data?.request) return;

      const gift = data.data.request;
      const matched = (data.data.matchedUsers || []) as Customer[];
      if (matched.length > 0) setSelectedCustomer(matched[0]);
      setCustomerBusinessName(gift.businessName || "");
      setCustomerContactName(gift.contactPersonFullName || "");
      setCustomerEmail(gift.contactEmail || matched[0]?.userEmail || "");
      setCustomerPhone(gift.contactPhone || matched[0]?.userPhone || "");
      setCustomerAddress(gift.finalDeliveryLocationNigeria || "");

      setCustomerSearch(gift.contactEmail || gift.businessName || "");
      setNotes((prev) => {
        const prefix = `Corporate Sourcing Request: ${gift.pidRequest}\nBusiness: ${gift.businessName}\nContact: ${gift.contactPersonFullName}\nDelivery Location: ${gift.finalDeliveryLocationNigeria}`;
        return prev.startsWith(prefix) ? prev : prev ? `${prefix}\n\n${prev}` : prefix;
      });
      setItems([
        {
          description: `${gift.productOrItemNeeded} (${gift.preferredQualityLevel})`,
          quantity: Number(gift.quantityNeeded || 1),
          unitPrice: 0,
        },
      ]);
    };
    loadCorporateGiftPrefill();
  }, [isEditMode, linkedRequestId]);

  useEffect(() => {
    const loadShippingOnlyPrefill = async () => {
      if (isEditMode) return;
      if (!linkedShippingOnlyId) return;
      const res = await fetch(
        `/api/invoicing/shipping-only/${linkedShippingOnlyId}/prefill`,
      );
      const data = await res.json();
      if (!res.ok || !data?.data?.request) return;

      const shippingOnly = data.data.request;
      const commission = data.data.commission;
      const partnerBasis=data.data.partnerShipping as PartnerShippingBasis|null;
      if(partnerBasis){setPartnerShipping(partnerBasis);setPartnerShippingQuantity(partnerBasis.quantity);setCurrency(partnerBasis.currency);}
      const matched = (data.data.matchedUsers || []) as Customer[];
      if (matched.length > 0) {
        const customer = matched[0];
        setSelectedCustomer(customer);
        setCustomerBusinessName(customer.businessName || "");
        setCustomerContactName(
          `${customer.userFirstname || ""} ${customer.userLastname || ""}`.trim(),
        );
        setCustomerEmail(customer.userEmail || "");
        setCustomerPhone(customer.userPhone || customer.phone || "");
        setCustomerAddress(
          shippingOnly.shippingTo ||
            customer.address ||
            customer.userShippingAddress ||
            "",
        );
      }

      if(partnerBasis?.businessContact){setCustomerContactName(partnerBasis.businessContact.name);setCustomerEmail(partnerBasis.businessContact.email);setCustomerPhone(partnerBasis.businessContact.phone);}
      if(partnerBasis?.receivingAddress){const address=partnerBasis.receivingAddress;setCustomerAddress([address.line1,address.line2,address.city,address.region,address.postalCode,address.country].filter(Boolean).join(', '));}
      setCustomerSearch(
        shippingOnly.shippingName || shippingOnly.pidShippingOnly || "",
      );
      setNotes((prev) => {
        const prefix = `Shipping Only Request: ${shippingOnly.pidShippingOnly}\nShipping Name: ${shippingOnly.shippingName || "N/A"}\nDestination: ${shippingOnly.shippingTo || "N/A"}\nWeight: ${shippingOnly.grossWeight || "N/A"}`;
        return prev.startsWith(prefix) ? prev : prev ? `${prefix}\n\n${prev}` : prefix;
      });
      if (commission) {
        setShippingCommissionInfo(commission);
        setShippingCommissionQuantity(
          String(commission.estimatedQuantity || ""),
        );
        setCurrency(
          commission.billingUnit === "CBM" &&
            String(commission.destinationCountry).toLowerCase() === "nigeria"
            ? "NGN"
            : "USD",
        );
      }
      setItems(partnerBasis?[shippingLine(partnerBasis,partnerBasis.quantity)]:[
        {
          description: `Shipping Service (${shippingOnly.shippingName || shippingOnly.pidShippingOnly})`,
          quantity: commission?.estimatedQuantity || 1,
          unitPrice: 0,
        },
      ]);
    };
    loadShippingOnlyPrefill();
  }, [isEditMode, linkedShippingOnlyId]);

  const searchCustomers = async () => {
    const params = new URLSearchParams({
      search: customerSearch,
      limit: "10",
      page: "1",
      status: "all",
    });
    const res = await fetch(`/api/crud/customers/fetch?${params.toString()}`);
    const data = await res.json();
    setCustomers(data?.data || []);
  };

  const selectCustomer = (customer: Customer) => {
    const contactName =
      `${customer.userFirstname || ""} ${customer.userLastname || ""}`.trim();
    const address = [
      customer.address || customer.userShippingAddress,
      customer.userShippingAddress2,
      customer.userState,
      customer.userCountry || customer.country,
    ]
      .filter(Boolean)
      .join(", ");
    setSelectedCustomer(customer);
    setCustomerBusinessName(customer.businessName || "");
    setCustomerContactName(contactName);
    setCustomerEmail(customer.userEmail || "");
    setCustomerPhone(customer.userPhone || customer.phone || "");
    setCustomerAddress(address);
  };

  const createQuickUser = async () => {
    if (!quickUser.userFirstname.trim())
      return toast.error("First name is required");
    if (!quickUser.userEmail.trim()) return toast.error("Email is required");

    setQuickUserSaving(true);
    try {
      const res = await fetch("/api/invoicing/users/quick-create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(quickUser),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Failed to create user");

      const created = json.data as Customer;
      selectCustomer(created);
      setCustomers((prev) => [created, ...prev]);
      setShowQuickAddUser(false);
      toast.success("User created and selected.");
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : "Failed to create user",
      );
    } finally {
      setQuickUserSaving(false);
    }
  };

  const subtotal = useMemo(() => {
    return items.reduce(
      (sum, it) => sum + Number(it.quantity || 0) * Number(it.unitPrice || 0),
      0,
    );
  }, [items]);

  const grandTotal = useMemo(
    () => subtotal - Number(discountTotal || 0) + Number(taxTotal || 0),
    [subtotal, discountTotal, taxTotal],
  );

  const setRow = (index: number, key: keyof ItemRow, value: string) => {
    setItems((prev) =>
      prev.map((r, i) =>
        i === index
          ? { ...r, [key]: key === "description" ? value : Number(value) }
          : r,
      ),
    );
  };

  const saveInvoice = async (issueNow: boolean) => {
    if (!selectedCustomer) return toast.error("Please select a customer");
    if (!customerBusinessName.trim() && !customerContactName.trim())
      return toast.error("Enter a customer or contact name");
    if (!customerEmail.trim())
      return toast.error("Enter the customer email address");
    if (!items.length || items.some((i) => !i.description || i.quantity <= 0))
      return toast.error("Incomplete line items");

    setSaving(true);
    try {
      const endpoint = isEditMode
        ? `/api/invoicing/invoices/${encodeURIComponent(pidInvoice || "")}`
        : "/api/invoicing/invoices";
      const method = isEditMode ? "PATCH" : "POST";
      const payload = isEditMode
        ? {
            dueAt: dueAt || null,
            headerSnapshot,
            footerSnapshot,
            customerBusinessName,
            customerContactName,
            customerEmail,
            customerPhone,
            customerAddress,
            customerNotes,
            partnerShippingQuantity:partnerShipping?partnerShippingQuantity:undefined,
            notes,
            pidQuotation: pidQuotation || null,
            ...(financialLocked ? {} : { discountTotal, taxTotal, items }),
          }
        : {
            pidUser: selectedCustomer.pidUser,
            status: "DRAFT",
            dueAt: dueAt || null,
            headerSnapshot,
            footerSnapshot,
            customerBusinessName,
            customerContactName,
            customerEmail,
            customerPhone,
            customerAddress,
            customerNotes,
            partnerShippingQuantity:partnerShipping?partnerShippingQuantity:undefined,
            notes,
            linkedRequestId: linkedRequestId || null,
            linkedShippingOnlyId: linkedShippingOnlyId || null,
            pidQuotation: pidQuotation || null,
            discountTotal,
            taxTotal,
            currency,
            shippingCommissionQuantity: linkedShippingOnlyId
              ? shippingCommissionQuantity
              : undefined,
            items,
          };

      const createRes = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const created = await createRes.json();
      if (!createRes.ok) throw new Error(created?.message);

      const targetPidInvoice = isEditMode
        ? pidInvoice
        : created.data.pidInvoice;
      if (issueNow && (!isEditMode || invoiceStatus === "DRAFT")) {
        const issueRes = await fetch(
          `/api/invoicing/invoices/${targetPidInvoice}/issue`,
          { method: "POST" },
        );
        if (!issueRes.ok) {
          const issueJson = await issueRes.json().catch(() => ({}));
          throw new Error(issueJson?.message || "Failed to issue invoice");
        }
      }
      router.push(`/dashboard/invoicing/${targetPidInvoice}`);
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save invoice",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid items-start gap-6 pb-10 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-6">
        {/* 1. Customer Identity Section */}
        <div className="bg-card border border-border rounded-xl shadow-soft overflow-hidden">
          <div className="px-6 py-4 border-b border-border bg-muted/20 flex items-center justify-between">
            <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
              <User className="w-4 h-4 text-primary" /> Customer
            </h3>
            {selectedCustomer && (
              <div className="flex items-center gap-2 px-2 py-1 bg-emerald-500/10 border border-emerald-500/20 rounded text-emerald-600 text-[10px] font-bold uppercase tracking-tighter">
                {isIssuedEdit
                  ? `Editing ${invoiceStatus.replace(/_/g, " ")}`
                  : "Customer Linked"}
              </div>
            )}
          </div>

          <div className="p-6 space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-row">
              <div className="relative col-span-2 min-w-0 flex-1">
                <AdminSearchInput
                  compact
                  showAction={false}
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder={
                    isEditMode
                      ? "Customer is locked for invoice edits"
                      : "Search registered name or email..."
                  }
                  disabled={isEditMode}
                />
              </div>
              <AdminSearchButton
                onClick={searchCustomers}
                disabled={isEditMode}
              >
                Search
              </AdminSearchButton>
              <button
                type="button"
                disabled={isEditMode}
                onClick={() => setShowQuickAddUser(!showQuickAddUser)}
                className={adminButtons.outline}
              >
                {showQuickAddUser ? "Close" : "New customer"}
              </button>
            </div>

            {showQuickAddUser && (
              <div className="p-5 rounded-lg border border-primary/20 bg-primary/5 space-y-4 animate-in slide-in-from-top-2">
                <div className="flex items-center gap-2 text-xs font-bold text-primary uppercase tracking-wider">
                  <UserPlus className="w-3.5 h-3.5" /> New customer details
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  <input
                    value={quickUser.userFirstname}
                    onChange={(e) =>
                      setQuickUser({
                        ...quickUser,
                        userFirstname: e.target.value,
                      })
                    }
                    aria-label="First Name"
                    placeholder="First Name *"
                    className="min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                  />
                  <input
                    value={quickUser.userLastname}
                    onChange={(e) =>
                      setQuickUser({
                        ...quickUser,
                        userLastname: e.target.value,
                      })
                    }
                    aria-label="Last Name"
                    placeholder="Last Name"
                    className="min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                  />
                  <input
                    value={quickUser.userEmail}
                    onChange={(e) =>
                      setQuickUser({ ...quickUser, userEmail: e.target.value })
                    }
                    aria-label="Email"
                    placeholder="Email *"
                    className="min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                  />
                  <input
                    value={quickUser.businessName}
                    onChange={(e) =>
                      setQuickUser({
                        ...quickUser,
                        businessName: e.target.value,
                      })
                    }
                    aria-label="Business Name"
                    placeholder="Business Name (Optional)"
                    className="min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                  />
                  <input
                    value={quickUser.phone}
                    onChange={(e) =>
                      setQuickUser({ ...quickUser, phone: e.target.value })
                    }
                    aria-label="Phone"
                    placeholder="Phone"
                    className="min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                  />
                  <input
                    value={quickUser.country}
                    onChange={(e) =>
                      setQuickUser({ ...quickUser, country: e.target.value })
                    }
                    aria-label="Country"
                    placeholder="Country"
                    className="min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                  />
                  <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quickUser.sendSetupLink}
                      onChange={(e) =>
                        setQuickUser({
                          ...quickUser,
                          sendSetupLink: e.target.checked,
                        })
                      }
                      className="rounded border-input text-primary focus:ring-ring"
                    />
                    Send setup link via email
                  </label>
                </div>
                <button
                  type="button"
                  disabled={quickUserSaving}
                  onClick={createQuickUser}
                  className={adminButtons.primary}
                >
                  {quickUserSaving ? "Creating customer…" : "Create customer"}
                </button>
              </div>
            )}

            {customers.length > 0 && (
              <div className="max-h-52 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                {customers.map((c) => (
                  <button
                    key={c.pidUser}
                    onClick={() => selectCustomer(c)}
                    className={`w-full text-left px-4 py-3 flex flex-col gap-0.5 transition-colors ${selectedCustomer?.pidUser === c.pidUser ? "bg-primary/10 border-l-4 border-l-primary" : "hover:bg-muted/50"}`}
                  >
                    <span className="font-bold text-sm text-foreground">
                      {c.businessName ||
                        `${c.userFirstname || ""} ${c.userLastname || ""}`.trim() ||
                        "Unnamed Account"}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {c.businessName
                        ? `Contact: ${`${c.userFirstname || ""} ${c.userLastname || ""}`.trim()} • `
                        : ""}
                      {c.userEmail}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {selectedCustomer && (
              <div className="space-y-4 border-t border-border pt-5">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">
                    Billing & delivery details
                  </h4>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    Prefilled from the profile. Changes here apply only to this
                    invoice.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Business / Customer name
                    </label>
                    <input
                      aria-label="Business / customer name"
                      value={customerBusinessName}
                      onChange={(e) => setCustomerBusinessName(e.target.value)}
                      placeholder="Leave blank for an individual customer"
                      className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Contact person
                    </label>
                    <input
                      aria-label="Contact person"
                      value={customerContactName}
                      onChange={(e) => setCustomerContactName(e.target.value)}
                      className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Email
                    </label>
                    <input
                      type="email"
                      aria-label="Customer email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Phone number
                    </label>
                    <input
                      aria-label="Phone number"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="Enter a phone number"
                      className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Billing / delivery address
                    </label>
                    <textarea
                      aria-label="Billing / delivery address"
                      value={customerAddress}
                      onChange={(e) => setCustomerAddress(e.target.value)}
                      rows={3}
                      placeholder="Address for the invoice and shop delivery"
                      className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background resize-y"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 3. Invoice items */}
        <section className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/20 px-6 py-4">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <Calculator size={17} className="text-primary" /> Invoice items
                <span className="ml-1 rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                  {items.length}
                </span>
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Select a shop listing or add a custom item.
              </p>
            </div>
            {canAddShopProducts && (
              <button
                type="button"
                className={adminButtons.outline}
                onClick={() => setShowProductPicker((value) => !value)}
                aria-expanded={showProductPicker}
              >
                <DisclosureIndicator expanded={showProductPicker} className="mr-2" />
                Add shop product
              </button>
            )}
          </div>
          <div className="space-y-4 p-4 sm:p-6">
            {showProductPicker && canAddShopProducts && (
              <InvoiceProductPicker
                onAdd={addShopProduct}
                onClose={() => setShowProductPicker(false)}
              />
            )}
            {hasShopProducts && (
              <p className="rounded-lg bg-muted/40 p-4 text-sm leading-6 text-muted-foreground">
                {financialLocked
                  ? "Payment has started, so the shop items and invoice totals are fixed. You can still update customer notes."
                  : "Full payment creates the linked shop order automatically. Set the agreed price here; the invoice payment is recorded once."}
              </p>
            )}
            <fieldset
              disabled={financialLocked || saving}
              className="min-w-0 space-y-4"
            >
              <legend className="sr-only">Invoice line items</legend>
              {items.map((row, i) => (
                <div
                  key={row.pidInvoiceItem || i}
                  className="rounded-lg border border-border p-4"
                >
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-muted-foreground">
                      Item {i + 1}
                      {row.shopProductId ? " · Shop product" : " · Custom item"}
                    </span>
                    <button
                      type="button"
                      className={adminButtons.icon}
                      disabled={items.length === 1 || (Boolean(partnerShipping)&&i===0)}
                      onClick={() =>
                        setItems((previous) =>
                          previous.filter((_, index) => index !== i),
                        )
                      }
                      aria-label={"Remove invoice item " + (i + 1)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  {row.shopProductName && (
                    <p className="mb-3 text-sm font-semibold leading-6">
                      {row.shopProductName}
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-4 md:grid-cols-[minmax(0,1fr)_100px_160px_140px] md:items-end">
                    <label className="col-span-2 block space-y-2 text-sm md:col-span-1">
                      <span>Description</span>
                      <textarea
                        aria-label={"Description for item " + (i + 1)}
                        value={row.description}
                        onChange={(e) =>
                          setRow(i, "description", e.target.value)
                        }
                        maxLength={3000}
                        rows={2}
                        placeholder="Describe this item or service"
                        className="min-h-[46px] w-full rounded-lg border border-input bg-background px-3 py-2 text-base leading-6"
                      />
                    </label>
                    <label className="block space-y-2 text-sm">
                      <span>Quantity</span>
                      <input
                        aria-label={"Quantity for item " + (i + 1)}
                        type="number"
                        min={row.shopProductId ? 1 : 0.01}
                        max={row.shopProductId ? 999 : undefined}
                        step={row.shopProductId ? 1 : 0.01}
                        value={row.quantity}
                        disabled={Boolean(partnerShipping)&&i===0}
                        onChange={(e) => setRow(i, "quantity", e.target.value)}
                        className="h-[46px] w-full rounded-lg border border-input bg-background px-3 text-base tabular-nums"
                      />
                    </label>
                    <label className="block space-y-2 text-sm">
                      <span>Unit price ({currency})</span>
                      <input
                        aria-label={"Unit price for item " + (i + 1)}
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.unitPrice}
                        disabled={Boolean(partnerShipping)&&i===0}
                        onChange={(e) => setRow(i, "unitPrice", e.target.value)}
                        className="h-[46px] w-full rounded-lg border border-input bg-background px-3 text-base tabular-nums"
                      />
                    </label>
                    <div className="col-span-2 space-y-2 text-sm md:col-span-1 md:text-right">
                      <span className="text-muted-foreground">Line total</span>
                      <p className="flex h-[46px] items-center font-semibold tabular-nums md:justify-end">
                        {currency}{" "}
                        {(row.quantity * row.unitPrice).toLocaleString(
                          "en-NG",
                          {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          },
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setItems((previous) => [
                    ...previous,
                    { description: "", quantity: 1, unitPrice: 0 },
                  ])
                }
                className={adminButtons.outline}
              >
                <Plus size={16} className="mr-2" />
                Add custom item
              </button>
            </fieldset>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-border bg-card shadow-soft">
          <div className="border-b border-border px-5 py-4 sm:px-6">
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <FileText size={17} className="text-primary" />
              Notes & document details
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Add useful instructions for the customer and your team.
            </p>
          </div>
          <div className="space-y-5 p-4 sm:p-6">
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="block space-y-2 text-sm">
                <span className="font-medium">Notes for the customer</span>
                <textarea
                  value={customerNotes}
                  onChange={(e) => setCustomerNotes(e.target.value)}
                  rows={3}
                  placeholder="Shown on the invoice and PDF."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base leading-6 resize-y"
                />
              </label>
              <label className="block space-y-2 text-sm">
                <span className="font-medium">Internal notes</span>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="For the team. Not shown to the customer."
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base leading-6 resize-y"
                />
              </label>
            </div>
            <details className="rounded-lg border border-border">
              <DisclosureSummary className="cursor-pointer px-4 py-3 text-sm font-medium">
                Invoice header & payment instructions{" "}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  Optional
                </span>
              </DisclosureSummary>
              <div className="grid gap-5 border-t border-border p-4 sm:grid-cols-2">
                <label className="block space-y-2 text-sm">
                  <span className="font-medium">Invoice header</span>
                  <textarea
                    value={headerSnapshot}
                    onChange={(e) => setHeaderSnapshot(e.target.value)}
                    rows={3}
                    placeholder="Business details printed on this invoice."
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base leading-6 resize-y"
                  />
                </label>
                <label className="block space-y-2 text-sm">
                  <span className="font-medium">Payment instructions</span>
                  <textarea
                    value={footerSnapshot}
                    onChange={(e) => setFooterSnapshot(e.target.value)}
                    rows={3}
                    placeholder="How the customer should pay."
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-base leading-6 resize-y"
                  />
                </label>
              </div>
            </details>
          </div>
        </section>
      </div>
      <aside
        aria-label="Invoice summary"
        className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 shadow-soft sm:p-6 xl:sticky xl:top-24"
      >
        <div>
          <h3 className="text-base font-semibold">Invoice summary</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Set the terms and review the total.
          </p>
        </div>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              Invoice currency
            </label>
            <select
              aria-label="Invoice currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              disabled={isEditMode || hasShopProducts || Boolean(partnerShipping)}
              className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background text-foreground"
            >
              <option value="NGN">NGN — Nigerian Naira</option>
              <option value="USD">USD — US Dollar</option>
            </select>
          </div>
          {partnerShipping ? <div className="rounded-lg bg-muted/40 p-4 space-y-3"><p className="text-sm font-semibold">Agreed partner shipping rate</p><p className="text-sm text-muted-foreground">{partnerShipping.currency} {(partnerShipping.rateMinor/100).toLocaleString('en-GB',{minimumFractionDigits:2})} per {partnerShipping.unit}. The original quoted rate stays fixed.</p><label className="grid gap-1.5 text-sm">Final billable quantity ({partnerShipping.unit})<input type="number" min="0.0001" step="0.0001" value={partnerShippingQuantity} disabled={financialLocked} onChange={e=>{const quantity=e.target.value;setPartnerShippingQuantity(quantity);try{const line=shippingLine(partnerShipping,quantity);setItems(rows=>[{...rows[0],...line},...rows.slice(1)]);}catch{}}} required className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background text-foreground"/></label><p className="text-xs text-muted-foreground">Confirm the warehouse measurement. The first invoice line recalculates automatically, including CBM measurements with four decimal places.</p></div>:null}
          {shippingCommissionInfo ? (
            <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/5 p-4 space-y-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-500">
                  Affiliate-owned shipment
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Owner {shippingCommissionInfo.ownerReferralCode} ·{" "}
                  {shippingCommissionInfo.sourceType
                    .replaceAll("_", " ")
                    .toLowerCase()}{" "}
                  · {shippingCommissionInfo.shippingMode} to{" "}
                  {shippingCommissionInfo.destinationCountry}
                </p>
              </div>
              <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
                Final billable quantity ({shippingCommissionInfo.billingUnit})
                <input
                  type="number"
                  min="0.0001"
                  step="0.0001"
                  value={shippingCommissionQuantity}
                  onChange={(e) =>
                    setShippingCommissionQuantity(e.target.value)
                  }
                  required
                  className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background text-foreground normal-case"
                />
              </label>
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                This value and the configured {currency} per-
                {shippingCommissionInfo.billingUnit} rate will be locked when
                the invoice is created.
              </p>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <Calendar className="w-3 h-3" /> Due date
            </label>
            <input
              type="date"
              aria-label="Due date"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background text-foreground"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              Link a quotation
            </label>
            <select
              value={pidQuotation}
              disabled={hasShopProducts}
              aria-label="Linked quotation"
              onChange={(e) => setPidQuotation(e.target.value)}
              className="w-full min-h-[46px] px-3 py-2 text-base border border-input rounded-lg bg-background text-foreground"
            >
              <option value="">No quotation linked</option>
              {availableQuotations.map((quotation) => (
                <option
                  key={quotation.pidQuotation}
                  value={quotation.pidQuotation}
                >
                  {quotation.quotationNumber} — {quotation.customerName}
                </option>
              ))}
            </select>
            <p className="text-xs leading-5 text-muted-foreground">
              {hasShopProducts
                ? "Shop products are invoiced directly."
                : "Choose a quotation for this customer, if needed."}
            </p>
          </div>
        </div>
        <fieldset
          disabled={financialLocked || saving}
          className="min-w-0 border-t border-border pt-5"
        >
          <legend className="sr-only">Invoice adjustments and total</legend>
          <div className="grid grid-cols-2 gap-4">
            <label className="space-y-2 text-sm">
              <span>Discount ({currency})</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={discountTotal}
                onChange={(e) => setDiscountTotal(Number(e.target.value || 0))}
                className="h-[46px] w-full rounded-lg border border-input bg-background px-3 text-base tabular-nums"
              />
            </label>
            <label className="space-y-2 text-sm">
              <span>Tax ({currency})</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={taxTotal}
                onChange={(e) => setTaxTotal(Number(e.target.value || 0))}
                className="h-[46px] w-full rounded-lg border border-input bg-background px-3 text-base tabular-nums"
              />
            </label>
            <dl className="col-span-2 space-y-4 border-t border-border pt-5 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd className="tabular-nums">
                  {currency}{" "}
                  {subtotal.toLocaleString("en-NG", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </dd>
              </div>
              <div className="border-t border-border pt-4">
                <dt className="text-muted-foreground">Invoice total</dt>
                <dd className="mt-2 whitespace-nowrap text-2xl font-semibold tracking-tight tabular-nums">
                  {currency}{" "}
                  {grandTotal.toLocaleString("en-NG", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </dd>
              </div>
            </dl>
          </div>
        </fieldset>
        {/* 4. Submission Actions */}
        <div className="grid gap-3 border-t border-border pt-5">
          <button
            disabled={saving}
            onClick={() => saveInvoice(false)}
            className={`${adminButtons.outline} w-full gap-2`}
          >
            <Save className="w-4 h-4" />{" "}
            {isIssuedEdit
              ? "Save Invoice Changes"
              : isEditMode
                ? "Save Draft Changes"
                : "Save as Draft"}
          </button>
          {!isIssuedEdit ? (
            <button
              disabled={saving}
              onClick={() => saveInvoice(true)}
              className={`${adminButtons.primary} w-full gap-2`}
            >
              {saving ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {isEditMode ? "Save & Issue Invoice" : "Issue invoice"}
            </button>
          ) : null}
        </div>
        {!isIssuedEdit && (
          <p className="text-xs leading-5 text-muted-foreground">
            A draft stays private. Issuing makes the invoice available to the
            customer.
          </p>
        )}
      </aside>
    </div>
  );
}
