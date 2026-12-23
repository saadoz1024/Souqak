// Builds a filled pilot database: the steps in order, with the drill rows between them.
import assert from "node:assert/strict";
import { apply } from "./disposable-cluster.mjs";
import { rowsBefore } from "./drill-rows.mjs";

/** `around` may look at the database before and after each step. The rows go in as the administrator. */
export async function fill(client, steps, around = (step, work) => work()) {
  const unused = new Set(Object.keys(rowsBefore));
  for (const step of steps) {
    if (unused.delete(step.name)) {
      try {
        await client.query(`BEGIN; ${rowsBefore[step.name]}; COMMIT`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw new Error(`Drill rows before ${step.name}: ${error.message}\n${error.detail ?? ""}`, { cause: error });
      }
    }
    await around(step, () => apply(client, step));
  }
  assert.deepEqual([...unused], [], "drill rows that name no step");
}
