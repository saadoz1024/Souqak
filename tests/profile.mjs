// Profile, readable email address and phone codes on embedded PostgreSQL. Run with: node --test tests/profile.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createPostgresAccountStore } from "../lib/server/account-store.ts";
import { createStoredAuth } from "../lib/server/auth.ts";
import {
  confirmPhone, editProfile, readProfile, rememberEmail, requestPhoneCode,
} from "../lib/server/profile.ts";
import { start } from "./fixtures/people-lists.mjs";

const full = { fullName: "متسوق سوقك", country: "SA", language: "ar", birthDate: "2000-02-29" };
const empty = { fullName: null, country: null, language: null, birthDate: null, phone: null, email: null, interests: null };
const [first, second] = ["+966500000001", "+966500000002"];

test("profile", async t => {
  const { db, admin, person, a, b } = await start(t, new PGlite());
  const sent = [];
  const send = async (phone, code) => { sent.push({ phone, code }); };
  const read = async (who = a) => {
    const answer = await readProfile(who);
    assert.ok(answer.ok, JSON.stringify(answer));
    return answer.value.profile;
  };
  const edit = async (input, who = a) => editProfile(who, (await read(who)).revision, input);
  /** Asks for a code and returns what a person then has: the key of the browser and the code from the message. */
  async function ask(phone = first, who = a) {
    const key = randomUUID();
    assert.deepEqual(await requestPhoneCode(who, send, key, phone), { ok: true, value: { phone } });
    const message = sent.at(-1);
    assert.equal(message.phone, phone);
    return { key, code: message.code };
  }
  const other = code => String((Number(code) + 1) % 1_000_000).padStart(6, "0");
  const lines = () => admin("SELECT account_id, actor, action, fields FROM souqak.shopper_history WHERE record='profile' ORDER BY id");
  const codeError = error => ({ ok: false, code: "invalid", errors: { code: error } });
  /** An hour later, for everybody. */
  const later = () => admin("DELETE FROM auth_private.budgets");
  async function clear() {
    await edit({ phone: null, birthDate: null });
    await later();
  }

  await t.test("a confirmed account has an empty profile with the day it began", async () => {
    const { since, revision, ...rest } = await read();
    assert.deepEqual([rest, revision], [empty, "1"]);
    assert.match(since, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.ok(Math.abs(Date.now() - Date.parse(since)) < 600_000, since);
    // An account that is older than the profiles has no day, and says so.
    await admin("UPDATE souqak.shopper_profiles SET since=NULL WHERE account_id=$1", [b.accountId]);
    assert.equal((await read(b)).since, null);
  });

  await t.test("an edit changes only the given fields, and an equal one changes nothing", async () => {
    const saved = await edit(full);
    assert.deepEqual(saved.value.profile, { ...empty, ...full, revision: "2", since: saved.value.profile.since });
    assert.deepEqual(await read(), saved.value.profile);
    const named = (await edit({ fullName: "Sample Shopper" })).value.profile;
    assert.deepEqual(named, { ...saved.value.profile, fullName: "Sample Shopper", revision: "3" });
    const before = await lines();
    for (const same of [{}, { fullName: "Sample Shopper" }, { ...full, fullName: "Sample Shopper", phone: null }])
      assert.equal((await edit(same)).value.profile.revision, "3");
    assert.deepEqual(await lines(), before, "a save that changes nothing adds no line");
    assert.equal((await edit({ birthDate: null })).value.profile.birthDate, null);
  });

  await t.test("three interests or none, checked by the database too", async () => {
    const chosen = ["toys", "home", "beauty"];
    assert.deepEqual((await edit({ interests: chosen })).value.profile.interests, chosen);
    assert.deepEqual((await lines()).at(-1).fields, ["interests"]);
    assert.deepEqual((await edit({ fullName: "Keeps them" })).value.profile.interests, chosen);
    for (const wrong of [["toys", "home"], ["toys", "home", "home"], ["toys", "home", "cars"], "toys"])
      assert.deepEqual((await edit({ interests: wrong })).errors, { interests: "invalid" }, JSON.stringify(wrong));
    const { revision } = await read();
    for (const wrong of ['["toys","home"]', '["toys","home","home"]', '["toys","home",null]', '["toys","home","cars"]'])
      await assert.rejects(a.query("SELECT souqak.change_profile($1,$2)", [revision, `{"interests":${wrong}}`]),
        { code: "23514" }, wrong);
    assert.equal((await edit({ interests: [] })).value.profile.interests, null);
  });

  await t.test("the second editor gets a conflict and nothing is overwritten", async () => {
    const { revision } = await read();
    const [one, two] = await Promise.all(["One", "Two"].map(fullName => editProfile(a, revision, { fullName })));
    assert.equal(one.value.profile.fullName, "One");
    assert.deepEqual(two, { ok: false, code: "stale", revision: one.value.profile.revision });
    assert.equal((await read()).fullName, "One");
  });

  await t.test("the database keeps the address only when it is the account's own", async () => {
    const inbox = [];
    const store = createPostgresAccountStore((sql, values) => db.query(null, sql, values));
    const auth = createStoredAuth(Date.now, (to, _, code) => { inbox.push(code); }, store, (to, code) => { inbox.push(code); });
    const [address, next] = [0, 1].map(() => randomUUID() + "@example.invalid");
    const password = randomUUID();
    assert.ok((await auth.register(address, password)).ok);
    assert.ok((await auth.confirm(inbox.at(-1), password)).ok);
    const { session } = await auth.signIn(address, password);
    const c = person((await auth.resolve(session)).accountId);
    assert.deepEqual([(await read(c)).email, (await read(c)).revision], [null, "1"]);

    await rememberEmail(c, address);
    assert.equal((await read(c)).email, address);
    // Safe after every sign-in, and nothing that somebody else owns gets in.
    for (const wrong of [address, next, address.toUpperCase(), address + " ", "", "x".repeat(400)]) await rememberEmail(c, wrong);
    await rememberEmail(b, address);
    await rememberEmail(person(randomUUID()), address);
    assert.deepEqual([(await read(c)).email, (await read(c)).revision, (await read(b)).email], [address, "1", null]);
    assert.deepEqual((await lines()).filter(line => line.account_id === c.accountId),
      [{ account_id: c.accountId, actor: c.accountId, action: "edit", fields: ["email"] }]);

    // After the change the old address belongs to nobody, so the profile does not show it any more.
    assert.ok((await auth.requestContactChange(session, password, next)).ok);
    assert.ok((await auth.confirmContactChange(session, inbox.at(-1))).ok);
    assert.equal((await read(c)).email, null);
    await rememberEmail(c, address);
    assert.equal((await read(c)).email, null);
    await rememberEmail(c, next);
    assert.equal((await read(c)).email, next);
    await later();
  });

  await t.test("a new phone number is saved only after its code, and once", async () => {
    const before = await read();
    assert.deepEqual(await edit({ phone: first, fullName: "Not saved" }), { ok: false, code: "invalid", errors: { phone: "confirm_first" } });
    const { key, code } = await ask();
    assert.deepEqual(await read(), before);
    assert.deepEqual(await confirmPhone(a, key, other(code)), codeError("invalid"));
    assert.deepEqual(await read(), before);

    const clicks = await Promise.all([confirmPhone(a, key, code), confirmPhone(a, key, code)]);
    const after = { ...before, phone: first, revision: String(Number(before.revision) + 1) };
    for (const click of clicks) assert.deepEqual(click.value.profile, after);
    assert.deepEqual((await lines()).at(-1), { account_id: a.accountId, actor: a.accountId, action: "edit", fields: ["phone"] });
    // The number is in the form now: saving it again is fine, asking for a code again is not needed.
    assert.equal((await edit({ phone: "0500000001" })).value.profile.revision, after.revision);
    assert.deepEqual(await requestPhoneCode(a, send, randomUUID(), first), { ok: false, code: "invalid", errors: { phone: "unchanged" } });
    // Removed since: a late repeat of the old code does not bring it back.
    assert.equal((await edit({ phone: null })).value.profile.phone, null);
    assert.deepEqual(await confirmPhone(a, key, code), codeError("expired"));
    assert.equal((await read()).phone, null);
    await clear();
  });

  await t.test("a double click sends one message, and the newest code replaces the one before", async () => {
    const key = randomUUID();
    const count = sent.length;
    const clicks = await Promise.all([requestPhoneCode(a, send, key, first), requestPhoneCode(a, send, key, first)]);
    assert.deepEqual(clicks, Array(2).fill({ ok: true, value: { phone: first } }));
    assert.equal(sent.length, count + 1);
    const old = { key, code: sent.at(-1).code };
    assert.deepEqual(await requestPhoneCode(a, send, key, second), { ok: false, code: "used" });
    const fresh = await ask(second);
    assert.deepEqual(await confirmPhone(a, old.key, old.code), codeError("expired"));
    assert.equal((await confirmPhone(a, fresh.key, fresh.code)).value.profile.phone, second);
    await clear();
  });

  await t.test("a code ends after its time and after five wrong tries", async () => {
    const late = await ask();
    const [{ minutes }] = await admin("SELECT extract(epoch FROM expires_at - clock_timestamp()) / 60 AS minutes FROM souqak.phone_codes");
    assert.ok(minutes > 4 && minutes <= 5, String(minutes));
    await admin("UPDATE souqak.phone_codes SET expires_at = clock_timestamp()");
    assert.deepEqual(await confirmPhone(a, late.key, late.code), codeError("expired"));

    const guessed = await ask();
    // Sent together, so that no try can slip past the count.
    const tries = await Promise.all(Array.from({ length: 7 }, () => confirmPhone(a, guessed.key, other(guessed.code))));
    assert.deepEqual(tries, [...Array(5).fill(codeError("invalid")), ...Array(2).fill(codeError("expired"))]);
    assert.deepEqual(await confirmPhone(a, guessed.key, guessed.code), codeError("expired"));
    assert.equal((await read()).phone, null);
    await clear();
  });

  const tooMany = async (who, phone, atLeast) => {
    const answer = await requestPhoneCode(who, send, randomUUID(), phone);
    assert.equal(answer.code, "too_many", JSON.stringify(answer));
    assert.ok(answer.retryAfterMs > atLeast && answer.retryAfterMs <= atLeast + 100_000, String(answer.retryAfterMs));
  };
  const counted = () => admin("SELECT key, tries FROM auth_private.budgets ORDER BY key");
  const people = async count => {
    const made = Array.from({ length: count }, () => person(randomUUID()));
    for (const one of made) await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [one.accountId]);
    return made;
  };
  const numbers = Array.from({ length: 12 }, (_, i) => "+9665000001" + String(i).padStart(2, "0"));
  /** An hour later: the budgets of a day stay. */
  const nextHour = () => admin("DELETE FROM auth_private.budgets WHERE key NOT LIKE '%Day:%'");

  await t.test("one account sends at most two codes an hour and three a day to one number", async () => {
    await later();
    await ask(), await ask();
    const before = await counted();
    await tooMany(a, first, 3_500_000);
    assert.deepEqual(await counted(), before, "a refused request counts against nobody");
    await nextHour();
    await ask();
    await nextHour();
    await tooMany(a, first, 86_300_000);
    // The owner of the number is not kept from it.
    await ask(first, b);
    await clear();
  });

  await t.test("one person has five messages an hour and ten a day, and so has one number", async () => {
    await later();
    for (const phone of numbers.slice(0, 5)) await ask(phone);
    await tooMany(a, numbers[5], 3_500_000);
    await nextHour();
    for (const phone of numbers.slice(5, 10)) await ask(phone);
    await nextHour();
    await tooMany(a, numbers[10], 86_300_000);
    await later();

    const others = await people(11);
    for (const who of others.slice(0, 5)) await ask(numbers[11], who);
    await tooMany(others[5], numbers[11], 3_500_000);
    await nextHour();
    for (const who of others.slice(5, 10)) await ask(numbers[11], who);
    await nextHour();
    await tooMany(others[10], numbers[11], 86_300_000);
    for (const who of others) await admin("DELETE FROM souqak.identities WHERE user_id=$1", [who.accountId]);
    await clear();
  });

  const request = (who, key, phone) => who.query("SELECT souqak.request_phone_code($1,$2,$3) AS answer",
    [key, phone, "0".repeat(64)]).then(result => result.rows[0].answer);

  await t.test("the same key sends again only when nothing left or the code has ended", async () => {
    await later();
    const key = randomUUID();
    // The server stopped before it could send: the line is there without the mark.
    assert.deepEqual(await request(a, key, first), { outcome: "ok", send: true });
    assert.deepEqual(await request(a, key, first), { outcome: "ok", send: false }, "the first message may be on its way");
    await admin("UPDATE souqak.phone_codes SET asked_at = asked_at - interval '1 minute'");
    const count = sent.length;
    assert.ok((await requestPhoneCode(a, send, key, first)).ok);
    assert.equal(sent.length, count + 1);
    // Sent, so the same key stays quiet, also later.
    await admin("UPDATE souqak.phone_codes SET asked_at = asked_at - interval '1 minute'");
    assert.ok((await requestPhoneCode(a, send, key, first)).ok);
    assert.equal(sent.length, count + 1);
    await later();
    await admin("UPDATE souqak.phone_codes SET expires_at = clock_timestamp()");
    assert.ok((await requestPhoneCode(a, send, key, first)).ok);
    assert.equal(sent.length, count + 2);
    assert.equal((await confirmPhone(a, key, sent.at(-1).code)).value.profile.phone, first);
    await clear();
  });

  await t.test("the database takes only a Saudi mobile number, before it counts", async () => {
    await later();
    for (const phone of ["0500000001", "966500000001", "+62812000000000", "", null])
      assert.deepEqual(await request(a, randomUUID(), phone), { outcome: "invalid", field: "phone", error: "invalid" }, String(phone));
    assert.deepEqual(await counted(), []);
    await assert.rejects(admin(`INSERT INTO souqak.phone_codes (account_id, key, phone, digest, asked_at, expires_at)
      VALUES ($1, $2, '0500000001', $3, now(), now())`, [a.accountId, randomUUID(), "0".repeat(64)]), { code: "23514" });
  });

  const codes = () => admin("SELECT account_id, phone FROM souqak.phone_codes");

  await t.test("a number that is removed or only asked for does not stay", async () => {
    await later();
    await admin("DELETE FROM souqak.phone_codes");
    const { key, code } = await ask();
    assert.ok((await confirmPhone(a, key, code)).ok);
    await edit({ phone: null });
    assert.deepEqual(await codes(), []);
    // Asked for and never confirmed, maybe a stranger's: removing the phone takes it too.
    await ask(second);
    await edit({ phone: null });
    assert.deepEqual(await codes(), []);
    // And a line that ended long ago goes with the next request of anybody.
    await ask(second);
    await admin("UPDATE souqak.phone_codes SET expires_at = clock_timestamp() - interval '2 hours'");
    await ask(first, b);
    assert.deepEqual(await codes(), [{ account_id: b.accountId, phone: first }]);
    await clear();
    await b.query("SELECT souqak.change_profile((souqak.read_profile()->'profile'->>'revision')::bigint, '{\"phone\": null}')");
  });

  await t.test("without the permission a waiting code stays", async () => {
    await later();
    await admin("DELETE FROM souqak.phone_codes");
    const { key } = await ask();
    await admin("DELETE FROM souqak.permissions WHERE name='shopper.profile.own'");
    await a.query("SELECT souqak.forget_phone_code($1)", [key]);
    await a.query("SELECT souqak.mark_phone_code_sent($1)", [key]);
    await admin("INSERT INTO souqak.permissions VALUES ('shopper.profile.own','shopper')");
    assert.equal((await codes()).length, 1);
    await clear();
  });

  await t.test("the database refuses an endless date and a list in place of the fields", async () => {
    await edit(full);
    const mine = await read();
    await assert.rejects(a.query("SELECT souqak.change_profile($1,$2)", [mine.revision, '{"birthDate":"infinity"}']), { code: "23514" });
    for (const fields of ["[]", '["fullName"]', '"x"', "null"]) {
      const { rows } = await a.query("SELECT souqak.change_profile($1,$2::jsonb) AS answer", [mine.revision, fields]);
      assert.deepEqual(rows[0].answer, { outcome: "invalid", field: "profile", error: "invalid" }, fields);
    }
    assert.deepEqual(await read(), mine);
    await clear();
  });

  await t.test("a message that did not leave can be asked for again with the same key", async () => {
    const quiet = t.mock.method(console, "error", () => {});
    const key = randomUUID();
    assert.deepEqual(await requestPhoneCode(a, async () => { throw Error(first); }, key, first), { ok: false, code: "unavailable" });
    assert.deepEqual(quiet.mock.calls.map(call => call.arguments), [["Profile: a code message was not sent", "Error"]]);
    quiet.mock.restore();
    assert.deepEqual(await admin("SELECT key FROM souqak.phone_codes WHERE account_id=$1", [a.accountId]), []);
    assert.ok((await requestPhoneCode(a, send, key, first)).ok);
    assert.equal((await confirmPhone(a, key, sent.at(-1).code)).value.profile.phone, first);
    await clear();
  });

  await t.test("another customer sees nothing and cannot use the code", async () => {
    await edit(full);
    const { key, code } = await ask();
    const theirs = await read(b);
    assert.deepEqual({ ...theirs, revision: "", since: "" }, { ...empty, revision: "", since: "" });
    assert.deepEqual(await confirmPhone(b, key, code), codeError("expired"));
    // Not even with the key and digest of the first person.
    await b.query("SELECT souqak.forget_phone_code($1)", [key]);
    assert.deepEqual(await read(b), theirs);
    assert.equal((await confirmPhone(a, key, code)).value.profile.phone, first);
    for (const sql of ["SELECT * FROM souqak.shopper_profiles", "SELECT * FROM souqak.phone_codes", "UPDATE souqak.shopper_profiles SET phone=NULL",
      `SELECT souqak.profile_answer('${a.accountId}')`, `SELECT souqak.owns_email('${a.accountId}','x')`,
      "SELECT souqak.start_profile()"])
      await assert.rejects(b.query(sql), { code: "42501" }, sql);
    await clear();
  });

  await t.test("without a person or without the permission nothing opens", async () => {
    await edit(full);
    const mine = await read();
    const { key, code } = await ask();
    const count = sent.length;
    const everything = async who => {
      await rememberEmail(who, "person@example.invalid");
      return Promise.all([readProfile(who), editProfile(who, mine.revision, { fullName: "x" }),
        requestPhoneCode(who, send, randomUUID(), second), confirmPhone(who, key, code)]);
    };
    const refused = Array(4).fill({ ok: false, code: "denied" });
    // An account that was never confirmed has no identity, whatever the server believes.
    assert.deepEqual(await everything(person(randomUUID())), refused);
    let asked = 0;
    assert.deepEqual(await everything({ accountId: "", query: () => { asked++; } }), refused);
    assert.equal(asked, 0, "the server refuses before it asks the database");
    await admin("DELETE FROM souqak.permissions WHERE name='shopper.profile.own'");
    assert.deepEqual(await everything(a), refused, "the database refuses by itself");
    await admin("INSERT INTO souqak.permissions VALUES ('shopper.profile.own','shopper')");
    assert.deepEqual(await read(), mine);
    assert.equal(sent.length, count);
    await clear();
  });

  await t.test("a failure leaves nothing behind, and the history keeps no value", async () => {
    const before = [await read(), await lines()];
    // Past the server's checks the table still refuses.
    for (const [wrong, code] of [[{ fullName: " " }, "23514"], [{ country: "sa" }, "23514"], [{ language: "fr" }, "23514"],
      [{ birthDate: "1899-12-31" }, "23514"], [{ birthDate: "2000-02-30" }, "22008"]])
      await assert.rejects(a.query("SELECT souqak.change_profile($1,$2)", [before[0].revision, JSON.stringify(wrong)]), { code });
    await assert.rejects(a.transaction(async query => {
      assert.ok((await editProfile({ ...a, query }, before[0].revision, { fullName: "Half" })).ok);
      throw Error("the next step fails");
    }), /next step/);
    assert.deepEqual([await read(), await lines()], before);
    const [{ all }] = await admin("SELECT json_agg(h)::text AS all FROM souqak.shopper_history h");
    for (const value of ["متسوق", "Sample", "2000-02-29", "+9665", "example.invalid"]) assert.ok(!all.includes(value), value);
    // The messages held codes, the database holds only digests.
    await ask();
    const [{ stored }] = await admin("SELECT json_agg(c)::text AS stored FROM souqak.phone_codes c");
    assert.ok(!stored.includes(sent.at(-1).code));
  });

  await t.test("an account that is removed takes its profile and its code with it", async () => {
    const gone = person(randomUUID());
    await admin("INSERT INTO souqak.identities (user_id) VALUES ($1)", [gone.accountId]);
    await ask(second, gone);
    await admin("DELETE FROM souqak.identities WHERE user_id=$1", [gone.accountId]);
    for (const table of ["shopper_profiles", "phone_codes"])
      assert.deepEqual(await admin(`SELECT 1 FROM souqak.${table} WHERE account_id=$1`, [gone.accountId]), [], table);
  });
});
