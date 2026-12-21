import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { createAuth } from "../lib/server/auth.ts";
import { createActorResolver } from "../lib/server/actor.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
import { createDashboardService } from "../lib/server/dashboard-service.ts";
import { ages, asOf, date, file, groups, runDarwin, runWindows, seed, within } from "./dashboard-service-fixture.mjs";

async function waitForObserver(admin, connection) {
  const { rows: [{ data }] } = await admin.query("SELECT current_setting('data_directory') AS data");
  const nonce = randomUUID();
  const input = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity });
  const pending = new AbortController();
  const options = { signal: pending.signal };
  try {
    const acknowledgement = Promise.race([
      once(input, "line", options).then(([line]) => line),
      once(input, "close", options).then(() => { throw Error("FAC-007 observer input closed"); }),
      once(admin, "end", options).then(() => { throw Error("FAC-007 PostgreSQL connection ended"); }),
    ]);
    console.log("FAC-007 observer ready", JSON.stringify({
      nonce, data, host: connection.host, port: connection.port,
    }));
    const line = await within(acknowledgement, 15000, "FAC-007 observer acknowledgement timed out");
    assert.ok(line === `FAC-007 observed ${nonce}`, "Invalid FAC-007 observer acknowledgement");
  } finally {
    pending.abort();
    input.close();
  }
}

