/** The supplier's stored home, with the store of another address. A repeated store stays repeated, so that the home refuses it. */
export function supplierHomeAddress({ store }: Record<string, string | string[] | undefined>): string {
  const kept = new URLSearchParams([store ?? []].flat().filter((one, _, all) => one || all.length > 1).map(one => ["store", one]));
  return "/supplier/overview" + (kept.size ? "?" + kept : "");
}
