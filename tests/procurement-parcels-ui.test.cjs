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
    useCallback: (fn) => fn,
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
    "React",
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
  }, h.react);
  return result.default;
}

test("saving supplier parcels resets the form, preserves separate parcels and retains entries on failure", async () => {
  const h = harness();
  const previous = { fetch: global.fetch, window: global.window, FormData: global.FormData };
  const fixture = {
    revision: 1, orderNumber: 2004, purchasingState: 'ACTIVE',
    roles: { buyer: true, reviewer: false, warehouse: false, canFund: false }, role: 'buyer',
    doc: { source: [{ id: 'P1', name: 'Bottles', quantity: '60', estimatedUnit: '3.2', currency: 'USD', info: '' }, { id: 'P2', name: 'Boxes', quantity: '40', estimatedUnit: '4.5', currency: 'USD', info: '' }], original: { domesticEstimateUsd: '5' }, draft: { lines: [], domestic: [], note: '' }, shipments: [], budgets: [], currentVersion: 0, budgetState: 'APPROVED', warehouseVerified: null, measurements: null },
    funding: { state: 'FUNDED', payments: [], dueRmb: '0' }, receipts: [], events: [], currentCnyPerUsd: '7', receiptReview: { separatePlans: false },
  };
  let acceptConfirmation = true;
  let confirmationCalls = 0;
  let pendingConfirmation;
  const mockPolicy = { calculateBudget: () => null, compareCustomerCosts: () => { throw Error('not needed'); } };
  const Component = load(base + 'OperationsPanel.tsx', h, {
    '@/components/warehouse/useWarehouseConfirmation': { useWarehouseConfirmation: () => ({ confirm: async () => { confirmationCalls++; return pendingConfirmation ? new Promise(resolve => { pendingConfirmation.resolve = resolve; }) : acceptConfirmation; }, confirmationDialog: null }) },
    '@/lib/procurement/confirmation': { procurementConfirmation: (action, details) => ({ title: action, description: action, confirmLabel: 'Confirm', details }) },
    '@/lib/AuthContext': { useAuth: () => ({ user: {} }) },
    '@/lib/accessControl': { hasServiceAccess: () => false },
    '@/lib/procurement/operations-policy': mockPolicy,
    sonner: { toast: { success() {}, error() {} } },
  });
  let fail = false;
  global.window = { setInterval: () => 1, clearInterval() {}, dispatchEvent() {} };
  global.FormData = class { constructor(form) { this.values = form.values; } get(key) { return this.values[key]; } };
  global.fetch = async (_, options = {}) => {
    if (options.method === 'POST') {
      if (fail) return Response.json({ message: 'Not saved' }, { status: 409 });
      const body = JSON.parse(options.body);
      assert.equal(body.action, 'add_shipment');
      assert.equal('supplier' in body.shipment, false);
      assert.equal('dispatchedAt' in body.shipment, false);
      fixture.doc.shipments.push({ ...body.shipment, id: 'S' + (fixture.doc.shipments.length + 1), receipts: {} });
      fixture.revision++;
      return Response.json({ message: 'Saved' });
    }
    return Response.json(fixture);
  };
  const render = () => h.render(Component, { pidOrder: 'fixture' });
  const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); };
  try {
    render(); await h.flush(); render();
    find(h.tree, n => n.type === 'button' && text(n).trim() === 'Arrivals').props.onClick();
    render();
    const parcelForm = () => find(h.tree, n => n.type === 'form' && String(n.props.key).startsWith('new-'));
    const submit = async values => { parcelForm().props.onSubmit({ preventDefault() {}, currentTarget: { values } }); await settle(); render(); };
    const choose = id => { find(h.tree, n => n.type === 'select' && n.props['aria-label'] === 'Select a product for this parcel').props.onChange({ target: { value: id } }); render(); };
    assert.equal(find(h.tree, n => n.type === 'input' && n.props.name === 'courier'), undefined);
    choose('P1'); choose('P2');
    assert.ok(find(h.tree, n => n.type === 'input' && n.props.name === 'courier'));
    const firstKey = parcelForm().props.key;
    acceptConfirmation = false;
    await submit({ courier: 'SF', tracking: 'SF001', 'quantity:P1': '30', 'quantity:P2': '10' });
    assert.equal(fixture.doc.shipments.length, 0, 'cancelling confirmation must not save');
    assert.equal(parcelForm().props.key, firstKey, 'cancelling must retain the form');
    acceptConfirmation = true;
    pendingConfirmation = {};
    const callsBeforePending = confirmationCalls;
    await submit({ courier: 'SF', tracking: 'SF001', 'quantity:P1': '30', 'quantity:P2': '10' });
    await submit({ courier: 'SF', tracking: 'SF001', 'quantity:P1': '30', 'quantity:P2': '10' });
    assert.equal(confirmationCalls, callsBeforePending + 1, 'duplicate clicks must not open another confirmation');
    assert.equal(fixture.doc.shipments.length, 0, 'no save before explicit confirmation');
    pendingConfirmation.resolve(true);
    pendingConfirmation = undefined;
    await settle(); render();
    assert.equal(fixture.doc.shipments.length, 1);
    assert.notEqual(parcelForm().props.key, firstKey);
    choose('P1'); choose('P2');
    // A cancelled next parcel also leaves the saved first parcel intact.
    acceptConfirmation = false;
    await submit({ supplier: 'Supplier one', courier: 'SF', tracking: 'SF001', date: '2027-01-02', 'quantity:P1': '30', 'quantity:P2': '10' });
    assert.notEqual(parcelForm().props.key, firstKey);
    assert.equal(fixture.doc.shipments[0].items.length, 2);
    assert.match(text(h.tree), /Add another supplier parcel/);
    assert.ok(find(h.tree, n => n.type === 'input' && n.props.name === 'courier'));
    acceptConfirmation = true;
    await submit({ supplier: 'Supplier two', courier: 'YTO', tracking: 'YTO002', date: '2027-01-02', 'quantity:P1': '30', 'quantity:P2': '' });
    assert.equal(fixture.doc.shipments.length, 2);
    assert.equal(fixture.doc.shipments[1].items.length, 1);
    assert.match(text(h.tree), /SF001/);
    assert.match(text(h.tree), /YTO002/);
    choose('P2');
    const keyBeforeFailure = parcelForm().props.key;
    fail = true;
    await submit({ supplier: 'Supplier three', courier: 'YTO', tracking: 'YTO003', date: '2027-01-02', 'quantity:P2': '30' });
    assert.equal(parcelForm().props.key, keyBeforeFailure);
    assert.equal(fixture.doc.shipments.length, 2);
  } finally { Object.assign(global, previous); }
});

