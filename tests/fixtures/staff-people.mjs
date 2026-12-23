// Souqak's team and invented applications for it to work on, made by the server's own functions. They join the people of
// test-people.mjs. For tests and local screen checks.
import { randomUUID } from "node:crypto";
import { readApplication, saveApplication, sendApplication, startApplication } from "../../lib/server/applications.ts";
import { decideApplication, openApplication } from "../../lib/server/staff.ts";

export const rights = { read: ["staff.application.read"], decide: ["staff.application.read", "staff.application.review"], other: ["staff.support.read"] };
/** teamOne and teamTwo decide, teamReads only reads, teamOther works on something else.
 * teamLeaves decides until a check takes the right away. */
const cast = { teamOne: rights.decide, teamTwo: rights.decide, teamReads: rights.read, teamOther: rights.other, teamLeaves: rights.decide };

export const good = result => {
  if (!result.ok) throw Error("Test application: " + JSON.stringify(result));
  return result.value;
};

/** `home` comes from openTestPeople. `upload(person, name)` answers the id of a stored file; without it a file has only a name. */
export async function addTeam({ as, addPerson, database, people }, upload = nameOnly) {
  const reach = accountId => ({ accountId, query: (sql, values) => database.query({ personId: accountId }, sql, values),
    transaction: work => database.transaction({ personId: accountId }, work) });
  for (const [name, granted] of Object.entries(cast)) {
    const { accountId } = await addPerson(name);
    await as(null, "INSERT INTO souqak.staff VALUES ($1,true,$2)", [accountId, granted]);
  }
  const staff = name => ({ ...reach(people[name].accountId), granted: cast[name] });
  let count = 0;

  /** A person with an application that was just sent. `daysAgo` moves the sending back. The person is `people[name]`. */
  async function apply(name, { store = "متجر ركن الورق", kind = "vendor", link = "team-shop-" + ++count, documents = ["السجل التجاري.pdf"], daysAgo = 0, by, upload: put = upload } = {}) {
    const person = reach((by ? people[by] : await addPerson(name)).accountId);
    let mine = good(await startApplication(person, kind));
    const steps = {
      person: { fullName: "ليان المثال", phone: "+966500000000", language: "ar" }, activities: ["supplies", "home"],
      store: { name: store, link, description: "دفاتر وأقلام وورق تغليف للمكاتب والمدارس، مع توصيل داخل الرياض." },
      address: { country: "sa", postalCode: "12345", city: "الرياض", buildingType: "office", buildingNumber: "19", fullAddress: "حي المثال، شارع العينة" },
    };
    for (const [step, value] of Object.entries(steps)) mine = good(await saveApplication(person, mine.id, mine.revision, step, value));
    const ids = [];
    for (const file of documents) ids.push(await put(person, file));
    mine = good(await saveApplication(person, mine.id, mine.revision, "documents", ids));
    mine = good(await sendApplication(person, mine.id, mine.revision, true));
    if (daysAgo) {
      await as(null, "UPDATE service_private.applications SET sent_at=sent_at - make_interval(days => $2) WHERE id=$1", [mine.id, daysAgo]);
      await as(null, "UPDATE service_private.history SET at=at - make_interval(days => $2) WHERE about_id=$1", [mine.id, daysAgo]);
    }
    return { ...mine, link, person };
  }
  /** The applicant corrects one step and sends again, as after a question. */
  async function resend({ id, person }) {
    let mine = good(await readApplication(person));
    mine = good(await saveApplication(person, id, mine.revision, "activities", ["home"]));
    return good(await sendApplication(person, id, mine.revision, true));
  }
  /** Many applications at once, for a second page. Copies of the oldest one with a store of their own. Only the list reads them. */
  async function fill(count, status) {
    await as(null, "INSERT INTO souqak.identities (user_id) SELECT 'copy-' || n FROM generate_series(1, $1::int) n", [count]);
    await as(null, `INSERT INTO service_private.applications (person, kind, status, steps, sent_steps, sent_at)
      SELECT 'copy-' || n, one.kind, $2, one.steps || own.step, one.sent_steps || own.step, now() - make_interval(days => 60 + n)
      FROM (SELECT * FROM service_private.applications WHERE sent_steps IS NOT NULL ORDER BY sent_at LIMIT 1) one, generate_series(1, $1::int) n,
        LATERAL (SELECT jsonb_build_object('store', one.steps->'store' || jsonb_build_object('name', 'متجر مثال ' || n, 'link', 'copy-' || n)) AS step) own`, [count, status]);
  }
  return {
    apply, resend, fill, staff, reach, people,
    decide: async (name, one, action, reason) => decideApplication(staff(name), one.id, one.revision, action, reason),
    open: async (name, id) => good(await openApplication(staff(name), id)),
    own: async one => good(await readApplication(one.person)),
    lines: async (id, action) => as(null, "SELECT actor, revision::int, note, at FROM service_private.history WHERE about_id=$1 AND action=$2 ORDER BY id", [id, action]),
    stores: async link => (await as(null, "SELECT count(*)::int AS n FROM souqak.stores WHERE id=$1", [link]))[0].n,
    setRights: (name, granted) => as(null, "UPDATE souqak.staff SET permissions=$2 WHERE user_id=$1", [people[name].accountId, granted]),
  };
}

async function nameOnly({ query }, name) {
  const keys = [randomUUID(), randomUUID()], place = [null, "application-document", null];
  const ask = async (sql, values) => {
    const { answer } = (await query(sql, values)).rows[0];
    if (answer.outcome !== "ok") throw Error("Test document: " + JSON.stringify(answer));
    return answer;
  };
  await ask("SELECT souqak.begin_upload($1,$2,$3,$4,$5,1000) AS answer", [...keys, ...place]);
  const { file } = await ask("SELECT souqak.finish_upload($1,$2,$3,$4,$5,$6,$7::jsonb) AS answer", [...keys, ...place, "f-" + randomUUID(),
    JSON.stringify({ name, mediaType: "application/pdf", width: null, height: null, bytes: 1000, sha256: "a".repeat(64) })]);
  return file.id;
}
