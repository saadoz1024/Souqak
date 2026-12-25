import { shopperPermits } from "../membership.ts";
import {
  call, createRoute, invalid, isKey, isRevision, record, refuse, saudiMobile, saudiPostalCode, saudiShortAddress, text, unexpected, wrong,
  type Errors, type FieldError, type Resolve, type Result, type Shopper,
} from "./own-records.ts";

const permission = "shopper.address.own";

/** Most addresses one person can keep. The database holds the limit, in souqak.add_address. */
export const addressLimit = 20;

export const regions = [
  "riyadh", "makkah", "madinah", "eastern", "qassim", "hail", "tabuk", "northern-borders", "jazan", "najran",
  "bahah", "jawf", "asir",
] as const;
export const buildingTypes = ["villa", "apartment", "office", "other"] as const;
export const deliverySpeeds = ["standard", "express", "same-day"] as const;

/** What the person typed. An order keeps exactly this. */
export type AddressFields = {
  country: "SA";
  firstName: string;
  lastName: string;
  region: typeof regions[number];
  city: string;
  district: string | null;
  /** Number of the building or unit, such as 19-A. */
  building: string | null;
  buildingType: typeof buildingTypes[number];
  postalCode: string;
  phone: string;
  /** May have several lines. */
  fullAddress: string;
  /** Of the Saudi National Address, as ABCD1234. Null: the person gave none. */
  shortAddress: string | null;
};
export type Address = AddressFields & { id: string; revision: string; isDefault: boolean;
  /** The name of the address, such as "Office". */
  label?: string | null };

const texts = { firstName: 100, lastName: 100, city: 100, district: 100, building: 40, fullAddress: 500 } as const;
const optional: ReadonlySet<string> = new Set(["district", "building"]);
const known = [...Object.keys(texts), "country", "region", "buildingType", "postalCode", "phone", "shortAddress", "isDefault", "label"];

/** Whether every address needs its short address. A page asks this too, so that the form can say it. */
export const shortAddressRequired = (env: Record<string, string | undefined> = process.env) =>
  env.SOUQAK_NATIONAL_ADDRESS_REQUIRED === "1";

const oneOf = (list: readonly string[], value: unknown) => typeof value === "string" && list.includes(value);

/** Without `shortAddress` in the input the fields have none either, and a change keeps the saved one. */
export function validateAddress(input: unknown, shortNeeded = shortAddressRequired()):
  { fields: Record<string, string | null>; isDefault: boolean | undefined; label?: string | null } | { errors: Errors } {
  const given = record(input);
  if (!given) return { errors: { address: "invalid" } };
  const errors: [string, FieldError][] = unexpected(given, known);
  const fields: Record<string, string | null> = {};

  for (const [key, limit] of Object.entries(texts)) {
    const checked = text(given[key], limit, key === "fullAddress");
    if ("value" in checked) fields[key] = checked.value;
    else if (checked.error === "required" && optional.has(key)) fields[key] = null;
    else errors.push([key, checked.error]);
  }
  for (const [key, value] of Object.entries({
    country: given.country === "SA" ? "SA" : null,
    region: oneOf(regions, given.region) ? given.region as string : null,
    buildingType: oneOf(buildingTypes, given.buildingType) ? given.buildingType as string : null,
    postalCode: saudiPostalCode(given.postalCode),
    phone: saudiMobile(given.phone),
  })) {
    if (value) fields[key] = value;
    else errors.push([key, wrong(given[key])]);
  }
  const { shortAddress: short, isDefault } = given;
  const empty = short === undefined || short === null || typeof short === "string" && !short.trim();
  const code = empty ? null : saudiShortAddress(short);
  if (empty ? shortNeeded : !code) errors.push(["shortAddress", empty ? "required" : "invalid"]);
  else if (short !== undefined) fields.shortAddress = code;
  if (isDefault !== undefined && typeof isDefault !== "boolean") errors.push(["isDefault", "invalid"]);
  // Left out, an address keeps the name it has. An empty one takes the name away.
  const named = given.label === undefined || given.label === null ? null : text(given.label, 40, false);
  if (named && "error" in named && named.error !== "required") errors.push(["label", named.error]);

  return errors.length ? { errors: Object.fromEntries(errors) } : { fields, isDefault: isDefault as boolean | undefined,
    ...(given.label !== undefined && { label: named && "value" in named ? named.value : null }) };
}

/** The default first, then the newest. */
export type Book = { addresses: Address[] };
const book = (answer: Record<string, unknown>) => ({ addresses: answer.addresses as Address[] });

export async function listAddresses({ accountId, query }: Shopper): Promise<Result<Book>> {
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  return call(query, "SELECT souqak.read_addresses() AS answer", [], book);
}

/** `key` is a new random UUID per "add" and becomes the id, so a double click adds one address.
 * The first address becomes the default, whatever the switch says. Answers with the whole book. */
