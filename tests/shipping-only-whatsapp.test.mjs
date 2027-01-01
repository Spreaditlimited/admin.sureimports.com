import test from "node:test";
import assert from "node:assert/strict";
import fs from 'node:fs';
import ts from 'typescript';
import * as contacts from '../lib/whatsapp.ts';
const exported={};
const code=ts.transpileModule(fs.readFileSync(new URL('../lib/shipping-only-whatsapp.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
new Function('exports','require',code)(exported,id=>{if(id==='./whatsapp')return contacts;throw Error('Unexpected dependency: '+id);});
const {shippingRequestWhatsApp}=exported;
test("shipping contact uses Nigerian local and international number formats", () => {
  for (const number of ["0803 123 4567", "+234 803 123 4567"])
    assert.equal(
      new URL(shippingRequestWhatsApp(number, "SL123").href).pathname,
      "/2348031234567",
    );
  assert.equal(
    new URL(shippingRequestWhatsApp("+44 7700 900123", "SL123").href).pathname,
    "/447700900123",
  );
});
test("chat message includes the request reference and is safely encoded", () => {
  const href = shippingRequestWhatsApp(
    "+2348031234567",
    "SL123 & request",
  ).href;
  const url = new URL(href);
  assert.equal(url.hostname, "wa.me");
  assert.ok(url.searchParams.get("text").includes("SL123 & request"));
  assert.ok(!href.includes(" & "));
});
test("invalid or missing contacts do not create broken links", () => {
  for (const number of [null, undefined, "", "unknown", "123"])
    assert.equal(shippingRequestWhatsApp(number, "SL123"), null);
});
