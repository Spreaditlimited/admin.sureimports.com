const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = process.cwd();
const ts = require(path.join(root, "node_modules/typescript"));
const base = "app/(dashboard)/dashboard/procurement/components/";
function harness() {
  const slots = [];
  let index = 0,
    pending = [];
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: { ...props, children },
    }),
    useState(initial) {
      const i = index++;
      if (!(i in slots))
        slots[i] = typeof initial === "function" ? initial() : initial;
      return [
        slots[i],
        (value) => {
          slots[i] = typeof value === "function" ? value(slots[i]) : value;
        },
      ];
    },
    useRef(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = { current: initial };
      return slots[i];
    },
    useEffect(fn, deps) {
      const i = index++;
      if (!slots[i] || deps.some((d, j) => d !== slots[i].deps[j])) {
        pending.push(() => {
          slots[i]?.cleanup?.();
          const cleanup = fn();
          slots[i] = { deps, cleanup };
        });
      }
    },
    useDeferredValue: (value) => value,
  };
  const h = {
    react,
    render(component, props = {}) {
      index = 0;
      h.tree = component(props);
      walk(h.tree, (node) => {
        if (node.props?.ref && ["form", "dialog"].includes(node.type)) {
          const ref = node.props.ref;
          if (!ref.current)
            ref.current =
              node.type === "dialog"
                ? {
                    open: false,
                    showModal() {
                      this.open = true;
                    },
                    close() {
                      this.open = false;
                      queueMicrotask(() => this.props.onClose?.());
                    },
                  }
                : {
                    appendChild() {},
                    requestSubmit(submitter) {
                      h.submission = this.props.onSubmit({
                        preventDefault() {},
                        nativeEvent: { submitter },
                        currentTarget: this,
                      });
                    },
                  };
          ref.current.props = node.props;
        }
      });
      return h.tree;
    },
    async flush() {
      for (const fn of pending.splice(0)) fn();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
  return h;
}
function walk(node, visit) {
  if (!node) return;
  if (Array.isArray(node)) {
    node.forEach((n) => walk(n, visit));
    return;
  }
  if (typeof node === "object") {
    visit(node);
    walk(node.props?.children, visit);
  }
}
function find(tree, match) {
  let result;
  walk(tree, (n) => {
    if (!result && match(n)) result = n;
  });
  return result;
}
function text(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node !== "object") return String(node);
  if (Array.isArray(node)) return node.map(text).join(" ");
  return text(node.props?.children);
}
function load(file, h, mocks) {
  const result = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      },
    }).outputText,
  )(result, (name) => {
    if (name === "react")
      return { __esModule: true, default: h.react, ...h.react };
    if (name in mocks) return mocks[name];
    if (name === "@/components/warehouse/useWarehouseConfirmation") return { useWarehouseConfirmation: () => ({ confirm: async () => true, confirmationDialog: null }) };
    if (name === "@prisma/client") return { PrismaClient: class {} };
    if (name === "lucide-react")
      return new Proxy({}, { get: (_, key) => String(key) });
    if (name === "@/lib/shippingPresentation")
      return {
        shippingOptionLabel: () => "Normal shipping",
        destinationLabel: (x) => x,
        shippingMethodLabel: (x) => x,
      };
    if (name === "@/lib/productUrl") return { normalizeProductUrl: (x) => x };
    if (name === "@/lib/getTimeDifference")
      return { getTimeDifference: () => "Just now" };
    if (name === "@/lib/whatsapp")
      return {
        normalizeWhatsAppNumber: () => null,
        buildWhatsAppUrl: () => "",
      };
    return { __esModule: true, default: name };
  });
  return result.default;
}
const order = {
  id: 1,
  pidOrder: "LOCAL-APPROVAL-UI",
  pidUser: "LOCAL-CUSTOMER",
  orderName: "Synthetic approval review",
  orderNumber: 2001,
  status: "pending",
  destinationCountry: "Nigeria",
  shippingPlan: "Normal",
  currencyType: "USD",
  orderCategory: "General",
  shippingAddress: "Local review only",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  user: {
    pidUser: "LOCAL-CUSTOMER",
    userFirstname: "Local",
    userLastname: "Customer",
    userEmail: "local@example.invalid",
  },
  claimedByAdmin: null,
};
async function setup({ deepLink = false, reply, hold = false } = {}) {
  const original = {
    window: global.window,
    document: global.document,
    FormData: global.FormData,
    fetch: global.fetch,
  };
  const events = new Map(),
    navigation = [],
    replacements = [],
    messages = [],
    posts = [];
  let release;
  let params = new URLSearchParams(
    "status=pending" + (deepLink ? "&pidOrder=" + order.pidOrder : ""),
  );
  global.window = {
    addEventListener(type, fn) {
      events.set(type, [...(events.get(type) || []), fn]);
    },
    removeEventListener(type, fn) {
      events.set(
        type,
        (events.get(type) || []).filter((x) => x !== fn),
      );
    },
    dispatchEvent(event) {
      for (const fn of events.get(event.type) || []) fn(event);
    },
    setInterval() {
      return 1;
    },
    clearInterval() {},
    setTimeout() {},
  };
  global.document = {
    addEventListener() {},
    removeEventListener() {},
    createElement() {
      return { remove() {} };
    },
  };
  global.FormData = class {
    constructor() {
      this.values = new Map();
    }
    append(k, v) {
      this.values.set(k, v);
    }
    set(k, v) {
      this.values.set(k, v);
    }
    get(k) {
      return this.values.get(k) || null;
    }
  };
  const notices = {
    info: () => {},
    warning: (m) => messages.push(m),
    error: (m) => messages.push(m),
    success: (m) => messages.push(m),
    loading: () => 1,
    dismiss: () => {},
  };
  let countFetches = 0;
  global.fetch = async (url, options) => {
    if (String(url).startsWith("/api/get-data/order-many"))
      return { ok: true, json: async () => [order] };
    if (String(url).startsWith("/api/get-data/procurement-count")) {
      countFetches++;
      return { ok: true, json: async () => ({ pendingOrderCount: 1 }) };
    }
    if (String(url).startsWith("/api/get-data/procurement-product-data"))
      return {
        ok: true,
        json: async () =>
          new Proxy(
            {
              productsGetAll: [
                {
                  id: 1,
                  pidProduct: "LOCAL-PRODUCT",
                  productName: "Synthetic product",
                  productPrice: "10",
                  productQuantity: "1",
                  productWeight: "1",
                  productInfo: "",
                  productLink: "https://example.invalid",
                  productCategory: "General",
                },
              ],
              operationalActuals: null,
              currencyType: "USD",
              currencyName: "Dollar",
              currencyLogo: "$",
              shippingPlanName: "Normal shipping",
              destinationCountry: "Nigeria",
              deviceShipping: null,
            },
            { get: (target, key) => (key in target ? target[key] : 0) },
          ),
      };
    if (url === "/api/status-processing/procurement") {
      posts.push(options.body);
      if (hold)
        await new Promise((resolve) => {
          release = resolve;
        });
      if (reply instanceof Error) throw reply;
      return {
        ok: reply?.ok ?? true,
        json: async () => reply?.body ?? { statusx: "SUCCESS" },
      };
    }
    throw Error("Unexpected request: " + url);
  };
  const navigationMocks = {
    useSearchParams: () => params,
    useRouter: () => ({
      push: (p) => navigation.push(p),
      replace: (p) => replacements.push(p),
      refresh: () => {},
    }),
  };
  const parent = harness();
  const component = load(base + "OrdersBoxProcurement.tsx", parent, {
    "next/navigation": navigationMocks,
    sonner: { toast: notices },
    "@/lib/AuthContext": { useAuth: () => ({ user: { userStatus: "L2" } }) },
  });
  parent.render(component);
  await parent.flush();
  parent.render(component);
  await parent.flush();
  if (!deepLink) {
    find(
      parent.tree,
      (n) => n.type === "button" && text(n).includes("View order"),
    ).props.onClick();
    parent.render(component);
    await parent.flush();
  } else {
    parent.render(component);
    await parent.flush();
  }
  const dialog = find(parent.tree, (n) => n.type === "dialog").props.ref
    .current;
  assert.equal(dialog.open, true);
  const tableNode = find(
    parent.tree,
    (n) => String(n.type) === "./TableProcurementProducts",
  );
  assert(tableNode);
  const child = harness();
  const table = load(base + "TableProcurementProducts.tsx", child, {
    "next/navigation": navigationMocks,
    sonner: { toast: notices },
    "@/app/hooks/useNavigationWithAlert": {
      useNavigationWithAlert: () => (p, kind, message) => {
        navigation.push(p);
        messages.push(message);
        params = new URLSearchParams(p.split("?")[1]);
      },
    },
  });
  child.render(table, tableNode.props);
  await child.flush();
  child.render(table, tableNode.props);
  find(
    child.tree,
    (n) => n.type === "input" && n.props.id === "confirm",
  ).props.onChange({ target: { checked: true } });
  child.render(table, tableNode.props);
  const counter = harness();
  const counterComponent = load(base + "CounterBoxProcurement.tsx", counter, {
    "next/navigation": navigationMocks,
  });
  counter.render(counterComponent);
  await counter.flush();
  assert.equal(countFetches, 1);
  return {
    parent,
    component,
    child,
    table,
    props: tableNode.props,
    dialog,
    navigation,
    replacements,
    messages,
    posts,
    get countFetches() {
      return countFetches;
    },
    async approve() {
      find(
        child.tree,
        (n) => n.type === "button" && text(n).trim() === "Approve Order",
      ).props.onClick();
      child.render(table, tableNode.props);
      find(
        child.tree,
        (n) => n.type === "button" && text(n).trim() === "Confirm",
      ).props.onClick();
      return child.submission;
    },
    release() {
      release();
    },
    cleanup() {
      Object.assign(global, original);
    },
  };
}
for (const deepLink of [false, true])
  test(
    "successful approval closes the workspace, returns to Pending and confirms buyer handover" +
      (deepLink ? " for a linked order" : ""),
    async () => {
      const x = await setup({ deepLink });
      try {
        await x.approve();
        await x.parent.flush();
        x.parent.render(x.component);
        assert.equal(x.dialog.open, false);
        assert.equal(
          find(x.parent.tree, (n) => n.type === "dialog")
            .props.children.flat(Infinity)
            .filter(Boolean).length,
          0,
        );
        assert.deepEqual(x.navigation, [
          "/dashboard/procurement?status=pending",
        ]);
        assert.deepEqual(
          x.replacements,
          [],
          "Native close must not overwrite success navigation",
        );
        const banner = find(x.parent.tree, (n) => n.props?.role === "status");
        assert(banner);
        assert.match(text(banner), /Order approved successfully/);
        assert.match(text(banner), /buyer to claim and take over purchasing/);
        assert.match(text(banner), /2001/);
        assert(x.messages.some((m) => m.includes("Buyers can now claim")));
        assert.equal(x.posts.length, 1);
        assert.equal(
          x.posts[0].get("newStatus"),
          "approved",
          "Return to Pending must not revert the order status",
        );
        assert.equal(
          x.countFetches,
          2,
          "Refresh counts once after same-URL approval",
        );
      } finally {
        x.cleanup();
      }
    },
  );
