// A SAMPLE of the people of a store, in memory. It stands in for database functions that do not exist yet, in the shape
// agreed with Backend on 23 December 2026. Only for tools/app-local.mjs and tests: every person is invented.
import { randomUUID } from "node:crypto";
import { matching, oneOf, optional, readFields, revision, text, uuid } from "../../lib/server/coupons-reviews-http.ts";
import { areas, readTeamAddress, roles, withLevel } from "../../lib/vendor-team.ts";

const no = code => ({ ok: false, code }), wrong = errors => ({ ok: false, code: "invalid", errors });
// Proposed. Saad decides what each role may do.
const levels = {
  manager: Object.fromEntries(areas.map(({ key }) => [key, "change"])),
  orders: { orders: "change", messages: "change", products: "see", customers: "see" },
  products: { products: "change", coupons: "change", reports: "see" },
  support: { messages: "change", orders: "see", customers: "see" },
  accountant: { money: "see", reports: "see", orders: "see" },
  assistant: { products: "see", orders: "see", customers: "see", messages: "see" },
};
export const rightsOf = role => areas.reduce((all, area) => withLevel(area, all, levels[role][area.key] ?? "none"), []).sort();
const same = (a, b) => a.length === b.length && [...a].sort().every((name, i) => name === [...b].sort()[i]);

const hour = 3_600_000, day = 24 * hour;
const first = [
  ["أحمد العتيبي", "manager", "active", 2 * hour], ["سارة المطيري", "orders", "active", day], ["خالد الحربي", "products", "active", 3 * day],
  ["محمد الشهري", "support", "inactive", 5 * day], ["فاطمة الزهراني", "accountant", "active", 7 * day], ["عبدالله الدوسري", "assistant", "active", 7 * day],
];
const given = ["نورة", "فهد", "ريم", "سلطان", "هند", "ماجد"], family = ["القحطاني", "الغامدي", "السبيعي"];
const rest = Array.from({ length: 18 }, (_, n) => [`${given[n % 6]} ${family[n % 3]}`, roles[1 + n % 5], [4, 9, 15].includes(n) ? "inactive" : n === 17 ? "invited" : "active", n === 17 ? null : (8 + n) * day]);

/** `me`: the account of the store's owner. `now` for the times of the last sign-in. */
export function sampleTeam({ store, me, people = [...first, ...rest], now = Date.now() }) {
  const team = people.map(([name, role, status, ago], n) => ({
    id: randomUUID(), account: n ? null : me, name, email: `person${n + 1}@example.test`, phone: `+96650000${String(n + 1).padStart(4, "0")}`, role: n ? role : "owner",
    permissions: [2, 8, 12].includes(n) ? withLevel(areas[5], rightsOf(role), role === "products" ? "none" : "see") : rightsOf(role),
    status, lastSignInAt: ago === null ? null : new Date(now - ago).toISOString(), owner: n === 0, revision: 1,
    ...(status === "invited" && { expiresAt: new Date(now - day).toISOString() }),
  }));
  const keys = new Map();
  const custom = one => !one.owner && !same(one.permissions, rightsOf(one.role));
  const view = ({ account, ...one }, member) => ({ ...one, custom: custom(one), me: account === member.accountId, revision: String(one.revision),
    ...(one.expiresAt && { expired: Date.parse(one.expiresAt) <= Date.now() }) });
  // The real rights vendor.team.* do not exist yet. Here everybody who may change the store may change its team.
  const may = member => member.merchantId === store && member.memberships.some(({ permissions }) => permissions.includes("vendor.store.write"));
  const phone = optional(matching(/^\+9665\d{8}$/)), role = oneOf(...roles);
  const rules = { edit: { name: text(100), phone, role }, rights: { permissions: list => Array.isArray(list) && list.length && list.every(name => rightsOf("manager").includes(name)) ? { value: [...new Set(list)] } : { error: list?.length ? "invalid" : "required" } }, start: {}, stop: {}, renew: {}, remove: {} };

  return {
    async list(member, input) {
      if (!may(member)) return no("denied");
      const { search, role, status, page, size } = readTeamAddress(new URLSearchParams(Object.entries(input).filter(([, value]) => value)));
      const words = search.toLocaleLowerCase();
      const found = team.filter(one => (!role || one.role === role) && (!status || one.status === status)
        && (!words || [one.name, one.email, one.phone && "0" + one.phone.slice(4)].some(part => part?.toLocaleLowerCase().includes(words))));
      const count = wanted => team.filter(one => one.status === wanted).length;
      return { ok: true, value: {
        people: found.slice((page - 1) * size, page * size).map(one => view(one, member)), total: found.length, page: Number(page), size: Number(size),
        counts: { all: team.length, active: count("active"), inactive: count("inactive"), invited: count("invited"), custom: team.filter(custom).length },
        roles: roles.map(key => ({ key, permissions: rightsOf(key) })), may: { invite: true, manage: true },
      } };
    },
    async add(member, input) {
      const read = readFields(input, { key: uuid, name: text(100), email: matching(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/), phone, role, status: oneOf("active", "inactive") });
      if (read.fields) return wrong(read.fields);
      if (!may(member)) return no("denied");
      const { key, email, status: _later, ...values } = read.values;
      if (keys.has(key)) return { ok: true, value: { person: view(keys.get(key), member) } };
      if (team.some(one => one.email.toLowerCase() === email.toLowerCase())) return no("taken");
      const one = { id: randomUUID(), expiresAt: new Date(Date.now() + 14 * day).toISOString(), phone: null, ...values, email, permissions: rightsOf(values.role), status: "invited", lastSignInAt: null, owner: false, revision: 1 };
      keys.set(key, one);
      team.unshift(one);
      return { ok: true, value: { person: view(one, member) } };
    },
    async change(member, id, { action, ...input }) {
      if (!Object.hasOwn(rules, action)) return wrong({ action: "invalid" });
      const read = readFields(input, { revision, ...rules[action] });
      if (read.fields) return wrong(read.fields);
      if (!may(member)) return no("denied");
      const one = team.find(one => one.id === id);
      if (!one) return no("missing");
      const { revision: seen, ...values } = read.values;
      if (seen !== String(one.revision)) return no("stale");
      if (one.account === member.accountId) return no("own");
      if (one.owner) return no("last_owner");
      if (action === "renew" && one.status !== "invited") return no("stale");
      if (action === "renew") one.expiresAt = new Date(Date.now() + 14 * day).toISOString();
      if (action === "remove") { team.splice(team.indexOf(one), 1); return { ok: true, value: { person: null } }; }
      if (action === "edit" && values.role !== one.role) one.permissions = rightsOf(values.role);
      if (action === "edit") one.phone = values.phone ?? null;
      Object.assign(one, values, action === "stop" && { status: "inactive" }, action === "start" && { status: "active" });
      one.revision++;
      return { ok: true, value: { person: view(one, member) } };
    },
  };
}
