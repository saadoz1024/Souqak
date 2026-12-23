// One invented person for each state of a vendor's application, made by the same server functions that the
// app uses. They join the people of test-people.mjs. For tests and local screen checks.
import { randomUUID } from "node:crypto";
import { readApplication, saveApplication, sendApplication, startApplication } from "../../lib/server/applications.ts";
import { decideApplication } from "../../lib/server/staff.ts";

const steps = {
  person: { fullName: "Test Vendor", phone: "+966500000000", language: "ar" },
  activities: ["home"],
  store: { name: "بيت الخشب", description: "متجر تجريبي" },
  address: { country: "sa", postalCode: "12345", city: "Riyadh", buildingType: "office", fullAddress: "Example street 1" },
};
export const reasons = {
  more: "السجل التجاري منتهٍ. أرسل نسخة سارية.",
  refused: "نشاط المتجر غير مدعوم في سوقك حاليًا.",
};
/** Each name with what the staff decided, or how far the person came alone. */
export const applicants = {
  applicantNew: "started", applicantDraft: "draft", applicantChecking: "submitted",
  applicantMore: "ask", applicantRefused: "refuse", applicantApproved: "approve",
};

const good = result => {
  if (!result.ok) throw Error("Test application: " + JSON.stringify(result));
  return result.value;
};

/** One document, as the server saves it once the content is stored. There is no content here, only the file's name. */
async function addDocument({ query }, name) {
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

/** `addPerson`, `as` and `database` come from openTestPeople. Answers what a test needs to change a state later. */
export async function addApplicants({ as, addPerson, database }) {
  const reach = accountId => ({ accountId, query: (sql, values) => database.query({ personId: accountId }, sql, values),
    transaction: work => database.transaction({ personId: accountId }, work) });
  const granted = ["staff.application.read", "staff.application.review"];
  const reviewer = await addPerson("reviewer");
  await as(null, "INSERT INTO souqak.staff VALUES ($1,true,$2)", [reviewer.accountId, granted]);
  const staff = { ...reach(reviewer.accountId), granted };

  for (const [name, state] of Object.entries(applicants)) {
    const person = reach((await addPerson(name)).accountId);
    let mine = good(await startApplication(person, "vendor"));
    if (state === "started") continue;
    const link = "wood-" + state;
    for (const [step, value] of Object.entries({ ...steps, store: { ...steps.store, link } }))
      mine = good(await saveApplication(person, mine.id, mine.revision, step, value));
    if (state === "draft") continue;
    mine = good(await saveApplication(person, mine.id, mine.revision, "documents", [await addDocument(person, "licence.pdf")]));
    mine = good(await sendApplication(person, mine.id, mine.revision));
    if (state === "submitted") continue;
    good(await decideApplication(staff, mine.id, mine.revision, state, { ask: reasons.more, refuse: reasons.refused }[state]));
  }
  return { staff, reach, read: async accountId => good(await readApplication(reach(accountId))) };
}
