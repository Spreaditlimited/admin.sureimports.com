const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const root = require("node:path").resolve(__dirname, ".."),
  ts = require(root + "/node_modules/typescript"),
  React = require(root + "/node_modules/react"),
  { renderToStaticMarkup } = require(root + "/node_modules/react-dom/server");
let data, index;
const contact = {
  name: "Example",
  phone: "08000000000",
  address: "Sample address",
  city: "Lagos",
  state: "Lagos",
};
const fixture = () => ({
  kind: "GENERAL",
  canBook: true,
  canEdit: true,
  bookingEnabled: true,
  items: [],
  jobs: [
    {
      id: "job",
      status: "QUOTED",
      reference: "ref",
      input: {
        pickup: contact,
        recipient: contact,
        description: "Watches",
        weightKg: 2,
        valueMinor: 8000000,
      },
      quoteTotalMinor: 705000,
      quoteExpiresAt: new Date(0).toISOString(),
      attemptedAt: null,
      trackingId: null,
    },
  ],
});
const icon = () => null;
const mocks = {
  react: {
    ...React,
    useState: (initial) => [
      index++ === 0
        ? data
        : typeof initial === "function"
          ? initial()
          : initial,
      () => {},
    ],
    useEffect: () => {},
    useCallback: (f) => f,
    useRef: (v) => ({ current: v }),
  },
  "react/jsx-runtime": require(root + "/node_modules/react/jsx-runtime"),
  "./FezTrackingDetails": { default: icon },
  "@/lib/ui/admin-buttons": {
    adminButtons: { primary: "primary", outline: "outline" },
  },
  "lucide-react": { Truck: icon, RefreshCw: icon, PackageCheck: icon },
  "@/lib/fez/states": { nigeriaStates: ["Lagos"] },
};
const c = {
  exports: {},
  require: (id) => {
    assert.ok(mocks[id], id);
    return mocks[id];
  },
  Date,
  Intl,
};
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync(
      root +
        "/app/(dashboard)/dashboard/store-sales/components/ShopFezPanel.tsx",
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    },
  ).outputText,
  c,
);
const render = () => {
  index = 0;
  return renderToStaticMarkup(
    React.createElement(c.exports.default, {
      orderId: "DELIVERY-1",
      status: "GENERAL",
      initialOpen: true,
    }),
  );
};
data = fixture();
let html = render();
assert.match(html, /Quote expired/);
assert.match(html, /Get a fresh Fez quote/);
assert.ok(!html.includes("Confirm and book Fez delivery"));
console.log("PASS expired quote shows renewal and hides charge approval");
data = fixture();
data.jobs[0].quoteExpiresAt = new Date(Date.now() + 1800000).toISOString();
html = render();
assert.match(html, /Quote ready/);
assert.match(html, /Confirm and book Fez delivery/);
assert.ok(!html.includes("Get a fresh Fez quote"));
console.log("PASS fresh quote shows approval");
data = fixture();
data.canEdit = false;
data.canBook = false;
html = render();
assert.ok(!html.includes("Get a fresh Fez quote"));
console.log("PASS read-only interface cannot renew quote");
// Keep the delivery list and the detail panel consistent as quotes expire.
mocks["./DeliveryBookingStart"] = { default: icon };
mocks["../../store-sales/components/ShopFezPanel"] = { default: icon };
mocks.react.useState = (initial) => {
  const position = index++;
  return [
    position === 0
      ? data
      : position === 5
        ? false
        : typeof initial === "function"
          ? initial()
          : initial,
    () => {},
  ];
};
const listContext = {
  exports: {},
  require: (id) => {
    assert.ok(mocks[id], id);
    return mocks[id];
  },
  Date,
};
vm.runInNewContext(
  ts.transpileModule(
    fs.readFileSync(
      root +
        "/app/(dashboard)/dashboard/shipping-only/deliveries/DeliveryWorkspace.tsx",
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    },
  ).outputText,
  listContext,
);
const renderList = () => {
  index = 0;
  return renderToStaticMarkup(React.createElement(listContext.exports.default));
};
data = [
  {
    orderId: "DELIVERY-1",
    status: "QUOTED",
    quoteExpiresAt: new Date(0).toISOString(),
  },
];
assert.match(renderList(), /Quote expired/);
data[0].quoteExpiresAt = new Date(Date.now() + 1800000).toISOString();
assert.match(renderList(), /Quote ready/);
console.log(
  "PASS recent delivery list distinguishes expired and current quotes",
);
