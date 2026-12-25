import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { MailMessage } from "../lib/server/integrations.ts";
import { createOutbox, notSent } from "../lib/server/outbox.ts";

// The rules of claiming are in the database: see tests/outbox.mjs.
const row = (id: number, more: object = {}) => ({ id, claim: `claim-${id}`, channel: "email", address: `p${id}@example.com`,
  language: null, titleAr: "عنوان", titleEn: "Title", textAr: "نص", textEn: "Text", ...more });

/** A database that hands out these rows and remembers the marks. */
function fakeDatabase(rows: { channel: string }[], failingMarks = 0) {
  const marks: string[] = [];
  const asked: unknown[] = [];
  return { marks, asked, async query(sql: string, values: unknown[] = []) {
    if (sql.includes("claim_outbox")) {
      asked.push(values[0]);
      const next = rows.findIndex(({ channel }) => (values[0] as string[]).includes(channel));
      return { rows: [{ notice: next < 0 ? null : rows.splice(next, 1)[0] }], rowCount: 1 };
    }
    if (failingMarks-- > 0) throw Error("The database is away");
    marks.push([/mark_outbox_(\w+)/.exec(sql)![1], ...values].join(" "));
    return { rows: [], rowCount: 1 };
  } };
}
const mailer = (send: (message: MailMessage) => Promise<void>) => ({ send, ready: async () => true });
const quiet = (t: TestContext) => {
  const lines: string[] = [];
  t.mock.method(console, "error", (...parts: unknown[]) => { lines.push(parts.join(" ")); });
  return lines;
};

test("each person gets their language, and both in a mail until they choose", async () => {
  const mails: MailMessage[] = [], texts: string[][] = [];
  const database = fakeDatabase([row(1), row(2, { language: "ar" }), row(3, { language: "en" }),
    row(4, { channel: "sms", address: "+966500000004" }), row(5, { channel: "sms", address: "+966500000005", language: "en" })]);
  const outbox = createOutbox({ smsPerDay: 10, query: database.query, mail: mailer(async message => { mails.push(message); }),
    sms: { send: async (...sent) => { texts.push(sent); } } });
  assert.deepEqual(await outbox.sendDue(), { sent: 5, later: 0, failed: 0 });
  assert.deepEqual(mails, [
    { to: "p1@example.com", subject: "عنوان · Title", text: "نص\n\nText\n" },
    { to: "p2@example.com", subject: "عنوان", text: "نص\n" },
    { to: "p3@example.com", subject: "Title", text: "Text\n" }]);
  assert.deepEqual(texts, [["+966500000004", "سوقك: نص"], ["+966500000005", "Souqak: Text"]]);
  assert.deepEqual(database.marks, [1, 2, 3, 4, 5].map(id => `sent ${id} claim-${id}`));
});

test("a channel without a company is not asked for, and without any the database is left alone", async () => {
  const database = fakeDatabase([row(1, { channel: "sms" })]);
  assert.deepEqual(await createOutbox({ smsPerDay: 10, query: database.query, mail: mailer(async () => {}), sms: null }).sendDue(),
    { sent: 0, later: 0, failed: 0 });
  await createOutbox({ smsPerDay: 10, query: database.query, mail: null, sms: null }).sendDue();
  assert.deepEqual(database.asked, [["email"]]);
});

test("a failure is marked as the adapter said, an unknown one as unanswered, and the log holds nothing private", async t => {
  const lines = quiet(t);
  const errors = [notSent("SMTP_451", "later"), notSent("SMTP_550", "refused"), notSent("SMTP_ETIMEDOUT", "unanswered"),
    Object.assign(Error("p4@example.com"), { code: "p4@example.com" }), null];
  const database = fakeDatabase([1, 2, 3, 4, 5].map(id => row(id)));
  const outbox = createOutbox({ smsPerDay: 10, query: database.query, mail: mailer(async () => { throw errors.shift(); }), sms: null });
  assert.deepEqual(await outbox.sendDue(), { sent: 0, later: 1, failed: 4 });
  assert.deepEqual(database.marks.map(mark => mark.split(" ")[3]), ["later", "refused", "unanswered", "unanswered", "unanswered"]);
  assert.equal(lines.length, 5);
  assert.doesNotMatch(lines.join("\n"), /example\.com|Text|Title|claim/);
});

test("a company that is down is left alone for this round, the other one goes on", async t => {
  quiet(t);
  const database = fakeDatabase([1, 2, 3, 4, 5].map(id => row(id)).concat([row(6, { channel: "sms" }), row(7, { channel: "sms" })]));
  let tries = 0;
  const outbox = createOutbox({ smsPerDay: 10, query: database.query, sms: { send: async () => {} },
    mail: mailer(async () => { tries++; throw notSent("SMTP_ESOCKET", "later"); }) });
  assert.deepEqual(await outbox.sendDue(), { sent: 2, later: 3, failed: 0 });
  assert.equal(tries, 3);
});

test("a mark that fails is repeated, the message is not", async () => {
  let sends = 0;
  const mail = mailer(async () => { sends++; });
  const database = fakeDatabase([row(1)], 2);
  assert.equal((await createOutbox({ smsPerDay: 10, query: database.query, mail, sms: null }).sendDue()).sent, 1);
  assert.deepEqual([sends, database.marks], [1, ["sent 1 claim-1"]]);
  const away = fakeDatabase([row(2), row(3)], 9);
  await assert.rejects(createOutbox({ smsPerDay: 10, query: away.query, mail, sms: null }).sendDue(), /The database is away/);
  assert.equal(sends, 2, "nothing more is sent while the database cannot remember it");
});

test("a round ends after its number of notices, or when the worker stops", async () => {
  const stop = new AbortController();
  const database = fakeDatabase([1, 2, 3, 4, 5].map(id => row(id)));
  let sends = 0;
  const outbox = createOutbox({ smsPerDay: 10, query: database.query, sms: null, mail: mailer(async () => { if (++sends === 3) stop.abort(); }) });
  assert.equal((await outbox.sendDue({ most: 2 })).sent, 2);
  assert.equal((await outbox.sendDue({ signal: stop.signal })).sent, 1);
});
