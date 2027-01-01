// Register each assignable service here. Manage Admin, API validation and landing routes share this definition.
export const ADMIN_SERVICES = [
  { key: "warehouse", label: "China warehouse · Receipts, inspections & dispatch", defaultRoute: "/dashboard/warehouse" },
  { key: "business_finance", label: "Business performance & cost records", defaultRoute: "/dashboard/business-performance" },
  {key: "group_buy", label: "Group Buy", defaultRoute: "/dashboard/group-buy"},
  { key: "website_faqs", label: "Website FAQs", defaultRoute: "/dashboard/website-faqs" },
  { key: "training", label: "Training & Registrations", defaultRoute: "/dashboard/training" },
  { key: "partner_platform", label: "Partner Platform & Net Pricing", defaultRoute: "/dashboard/partners" },
  {
    key: "dashboard",
    label: "Dashboard & Payments",
    defaultRoute: "/dashboard",
  },
  {
    key: "whatsapp_performance",
    label: "WhatsApp Performance & Leads",
    defaultRoute: "/dashboard/whatsapp",
  },
  {
    key: "customer_support",
    label: "Customer Support",
    defaultRoute: "/dashboard/support",
  },
  {
    key: "procurement",
    label: "Procurement · Reviewer",
    defaultRoute: "/dashboard/procurement?status=pending",
  },
  { key: "procurement_buying", label: "Procurement · Buyer", defaultRoute: "/dashboard/procurement" },
  { key: "procurement_warehouse", label: "Procurement · Warehouse Manager", defaultRoute: "/dashboard/procurement" },
  { key: "procurement_funding", label: "Procurement · Buyer Funding", defaultRoute: "/dashboard/procurement" },
  {
    key: "corporate_gifts",
    label: "Corporate Sourcing",
    defaultRoute: "/dashboard/corporate-sourcing",
  },
  {
    key: "pay_supplier",
    label: "Pay Supplier",
    defaultRoute: "/dashboard/pay-supplier",
  },
  {
    key: "shipping_only",
    label: "Shipping Only",
    defaultRoute: "/dashboard/shipping-only?status=request-received",
  },
  {
    key: "deliveries",
    label: "Deliveries",
    defaultRoute: "/dashboard/shipping-only/deliveries",
  },
  {
    key: "verify_supplier",
    label: "Verify Supplier",
    defaultRoute: "/dashboard/verify-supplier?status=SAVED",
  },
  {
    key: "pay_small_small",
    label: "Pay Small Small",
    defaultRoute: "/dashboard/pay-small-small?status=SAVED",
  },
  {
    key: "store_mgt",
    label: "Store Mgt.",
    defaultRoute: "/dashboard/store/view",
  },
  {
    key: "warranty_claims",
    label: "Warranty Claims",
    defaultRoute: "/dashboard/store/warranty",
  },
  {
    key: "warranty_finance",
    label: "Warranty Fees & Payment Verification",
    defaultRoute: "/dashboard/store/warranty",
  },
  {
    key: "customer_accounts",
    label: "Customer Accounts",
    defaultRoute: "/dashboard/customer-accounts/customers",
  },
  {
    key: "payout_requests",
    label:
      "Payout Requests & Affiliate Program (configuration, affiliates and commissions)",
    defaultRoute: "/dashboard/payout-requests/requests",
  },
  {
    key: "refunds",
    label: "Refunds",
    defaultRoute: "/dashboard/refunds",
  },
  {
    key: "invoicing",
    label: "Invoicing",
    defaultRoute: "/dashboard/invoicing",
  },
  {
    key: "admin_mgt",
    label: "Admin Mgt.",
    defaultRoute: "/dashboard/admin/view",
  },
  {
    key: "shipping_plans",
    label: "Shipping Plans",
    defaultRoute: "/dashboard/shipping-plans/add",
  },
  {
    key: "exchange_rates",
    label: "Exchange Rates & Service Charges",
    defaultRoute: "/dashboard/exchange-rates",
  },
  {
    key: "blog_management",
    label: "Blog Management",
    defaultRoute: "/dashboard/blog/view",
  },
  {
    key: "supplier_intelligence",
    label: "Supplier Intelligence",
    defaultRoute: "/dashboard/intelligence/reviews",
  },
  {
    key: "consultations",
    label: "Consultations",
    defaultRoute: "/dashboard/consultations",
  },
  {
    key: "body_camera_solutions",
    label: "Body Camera Solutions",
    defaultRoute: "/dashboard/body-camera-enquiries",
  },
  {
    key: "social_studio",
    label: "Social Studio",
    defaultRoute: "/dashboard/social-studio",
  },
  {
    key: "system_settings",
    label: "System Settings",
    defaultRoute: "/dashboard/settings",
  },
] as const;

