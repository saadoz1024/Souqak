import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createTeamRepository } from "../lib/server/team-repository.ts";

test("commit failure discards staged invitation, destroys connection and masks driver details", async () => {
  const owner = randomUUID();
  const permissions = ["supplier.order.read"];
  let payload = "";
  let discarded = false;
  const commands: string[] = [];
  const pool = { async connect() {
    return {
      async query(sql: string, values?: unknown[]) {
        const command = sql.trim().split(/\s/)[0];
        commands.push(command);
        if (command === "INSERT") payload = String(values?.[1]);
        if (command === "COMMIT" && commands.includes("UPDATE")) throw Error("private detail");
        return { rows: [{ revision: "0", payload: JSON.parse(payload || "null") }], rowCount: 1 };
      },
      release(destroy?: boolean) { discarded = !!destroy; },
    };
  } };
  let sent = 0;
  const repo = createTeamRepository(pool, { resolve: () => ({ accountId: owner, expiresAt: 9 }) },
    "shop", () => 1, () => { sent++; return true; });
  await repo.initialize([{ userId: owner, merchantId: "shop", permissions, manage: true, owner: true }]);
  await assert.rejects(repo.invite("0", "fixture", randomUUID(),
    { permissions, manage: false, owner: false }), { message: "Team unavailable" });
  assert.equal(sent, 0);
  assert.ok(discarded);
  assert.equal(commands.at(-1), "ROLLBACK");
});
