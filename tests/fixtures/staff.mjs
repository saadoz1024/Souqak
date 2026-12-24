// Invented staff of the store test-one, as real rows. They go through the server's own functions, like real people:
// added by the owner, accepted by an account of their own, some stopped. Only the times are set by hand.
import { createHash, randomUUID } from "node:crypto";
import { acceptInvitation, addPerson, changePerson, listTeam } from "../../lib/server/vendor-team.ts";
import { privateActions } from "../../lib/membership.ts";

const first = [
  ["سارة المطيري", "orders", "active", 1], ["خالد الحربي", "products", "active", 3], ["محمد الشهري", "support", "inactive", 5],
  ["فاطمة الزهراني", "accountant", "active", 7], ["عبدالله الدوسري", "assistant", "active", 7],
];
const given = ["نورة", "فهد", "ريم", "سلطان", "هند", "ماجد"], family = ["القحطاني", "الغامدي", "السبيعي"];
const roles = ["orders", "products", "support", "accountant", "assistant"];
const rest = Array.from({ length: 18 }, (_, n) => [`${given[n % 6]} ${family[n % 3]}`, n === 6 ? "manager" : roles[n % 5],
  [4, 9, 15].includes(n) ? "inactive" : n === 17 ? "invited" : "active", 8 + n]);

/** The owner and 23 people. The newest is first in the list, after the owner. The last one is an expired invitation. */
export async function addStaff({ people: { vendor }, database, as }, store = "test-one") {
  const good = result => { if (!result.ok) throw Error("Test staff: " + JSON.stringify(result)); return result.value; };
  // The test people have a team record that names neither the owner nor any right. A real store gets both when it is approved.
  const permissions = [...privateActions].filter(name => /^(vendor|business\.message)\./.test(name)).sort();
  await as(null, "UPDATE team_private.state SET payload = payload || $2::jsonb WHERE merchant_id=$1", [store,
    JSON.stringify({ members: [[vendor.accountId, { membershipVersion: store + "-v1", permissions, manage: true, owner: true }]] })]);
  await as(null, "UPDATE team_private.people SET role='owner', name='أحمد العتيبي', phone='+966500000001', works_since=now() - interval '400 days' WHERE merchant_id=$1 AND account_id=$2",
    [store, vendor.accountId]);
  const identity = { personId: vendor.accountId, businessId: store };
  const owner = { accountId: vendor.accountId, merchantId: store, memberships: [{ userId: vendor.accountId, merchantId: store, active: true, permissions }],
    query: (sql, values) => database.query(identity, sql, values), transaction: work => database.transaction(identity, work) };

  for (const [n, [name, role, state, days]] of [...first, ...rest].entries()) {
    const email = `person${n + 2}@example.test`;
    let { person } = good(await addPerson(owner, { key: randomUUID(), name, email, phone: `05${String(n + 2).padStart(8, "0")}`, role, status: "active" }));
    if (state !== "invited") {
      const id = randomUUID();
      await as(null, "INSERT INTO souqak.identities (user_id) VALUES ($1)", [id]);
      await as(null, `INSERT INTO auth_private.accounts (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p)
        VALUES ($1, $2, decode(repeat('00',16),'hex'), decode(repeat('00',64),'hex'), 32768, 8, 1)`, [id, createHash("sha256").update(email).digest("hex")]);
      good(await acceptInvitation({ accountId: id, query: (sql, values) => database.query({ personId: id }, sql, values) }, person.id));
      const { people } = good(await listTeam(owner, { search: email }));
      person = people[0];
      // Some have their own permissions: without reports, or without customers.
      if ([1, 7, 11].includes(n)) ({ person } = good(await changePerson(owner, person.id, { action: "rights", revision: person.revision,
        permissions: person.permissions.filter(right => !["vendor.report.read", "vendor.customer.read"].includes(right)) })));
      if (state === "inactive") good(await changePerson(owner, person.id, { action: "stop", revision: person.revision }));
      await as(null, "INSERT INTO auth_private.history (account_id,event,at) VALUES ($1,'signed_in',now() - make_interval(days => $2))", [id, days]);
    }
    // The first of the list are the newest.
    await as(null, `UPDATE team_private.people SET created_at = now() - make_interval(mins => $2), works_since = CASE WHEN works_since IS NULL THEN NULL ELSE now() - interval '400 days' END,
      expires_at = CASE WHEN state='invited' THEN now() - interval '1 day' END WHERE id=$1`, [person.id, n + 1]);
  }
  return owner;
}