export type ServiceKey = (typeof ADMIN_SERVICES)[number]["key"];
export const ALL_SERVICE_KEYS = ADMIN_SERVICES.map((service) => service.key);
// Temporary owner restriction. Keep services registered for future delegation.
export const SUPER_ADMIN_ONLY_SERVICES: readonly string[] = ["group_buy", "training"];
export function isSuperAdminOnlyService(key: string) {
  return SUPER_ADMIN_ONLY_SERVICES.includes(key);
}
export const ADMIN_SERVICE_OPTIONS = ADMIN_SERVICES.map(({ key, label }) => ({
  key,
  label,
  superAdminOnly: isSuperAdminOnlyService(key),
}));

export const DASHBOARD_ROUTE_SERVICE_MAP: Array<{
  prefix: string;
  serviceKey: ServiceKey;
}> = [
  { prefix: "/dashboard/warehouse", serviceKey: "warehouse" },
  { prefix: "/dashboard/business-performance", serviceKey: "business_finance" },
  { prefix: "/dashboard/group-buy", serviceKey: "group_buy" },
  { prefix: "/dashboard/website-faqs", serviceKey: "website_faqs" },
  { prefix: "/dashboard/training", serviceKey: "training" },
  { prefix: "/dashboard/support", serviceKey: "customer_support" },
  { prefix: "/dashboard/whatsapp", serviceKey: "whatsapp_performance" },
  {
    prefix: "/dashboard/invoicing/bank-accounts",
    serviceKey: "system_settings",
  },
  { prefix: "/dashboard/invoicing/payment-claims", serviceKey: "invoicing" },
  { prefix: "/dashboard/invoicing/receipts", serviceKey: "invoicing" },
  { prefix: "/dashboard/intelligence", serviceKey: "supplier_intelligence" },
  { prefix: "/dashboard/consultations", serviceKey: "consultations" },
  {
    prefix: "/dashboard/body-camera-enquiries",
    serviceKey: "body_camera_solutions",
  },
  { prefix: "/dashboard/social-studio", serviceKey: "social_studio" },
  { prefix: "/dashboard/partners", serviceKey: "partner_platform" },
  { prefix: "/dashboard/procurement", serviceKey: "procurement" },
  { prefix: "/dashboard/corporate-sourcing", serviceKey: "corporate_gifts" },
  { prefix: "/dashboard/corporate-gifts", serviceKey: "corporate_gifts" },
  { prefix: "/dashboard/pay-supplier", serviceKey: "pay_supplier" },
  { prefix: "/dashboard/shipping-only/deliveries", serviceKey: "deliveries" },
  { prefix: "/dashboard/shipping-only", serviceKey: "shipping_only" },
  { prefix: "/dashboard/verify-supplier", serviceKey: "verify_supplier" },
  { prefix: "/dashboard/pay-small-small", serviceKey: "pay_small_small" },
  { prefix: "/dashboard/vehicles", serviceKey: "store_mgt" },
  { prefix: "/dashboard/store/warranty", serviceKey: "warranty_claims" },
  { prefix: "/dashboard/store", serviceKey: "store_mgt" },
  { prefix: "/dashboard/store-sales", serviceKey: "store_mgt" },
  { prefix: "/dashboard/customer-accounts", serviceKey: "customer_accounts" },
  { prefix: "/dashboard/refunds", serviceKey: "refunds" },
  { prefix: "/dashboard/affiliate-program", serviceKey: "payout_requests" },
  { prefix: "/dashboard/affiliates", serviceKey: "payout_requests" },
  { prefix: "/dashboard/affiliate-payouts", serviceKey: "payout_requests" },
  { prefix: "/dashboard/payout-requests", serviceKey: "payout_requests" },
  { prefix: "/dashboard/invoicing", serviceKey: "invoicing" },
  { prefix: "/dashboard/admin", serviceKey: "admin_mgt" },
  { prefix: "/dashboard/shipping-plans", serviceKey: "shipping_plans" },
  { prefix: "/dashboard/exchange-rates", serviceKey: "exchange_rates" },
  { prefix: "/dashboard/service-charges", serviceKey: "exchange_rates" },
  { prefix: "/dashboard/blog", serviceKey: "blog_management" },
  { prefix: "/dashboard/settings", serviceKey: "system_settings" },
  { prefix: "/dashboard", serviceKey: "dashboard" },
];

