/** Two invented funds and a supplier, on top of openTestPeople: `reader` may read the messages of one fund,
 * `withoutMessages` may not, `twoFunds` has both funds, and `mill` is a supplier. */
export async function addInvestors(as, addPerson) {
  for (const [id, kind] of [["fund", "investor"], ["rival", "investor"], ["paper-mill", "supplier"]])
    await as(null, "INSERT INTO souqak.stores (id, active, kind) VALUES ($1,true,$2)", [id, kind]);
  for (const [name, stores, kind] of [["reader", ["fund"], "investor"], ["withoutMessages", ["fund"], "investor"], ["twoFunds", ["fund", "rival"], "investor"], ["mill", ["paper-mill"], "supplier"]]) {
    const { accountId } = await addPerson(name);
    for (const store of stores) await as(null, `INSERT INTO souqak.memberships
      SELECT $1, $2, true, array_agg(name) FROM souqak.permissions
      WHERE kind='business' AND split_part(name,'.',1) IN ($3,'business') AND ($4 OR name<>'business.message.read')`, [accountId, store, kind, name !== "withoutMessages"]);
  }
}
