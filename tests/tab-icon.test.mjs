import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import config from "../next.config.ts";

const root = join(import.meta.dirname, "..");

test("a page that names no icon gets the one of the layouts", async () => {
  // For notFound() and for a fault Next sends a document of its own, without the <head> of the layout.
  const [icon, ...others] = new Set(["(dash)", "(shop)", "(store)"].map((group) =>
    readFileSync(join(root, "app", group, "layout.tsx"), "utf8").match(/<link rel="icon" href="([^"]+)"/)?.[1]));
  assert.deepEqual(others, [], "the three layouts name the same icon");
  assert.ok(existsSync(join(root, "public", icon)));
  assert.deepEqual((await config.redirects()).filter(({ source }) => source === "/favicon.ico"),
    [{ source: "/favicon.ico", destination: icon, permanent: false }]);
});