export async function addAddress({ accountId, query }: Shopper, key: unknown, input: unknown):
  Promise<Result<Book>> {
  if (!isKey(key)) return invalid({ key: wrong(key) });
  const checked = validateAddress(input);
  if ("errors" in checked) return invalid(checked.errors);
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  if (checked.label !== undefined) return call(query, "SELECT souqak.add_named_address($1::uuid,$2::jsonb,$3::boolean,$4::text) AS answer",
    [key, JSON.stringify(checked.fields), checked.isDefault ?? false, checked.label], book);
  return call(query, "SELECT souqak.add_address($1::uuid,$2::jsonb,$3::boolean) AS answer",
    [key, JSON.stringify(checked.fields), checked.isDefault ?? false], book);
}

/** Edit, make default or delete. `revision` is the version the person was looking at. The default moves
 * when another address takes it, or to the newest one left when it is deleted. Answers with the whole book. */
export async function changeAddress({ accountId, query }: Shopper, id: unknown, action: unknown, revision: unknown,
  input?: unknown): Promise<Result<Book>> {
  if (!oneOf(["edit", "default", "delete"], action)) return invalid({ action: wrong(action) });
  if (!isKey(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: wrong(revision) });
  let fields: string | null = null;
  let isDefault: boolean | null = null;
  let label: string | null | undefined;
  if (action === "edit") {
    const checked = validateAddress(input);
    if ("errors" in checked) return invalid(checked.errors);
    fields = JSON.stringify(checked.fields);
    isDefault = checked.isDefault ?? null;
    label = checked.label;
  } else if (input !== undefined) return invalid({ address: "not_supported" });
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  if (label !== undefined) return call(query, "SELECT souqak.edit_named_address($1::uuid,$2::bigint,$3::jsonb,$4::boolean,$5::text) AS answer",
    [id, revision, fields, isDefault, label], book);
  return call(query, "SELECT souqak.change_address($1::uuid,$2::bigint,$3,$4::jsonb,$5::boolean) AS answer",
    [id, revision, action, fields, isDefault], book);
}

export type Delivery = {
  method: "pickup" | "shipping";
  speed: typeof deliverySpeeds[number] | null;
  /** Null for pickup. */
  address: AddressFields | null;
  billing: AddressFields;
};

/**
 * The delivery choice of an order, with full copies of the chosen addresses. For piece 5: call it first, inside the
 * order's transaction and with that transaction's `query`, save the value in the order, and stop when it is not ok.
 *   { method: "pickup", billing: { id, revision } }
 *   { method: "shipping", speed: "standard", address: { id, revision }, billing: { id, revision } }
 * The revisions are the ones on the person's screen, so an address that changed since answers "stale" with its
 * `field`. The price of each speed comes from piece 11.
 */
export async function copyDelivery({ accountId, query }: Shopper, input: unknown): Promise<Result<Delivery>> {
  const choice = record(input);
  if (!choice) return invalid({ delivery: "invalid" });
  const { method } = choice;
  if (method !== "pickup" && method !== "shipping") return invalid({ method: wrong(method) });
  const shipping = method === "shipping";
  const errors = unexpected(choice, shipping ? ["method", "billing", "speed", "address"] : ["method", "billing"]);
  if (shipping && !oneOf(deliverySpeeds, choice.speed)) errors.push(["speed", wrong(choice.speed)]);
  const values: unknown[] = [method];
  for (const key of ["address", "billing"]) {
    if (key === "address" && !shipping) {
      values.push(null, null);
      continue;
    }
    const chosen = record(choice[key]);
    if (chosen && isKey(chosen.id) && isRevision(chosen.revision)) values.push(chosen.id, chosen.revision);
    else errors.push([key, wrong(choice[key])]);
  }
  if (errors.length) return invalid(Object.fromEntries(errors));
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  return call(query, "SELECT souqak.copy_delivery($1,$2::uuid,$3::bigint,$4::uuid,$5::bigint) AS answer", values,
    answer => ({
      method, speed: shipping ? choice.speed as Delivery["speed"] : null,
      address: answer.address as AddressFields | null, billing: answer.billing as AddressFields,
    }));
}

/** GET and POST on the book, POST on one address. */
export function createAddressBook(resolve: Resolve, origin: string) {
  return createRoute(resolve, origin, {
    read: async (shopper, search) => search.size ? invalid({ search: "not_supported" }) : listAddresses(shopper),
    write: async (shopper, input, id) => {
      const extra = unexpected(input, id === undefined ? ["key", "address"] : ["action", "revision", "address"]);
      if (extra.length) return invalid(Object.fromEntries(extra));
      return id === undefined ? addAddress(shopper, input.key, input.address)
        : changeAddress(shopper, id, input.action, input.revision, input.address);
    },
  });
}