export function isSuperAdminStatus(status?: string | null) {
  return status === "superadmin" || status === "L1";
}

export const SUPER_ADMIN_ONLY_ROUTE_PREFIXES = [
  "/dashboard/marketing",
  "/dashboard/group-buy",
  "/dashboard/training",
] as const;

export function isSuperAdminOnlyPath(pathname: string) {
  return SUPER_ADMIN_ONLY_ROUTE_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix),
  );
}

export function hasServiceAccess(
  serviceKey: ServiceKey,
  userStatus?: string | null,
  serviceKeys: string[] = [],
) {
  if (isSuperAdminStatus(userStatus)) return true;
  if (isSuperAdminOnlyService(serviceKey)) return false;
  if (serviceKeys.includes("procurement_buying")) return serviceKey === "procurement" || serviceKey === "procurement_buying";
  if (serviceKeys.includes("procurement_warehouse")) return serviceKey === "procurement" || serviceKey === "procurement_warehouse" || (serviceKey === "warehouse" && serviceKeys.includes("warehouse"));
  if (serviceKey === "procurement" && serviceKeys.includes("procurement_funding")) return true;
  if (
    serviceKeys.includes("system_settings") &&
    ["admin_mgt", "shipping_plans", "exchange_rates"].includes(serviceKey)
  )
    return true;
  return serviceKeys.includes(serviceKey);
}

export function getRequiredServiceForPath(pathname: string): ServiceKey | null {
  if (pathname.startsWith("/dashboard/profile")) {
    return null;
  }

  const match = DASHBOARD_ROUTE_SERVICE_MAP.filter((item) =>
    pathname.startsWith(item.prefix),
  ).sort((a, b) => b.prefix.length - a.prefix.length)[0];
  return match?.serviceKey ?? null;
}

const SERVICE_DEFAULT_ROUTE_MAP = Object.fromEntries(
  ADMIN_SERVICES.map(({ key, defaultRoute }) => [key, defaultRoute]),
) as Record<ServiceKey, string>;

export function getFirstAllowedDashboardRoute(
  userStatus?: string | null,
  serviceKeys: string[] = [],
) {
  if (isSuperAdminStatus(userStatus)) return "/dashboard";
  if (serviceKeys.some(k=>["procurement_buying","procurement_warehouse","procurement_funding"].includes(k))) return "/dashboard/procurement";

  for (const serviceKey of ALL_SERVICE_KEYS) {
    if (hasServiceAccess(serviceKey, userStatus, serviceKeys)) {
      return SERVICE_DEFAULT_ROUTE_MAP[serviceKey];
    }
  }

  return null;
}
