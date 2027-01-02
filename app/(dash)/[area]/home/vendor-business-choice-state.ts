import { chosenNumbers, readInPart, writtenChoice } from "./vendor-product-choice-address.ts";

type ChoiceStorage = Pick<Storage, "getItem" | "setItem">;
type ChoiceState = { session: string; generation: string | null; nextStore: string | null };
const key = "souqak-vendor-business-choice";

function read(storage: ChoiceStorage, session: string): ChoiceState {
  const saved = storage.getItem(key);
  let prior: ChoiceState | null = null;
  try {
    prior = JSON.parse(saved ?? "null");
  } catch {
    // A new visit has no pending switch.
  }
  if (prior?.session === session &&
    (prior.generation === null || /^[0-9a-f]{32}$/.test(prior.generation)) &&
    (prior.nextStore === null || typeof prior.nextStore === "string")) return prior;
  return { session, generation: null, nextStore: null };
}

export function chooseVendorBusiness(storage: ChoiceStorage, session: string, from: string | undefined, store: string) {
  if (from && from !== store) {
    storage.setItem(key, JSON.stringify({ ...read(storage, session), nextStore: store }));
  }
}

export function confirmVendorBusiness(storage: ChoiceStorage, session: string, store: string | null,
  newGeneration = () => crypto.randomUUID().replaceAll("-", "")): string | null {
  const prior = read(storage, session);
  if (prior.nextStore === null) return prior.generation;
  // Only a protected page for the chosen business completes a switch.
  const generation = prior.nextStore === store ? newGeneration() : prior.generation;
  storage.setItem(key, JSON.stringify({ session, generation, nextStore: null }));
  return generation;
}

export function pickAddressedProducts(values: readonly string[], holder: string, generation: string | null | undefined) {
  const value = values.length === 1 ? writtenChoice(values[0]) : "";
  const addressedHolder = value.split(".", 1)[0];
  // A fresh tab can still open a choice link for the same server-confirmed holder.
  const scoped = generation ? holder + "-" + generation
    : addressedHolder.startsWith(holder + "-") ? addressedHolder : holder;
  return {
    holder: scoped,
    numbers: generation === undefined ? [] : chosenNumbers(value, scoped),
    inPart: generation !== undefined && readInPart(value, scoped),
  };
}
