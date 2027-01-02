// How the products chosen in the vendor's list stand in the address: choose=<holder>.<number>.<number>. The holder stands
// for one person with one set of rights in one store (lib/server/vendor-product-choice.ts). Under another one the choice is empty.
export const choiceName = "choose";
/** Keeps the address short enough for every browser and proxy, sign-in included. */
export const choiceLimit = 100;
const form = /^[0-9a-f]{16}(?:-[0-9a-f]{32})?(?:\.[1-9][0-9]{0,14})+$/;

/** The choice as the address has it, or nothing when it is not one. Only for handing it on, such as through sign-in. */
export const writtenChoice = (value: unknown) => typeof value === "string" && form.test(value) ? value : "";

const everyNumber = (value: unknown) => [...new Set(writtenChoice(value).split(".").slice(1).map(Number))];

/** The numbers in it, whoever they were chosen by: each once, in the order of the choice, and no more than the limit. */
export const numbersIn = (value: unknown) => everyNumber(value).slice(0, choiceLimit);

/** The numbers that this holder has chosen. */
export const chosenNumbers = (value: unknown, holder: string) => writtenChoice(value).startsWith(holder + ".") ? numbersIn(value) : [];

/** Whether this holder's address has more numbers than are read. The page writes none like that, but a person can. */
export const readInPart = (value: unknown, holder: string) =>
  writtenChoice(value).startsWith(holder + ".") && everyNumber(value).length > choiceLimit;

export const choiceValue = (holder: string, numbers: readonly number[]) => numbers.length ? [holder, ...numbers].join(".") : "";

/** The same address with this choice in the place of its own. */
export function withChoice(address: string, choice: string) {
  const [path, search = ""] = address.split("?", 2);
  const params = new URLSearchParams(search);
  params.delete(choiceName);
  if (choice) params.set(choiceName, choice);
  return path + "?" + params;
}
