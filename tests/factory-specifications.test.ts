import assert from "node:assert/strict";
import { test } from "node:test";
import { demoData, demoMemberships } from "../lib/demo-data.ts";
import { readDemo } from "../lib/demo-policy.ts";

const member = demoMemberships[0];
const actor = { userId: member.userId, merchantId: member.merchantId };
const command = { action: "factory.request.specifications.read", id: "request-bags" };
const requiredGrants = [
  "demo.factory.home.read",
  "demo.factory.requests.list",
  "demo.factory.request.specifications.read",
];
const granted = { ...member, permissions: requiredGrants };

function read(input: unknown, memberships = [granted], data = demoData) {
  return readDemo(actor, memberships, data, input, false);
}

function bagsReply() {
  const requests = demoData.tabs.factory.find(tab => tab.id === "requests");
  const bags = requests?.items.find(item => item.id === command.id);
  assert.ok(bags?.factorySpecifications);
  const { sizes, color, fabric, print } = bags.factorySpecifications;
  return {
    requestId: command.id,
    date: bags.date,
    factorySpecifications: {
      sizes,
      color: { ar: color.ar, en: color.en },
      fabric: { ar: fabric.ar, en: fabric.en },
      print: { ar: print.ar, en: print.en },
    },
  };
}

test("demo membership can read the specifications for request-bags", () => {
  assert.deepEqual(readDemo(actor, demoMemberships, demoData, command, false), bagsReply());
});

test("specifications read returns only the request date, ID and approved specification fields", () => {
  const expected = bagsReply();
  const specs = expected.factorySpecifications;
  const factory = demoData.tabs.factory.map(tab => ({
    ...tab,
    items: tab.items.map(item => tab.id === "requests" && item.id === command.id ? {
      ...item,
      internalNote: "synthetic row extra",
      factorySpecifications: {
        ...specs,
        internalNote: "synthetic specifications extra",
        color: { ...specs.color, internalNote: "synthetic translation extra" },
        fabric: { ...specs.fabric, internalNote: "synthetic translation extra" },
        print: { ...specs.print, internalNote: "synthetic translation extra" },
      },
    } : item),
  }));
  assert.deepEqual(read(command, [granted], { ...demoData, tabs: { ...demoData.tabs, factory } }), expected);
});

test("a known request without specifications returns its ID and date with null specifications", () => {
  assert.deepEqual(read({ ...command, id: "r1" }), {
    requestId: "r1",
    date: "2026-12-13",
    factorySpecifications: null,
  });
});

test("specifications read requires exactly two own data fields, action and id", () => {
  for (const [label, input] of [
    ["missing id", { action: command.action }],
    ["missing action", { id: command.id }],
    ["wrong action", { ...command, action: "factory.home.read" }],
    ["non-string id", { ...command, id: 1 }],
    ["empty id", { ...command, id: "" }],
    ["extra field", { ...command, period: "30d" }],
    ["symbol field", { ...command, [Symbol("extra")]: true }],
    ["non-enumerable extra field", Object.defineProperty({ ...command }, "extra", { value: true })],
    ["inherited id", Object.assign(Object.create({ id: command.id }), { action: command.action })],
    ["inherited action", Object.assign(Object.create({ action: command.action }), { id: command.id })],
    ["accessor id", { action: command.action, get id() { return command.id; } }],
    ["accessor action", { id: command.id, get action() { return command.action; } }],
  ] as const) {
    assert.equal(read(input), null, label);
  }
});

test("specifications read rejects missing IDs and IDs outside the factory requests tab", () => {
  for (const id of ["missing-request", "quote-bags", "p1", "notice-bags"]) {
    assert.equal(read({ ...command, id }), null, id);
  }
});

test("specifications read requires an active membership in the dataset's merchant", () => {
  const foreignActor = { ...actor, merchantId: "merchant-b" };
  assert.equal(readDemo(null, [granted], demoData, command, false), null);
  assert.equal(read(command, []), null);
  assert.equal(read(command, [{ ...granted, active: false }]), null);
  assert.equal(read(command, [{ ...granted, merchantId: foreignActor.merchantId }]), null);
  assert.equal(readDemo(foreignActor, [{ ...granted, ...foreignActor }], demoData, command, false), null);
});

test("specifications read requires each of the three grants independently", () => {
  for (const omitted of requiredGrants) {
    const permissions = requiredGrants.filter(grant => grant !== omitted);
    assert.equal(read(command, [{ ...granted, permissions }]), null, omitted);
  }
});

test("factory home lists the request without a specifications field", () => {
  const home = readDemo(actor, demoMemberships, demoData, { action: "factory.home.read" }, false);
  assert.ok(home && "tabs" in home);
  const requests = home.tabs.find(tab => tab.id === "requests");
  assert.ok(requests?.items.some(item => item.id === command.id));
  for (const tab of home.tabs) {
    for (const item of tab.items) {
      assert.equal("factorySpecifications" in item, false, item.id);
    }
  }
});
