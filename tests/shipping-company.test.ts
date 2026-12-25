import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { isTrial, isTrialCompany, simulatedShippingCompany as company, type ShipmentRequest } from "../lib/server/shipping.ts";

const shipment = (key: string): ShipmentRequest => ({ key, order: "#ORD-1", store: "shop-a", pieces: 2,
  to: { name: "Test Person", address: "Example street 1", city: "Riyadh", shortAddress: null, phone: "+966500000000" } });

test("the same key is the same shipment, also side by side, and another key is another one", async () => {
  const key = randomUUID();
  const [first, second, later] = [...await Promise.all([1, 2].map(() => company.create(shipment(key)))), await company.create(shipment(key))];
  assert.deepEqual([second, later], [first, first]);
  assert.match(first!.number, /^SIM-[0-9A-Z]{12}$/);
  assert.notEqual((await company.create(shipment(randomUUID()))).number, first!.number);
});

test("cancelled once however often, and look changes nothing", async () => {
  const key = randomUUID(), asked = { key, reference: (await company.create(shipment(key))).reference };
  const before = await company.look(asked);
  assert.deepEqual([before.state, await company.look(asked)], ["registered", before]);
  assert.equal(await company.cancel(asked), "cancelled");
  const after = await company.look(asked);
  assert.equal(after.state, "cancelled");
  assert.equal(await company.cancel(asked), "cancelled");
  assert.deepEqual(await company.look(asked), after);
});

test("the label is a readable PDF that says it is a trial, and names nobody", async () => {
  const key = randomUUID(), { reference } = await company.create(shipment(key));
  const label = await company.label({ key, reference });
  assert.ok("bytes" in label && label.type === "application/pdf");
  const text = Buffer.from(label.bytes).toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4\n") && text.endsWith("%%EOF\n") && text.includes("TRIAL - NOT FOR SHIPPING"));
  // Every place in the table points at its object, or a reader has to repair the file.
  const places = [...text.matchAll(/^(\d{10}) 00000 n $/gm)].map(([, at]) => text.slice(Number(at), Number(at) + 7));
  assert.deepEqual(places, [1, 2, 3, 4, 5].map(n => `${n} 0 obj`));
  assert.equal(text.slice(Number(text.match(/startxref\n(\d+)/)![1])).slice(0, 4), "xref");
  for (const secret of ["Test Person", "+966500000000", "Example street"]) assert.ok(!text.includes(secret));
});

test("only the two invented companies and their numbers are a trial", () => {
  assert.deepEqual([company, { ...company, name: "test" }, { ...company, name: "example-express" }].map(isTrialCompany), [true, true, false]);
  assert.deepEqual(["SIM-0123456789AB", "EX123456789SA", "XSIM-1"].map(isTrial), [true, false, false]);
});