for (const reply of [
  {
    ok: false,
    body: { statusx: "ACTION_FAILED", message: "Payment still unconfirmed" },
  },
  { ok: false, body: { statusx: "SUCCESS" } },
  new Error("Connection interrupted"),
])
  test(
    "failed approval keeps the order workspace open and gives no success feedback: " +
      (reply.message || reply.body.statusx),
    async () => {
      const x = await setup({ reply });
      try {
        await x.approve();
        await x.parent.flush();
        x.parent.render(x.component);
        assert.equal(x.dialog.open, true);
        assert.equal(x.navigation.length, 0);
        assert.equal(
          find(x.parent.tree, (n) => n.props?.role === "status"),
          undefined,
        );
        x.child.render(x.table, x.props);
        assert.equal(
          find(x.child.tree, (n) => n.type === "fieldset").props.disabled,
          false,
        );
        assert.equal(x.countFetches, 1);
      } finally {
        x.cleanup();
      }
    },
  );
test("a second submit during an approval does not send a second request", async () => {
  const x = await setup({ hold: true });
  try {
    const pending = x.approve();
    await new Promise((resolve) => setImmediate(resolve));
    x.child.render(x.table, x.props);
    const form = find(x.child.tree, (n) => n.type === "form");
    assert.equal(form.props["aria-busy"], true);
    assert.equal(
      find(x.child.tree, (n) => n.type === "fieldset").props.disabled,
      true,
    );
    await form.props.onSubmit({
      preventDefault() {},
      nativeEvent: { submitter: { value: "approved" } },
      currentTarget: form.props.ref.current,
    });
    assert.equal(x.posts.length, 1);
    x.release();
    await pending;
    assert.equal(x.dialog.open, false);
  } finally {
    x.cleanup();
  }
});
