// Which profile the address of the supplier's factory directory opens.
import type { FactoryProfile } from "./demo-discovery-contract.ts";

/** Only a factory of the list that was just read. Anything else, a repeated name included, opens the plain list. */
export const openedFactory = (factories: readonly FactoryProfile[], asked: string | string[] | undefined) =>
  typeof asked === "string" ? factories.find(({ id }) => id === asked)?.id ?? "" : "";