test('admin cancellation requires a modal with refund amounts and cancelling it sends no request', async () => {
  const h = harness(), previous = global.fetch;
  let accepted = false, writes = 0, modal;
  const Component = load('components/procurement/CancellationPanel.tsx', h, {
    '@/components/warehouse/useWarehouseConfirmation': { useWarehouseConfirmation: () => ({ confirm: async copy => { modal = copy; return accepted; }, confirmationDialog: null }) },
  });
  global.fetch = async (_, options = {}) => {
    if (options.method === 'POST') { writes++; return Response.json({ message: 'Cancelled' }); }
    return Response.json({ token: 'fixture', feePercent: '2', amounts: [{ currency: 'NGN', gross: '10000', fee: '200', net: '9800' }] });
  };
  const render = () => h.render(Component, { pidOrder: 'fixture', admin: true });
  try {
    render();
    find(h.tree, node => node.type === 'button' && text(node).trim() === 'Review cancellation').props.onClick();
    render(); await h.flush(); render();
    const boxes = [];
    walk(h.tree, node => { if (node.type === 'input' && node.props.type === 'checkbox') boxes.push(node); });
    boxes.at(-1).props.onChange({ target: { checked: true } }); render();
    const cancelButton = () => find(h.tree, node => node.type === 'button' && text(node).includes('Confirm cancellation'));
    assert.ok(cancelButton());
    await cancelButton().props.onClick(); render();
    assert.equal(writes, 0);
    assert.match(JSON.stringify(modal.details), /9800 refund/);
    accepted = true;
    await cancelButton().props.onClick(); render();
    assert.equal(writes, 1);
    assert.match(text(h.tree), /Order cancelled/);
  } finally { global.fetch = previous; }
});

test('recording buyer funding requires explicit confirmation with amount and reference', async () => {
  const h = harness();
  const previous = { fetch: global.fetch, window: global.window, FormData: global.FormData };
  let accepted = false, writes = 0, modal;
  const budget = { version: 1, totalRmb: '100.00', cnyPerUsd: '7', draft: { lines: [], domestic: [], note: '' } };
  const fixture = { revision: 1, orderNumber: 2004, roles: { buyer: false, reviewer: true, warehouse: false, canFund: true }, role: 'reviewer',
    doc: { source: [], original: { domesticEstimateUsd: '5' }, draft: budget.draft, budgetState: 'APPROVED', budgets: [budget], currentVersion: 1, shipments: [], measurements: null, warehouseVerified: null },
    budget, funding: { state: 'UNFUNDED', dueRmb: '100.00', netRmb: '0.00', payments: [] }, receipts: [], events: [], currentCnyPerUsd: '7' };
  const Component = load(base + 'OperationsPanel.tsx', h, {
    '@/components/warehouse/useWarehouseConfirmation': { useWarehouseConfirmation: () => ({ confirm: async copy => { modal = copy; return accepted; }, confirmationDialog: null }) },
    '@/lib/procurement/confirmation': { procurementConfirmation: (action, details) => ({ title: action, details }) },
    '@/lib/procurement/operations-policy': { calculateBudget: () => null, compareCustomerCosts: () => { throw Error('no source'); } },
    '@/lib/AuthContext': { useAuth: () => ({ user: {} }) }, '@/lib/accessControl': { hasServiceAccess: () => false },
    sonner: { toast: { success() {}, error() {} } },
  });
  global.window = { setInterval: () => 1, clearInterval() {}, dispatchEvent() {} };
  global.FormData = class { constructor(form) { this.values = form.values; } get(key) { return this.values[key]; } };
  global.fetch = async (_, options = {}) => {
    if (options.method === 'POST') { writes++; const body = JSON.parse(options.body); assert.equal(body.action, 'record_funding'); assert.equal(body.amountRmb, '100'); return Response.json({ message: 'Recorded' }); }
    return Response.json(fixture);
  };
  const render = () => h.render(Component, { pidOrder: 'fixture' });
  const settle = async () => { for(let i=0;i<4;i++) await new Promise(resolve=>setImmediate(resolve)); render(); };
  try {
    render(); await h.flush(); render();
    find(h.tree, node => node.type === 'button' && text(node).trim() === 'Funding').props.onClick(); render();
    const submit = async () => { find(h.tree, node => node.type === 'form' && text(node).includes('Record funds already sent')).props.onSubmit({ preventDefault() {}, currentTarget: { values: { amountRmb: '100', reference: 'fixture-transfer' } } }); await settle(); };
    await submit(); assert.equal(writes, 0);
    assert.match(JSON.stringify(modal.details), /RMB 100/);
    assert.match(JSON.stringify(modal.details), /fixture-transfer/);
    accepted = true; await submit(); assert.equal(writes, 1);
  } finally { Object.assign(global, previous); }
});