test("native J1/J2 homes, scope, revocation and rollback", async () => {
  const windows = process.platform === "win32";
  const observe = windows && process.env.SOUQAK_FAC007_OBSERVE === "1";
  if (observe) assert.ok(process.execArgv.includes("--test-isolation=none"),
    "FAC-007 observer requires --test-isolation=none and an open stdin pipe");
  const deps = process.env.SOUQAK_DASHBOARD_PG_DEPS;
  if (windows) assert.ok(deps && isAbsolute(deps), "Set SOUQAK_DASHBOARD_PG_DEPS to a local directory with pg installed");
  const pg = windows ? createRequire(join(deps, "package.json"))("pg") : (await import("pg")).default;
  const run = windows ? runWindows : runDarwin;
  await run(pg, async (admin, connection) => {
    if (observe) await waitForObserver(admin, connection);
    assert.equal((await admin.query("SHOW server_version_num")).rows[0].server_version_num, "170012");
    const clock = () => Date.parse(asOf + "T00:00:00Z");
    let code;
    const auth = createAuth(clock, (_, __, proof) => { code = proof; });
    function login() {
      const email = randomUUID() + "@example.invalid", secret = randomUUID();
      assert.ok(auth.register(email, secret).ok && auth.confirm(code).ok);
      const { session } = auth.signIn(email, secret);
      return { session, userId: auth.resolve(session).accountId };
    }
    const a = login(), b = login();
    await seed(admin, a.userId, b.userId);
    if (windows) {
      await admin.query(`ALTER ROLE k2_a PASSWORD '${connection.password}';
        ALTER ROLE k2_b PASSWORD '${connection.password}'`);
    }
    const grant = { permissions: ["vendor.catalog.read"], manage: true, owner: true };
    await admin.query(await file("2026-12-13-team-state"));
    const pool = new pg.Pool({ ...connection, user: "fixture", max: 1 });
    const clients = new Map();
    try {
      const team = createTeamRepository(pool, auth, "a", clock, () => true);
      const other = createTeamRepository(pool, auth, "b", clock, () => true);
      assert.ok(await team.initialize([a, b].map(({ userId }) => ({ userId, merchantId: "a", ...grant }))));
      assert.ok(await other.initialize([{ userId: b.userId, merchantId: "b", ...grant }]));
      const teams = new Map([["a", team], ["b", other]]);
      const readTeam = merchantId => teams.get(merchantId).read();
      let cached = await team.read();
      const secondary = await other.read();
      const actor = createActorResolver(auth, () => ({
        memberships: [...cached.memberships, ...secondary.memberships], products: [], orders: [], requests: [], files: [],
      }));
      const ga = actor.select(a.session, "a"), gb = actor.select(b.session, "b");
      let wrong = false, after = async () => {};
      const commands = [];
      for (const [id, user] of [[a.userId, "k2_a"], [b.userId, "k2_b"]]) {
        const db = new pg.Client({ ...connection, user });
        await db.connect();
        clients.set(id, db);
      }
      const read = createDashboardService(actor, async id => {
        const db = clients.get(wrong ? b.userId : id);
        return {
          async query(sql, values) {
            commands.push(sql);
            const result = await db.query(sql, values);
            if (sql.includes("WITH allowed")) {
              assert.equal((await db.query("SHOW transaction_read_only")).rows[0].transaction_read_only, "on");
              await after();
            }
            return result;
          },
          release(discard) { assert.equal(discard, false); },
        };
      }, readTeam, clock);
      for (const [person, gen, business] of [[a, ga, "a"], [b, gb, "b"]]) {
        for (const [area, tabs] of Object.entries(groups)) {
          for (const [period, days] of Object.entries({ "7d": 7, "30d": 30, "90d": 90, all: 91 })) {
            const home = await read(person.session, gen, { action: area + ".home.read", period });
            const expected = ages.filter(n => n >= 0 && n < days && (business === "a" || n === 0));
            assert.deepEqual(home.tabs.map(t => t.id), Object.keys(tabs));
            for (const tab of home.tabs) {
              assert.deepEqual(tab.items.map(i => i.id).sort(), tabs[tab.id].split(" ").flatMap(status =>
                expected.map(n => status + "-" + (ages.indexOf(n) + 1))).sort());
              assert.ok(tab.items.every(i => i.title.en === business));
            }
            assert.equal(home.kpis.length, 4);
            for (const card of home.kpis) {
              assert.notEqual(card.status, "cancelled");
              assert.equal(card.value, expected.length);
            }
            const length = period === "all" && business === "b" ? 1 : days;
            assert.deepEqual(home.series, Array.from({ length }, (_, i) => {
              const age = length - i - 1;
              return { date: date(age), value: expected.includes(age) ? Object.values(tabs)[0].split(" ").length : 0 };
            }));
          }
        }
      }
      const db = clients.get(a.userId);
      const clean = async () => assert.deepEqual((await db.query(
        "SELECT current_setting('souqak.merchant_id',true) AS scope, current_setting('transaction_read_only') AS ro"
      )).rows, [{ scope: "", ro: "off" }]);
      const factoryInput = { action: "factory.home.read", period: "7d" };
      const factoryBefore = await read(a.session, ga, factoryInput);
      const otherFactoryBefore = await read(b.session, gb, factoryInput);
      assert.ok(factoryBefore && otherFactoryBefore);
      try {
        after = async () => {
          const { rowCount } = await admin.query(
            "DELETE FROM dashboard.entitlements WHERE user_id=$1 AND merchant_id='a' AND area='factory' AND tab='requests'",
            [a.userId]);
          assert.equal(rowCount, 1);
        };
        assert.equal(await read(a.session, ga, factoryInput), null);
        await clean();
        after = async () => {};
        assert.equal(await read(a.session, ga, factoryInput), null);
        assert.equal(commands.at(-1), "ROLLBACK");
        await clean();
        assert.deepEqual(await read(b.session, gb, factoryInput), otherFactoryBefore);
      } finally {
        after = async () => {};
        await admin.query("INSERT INTO dashboard.entitlements VALUES ($1,'a','factory','requests') ON CONFLICT DO NOTHING",
          [a.userId]);
      }
      assert.deepEqual(await read(a.session, ga, factoryInput), factoryBefore);
      const input = { action: "vendor.home.read" };
      const home = () => read(a.session, ga, input);
      assert.equal(await read(a.session, gb, input), null);
      const switched = actor.select(b.session, "a");
      assert.equal(await read(b.session, gb, input), null);
      assert.equal((await read(b.session, switched, input)).tabs[0].items[0].title.en, "a");
      // Both logins can read A. The wrong session_user must still be denied.
      wrong = true;
      assert.equal(await home(), null);
      wrong = false;
      await clean();
      await admin.query("REVOKE SELECT ON dashboard.activity FROM k2_reader");
      await assert.rejects(home(), { message: "Dashboard unavailable" });
      assert.equal(commands.at(-1), "ROLLBACK");
      await clean();
      await admin.query("GRANT SELECT ON dashboard.activity TO k2_reader");
      assert.ok(await home());
      after = () => admin.query("DELETE FROM dashboard.entitlements WHERE user_id=$1 AND area='vendor' AND tab='orders'", [a.userId]);
      assert.equal(await home(), null);
      await admin.query("INSERT INTO dashboard.entitlements VALUES ($1,'a','vendor','orders')", [a.userId]);
      after = () => admin.query("UPDATE souqak.memberships SET active=false WHERE merchant_id='a'");
      assert.equal(await home(), null);
      await admin.query("UPDATE souqak.memberships SET active=true WHERE merchant_id='a'");
      // J2 deliberately keeps its earlier snapshot and all K2 grants stay in place.
      after = async () => assert.ok(await team.change(cached.revision, b.session, a.userId, { ...grant, owner: false }));
      assert.equal(await home(), null);
      assert.ok(actor.resolveSelection(a.session, ga));
      const count = commands.length;
      assert.equal(await home(), null);
      assert.equal(commands.length, count);
      cached = await team.read();
      assert.equal(await home(), null);
      const fresh = actor.select(a.session, "a");
      after = async () => {};
      assert.ok(await read(a.session, fresh, input));
      after = async () => assert.ok(await team.remove(cached.revision, b.session, a.userId));
      assert.equal(await read(a.session, fresh, input), null);
      assert.ok(actor.resolveSelection(a.session, fresh));
      assert.equal(await read(a.session, fresh, input), null);
      after = async () => {};
      assert.ok(await read(b.session, switched, input));
      after = () => auth.signOut(b.session);
      assert.equal(await read(b.session, switched, input), null);
      await clean();
    } finally {
      await Promise.all([pool.end(), ...Array.from(clients.values(), db => db.end())]);
    }
  });
});
