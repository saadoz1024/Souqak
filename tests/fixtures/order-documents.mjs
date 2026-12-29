// Invented documents of orders. The app cannot make one yet, so they are written straight into the test database.
/** `admin` runs one statement as the owner of the test database. */
export function orderDocuments(admin) {
  /** The team record of a store. Each person: [accountId, permissions]. Without it nobody sees a document. */
  const team = (store, people) => admin(`INSERT INTO team_private.state (merchant_id, payload) VALUES ($1,$2)
    ON CONFLICT (merchant_id) DO UPDATE SET payload = excluded.payload`, [store, JSON.stringify({ pending: [], events: [],
    members: people.map(([id, permissions]) => [id, { permissions, membershipVersion: "v1" }]) })]);
  /** state: ready, pending, failed, revoked or expired. `parent` is the order, or with `request` the factory request. */
  async function add(id, store, parent, state = "ready", { request = false } = {}) {
    const link = request ? [null, parent] : [parent, null];
    await admin("INSERT INTO souqak.documents (id, merchant_id, order_id, request_id) VALUES ($1,$2,$3,$4)", [id, store, ...link]);
    await admin(`INSERT INTO document_private.metadata (document_id, merchant_id, order_id, request_id, media_type, bytes, expires_at, retain_until)
      VALUES ($1,$2,$3,$4,'application/pdf',4321987,date_trunc('milliseconds', now()) + interval '1 day',
        date_trunc('milliseconds', now()) + interval '2 days')`, [id, store, ...link]);
    const set = change => admin(`UPDATE document_private.metadata SET ${change} WHERE document_id = $1`, [id]);
    if (state === "failed") await set("scan = 'failed'");
    if (["ready", "revoked", "expired"].includes(state)) await set("scan = 'clean', complete = true");
    if (state === "revoked") await set("revoked = true");
    if (state === "expired") await set("expires_at = date_trunc('milliseconds', now()) - interval '1 minute'");
  }
  return { team, add };
}
