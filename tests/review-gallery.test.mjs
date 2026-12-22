import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const root = join(import.meta.dirname, "../public/review-gallery");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const isText = (name) => /\.(html|css|js|txt|json|svg)$/.test(name);
// Windows checkouts may use CRLF, so text is compared with LF line endings.
const read = (name) => {
  const bytes = readFileSync(join(root, name));
  return isText(name)
    ? Buffer.from(bytes.toString("utf8").replaceAll("\r\n", "\n"))
    : bytes;
};
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) =>
    relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/"),
  )
  .filter((name) => name !== "manifest.json");

test("the gallery serves exactly the files recorded in its manifest", () => {
  assert.deepEqual(files.toSorted(), Object.keys(manifest.files).toSorted());
  for (const name of files) {
    const digest = createHash("sha256").update(read(name)).digest("hex");
    assert.equal(digest, manifest.files[name], name);
  }
});

test("every screen names its source and links to files that exist", () => {
  // One gallery PR may add several entries, so a PR number may repeat (2026-12-22).
  // An id, a frame or a page may not.
  const ids = manifest.screens.map((screen) => screen.id);
  const frames = manifest.screens.flatMap((screen) => screen.frames);
  const hrefs = manifest.screens.flatMap((screen) =>
    screen.pages.map((page) => page.href),
  );
  assert.equal(new Set(ids).size, ids.length, "duplicate id");
  assert.equal(new Set(frames).size, frames.length, "duplicate frame");
  assert.equal(new Set(hrefs).size, hrefs.length, "duplicate page");
  for (const screen of manifest.screens) {
    assert.ok(Number.isInteger(screen.pr) && screen.pr > 0, screen.id);
    for (const frame of screen.frames) assert.match(frame, /^[A-Z]\d{3}$/);
    assert.match(screen.commit, /^[0-9a-f]{40}$/, screen.id);
    assert.ok(screen.frames.length > 0 && screen.pages.length > 0, screen.id);
    for (const page of screen.pages) {
      const prefix = `/review-gallery/${screen.id}/`;
      assert.ok(page.href.startsWith(prefix), page.href);
      const name = page.href.slice("/review-gallery/".length).split("?")[0];
      assert.ok(name in manifest.files, page.href);
    }
  }
});

test("both index pages link every screen and label them as unaccepted", () => {
  for (const [name, label] of [
    ["index.html", "لم تُعتمد هذه الشاشات بعد"],
    ["en.html", "not accepted yet"],
  ]) {
    const html = read(name).toString();
    assert.ok(html.includes(label), name);
    assert.ok(!/<(iframe|script)\b/i.test(html), name);
    for (const screen of manifest.screens) {
      for (const page of screen.pages) {
        const href = `href="${page.href.replaceAll("&", "&amp;")}"`;
        assert.ok(html.includes(href), `${name} ${page.href}`);
      }
    }
  }
});

test("no source, tooling or local detail is published", () => {
  for (const name of files) {
    assert.doesNotMatch(name, /readme|\.(map|mjs|tsx?|md)$/i);
    if (!isText(name)) continue;
    assert.doesNotMatch(
      read(name).toString(),
      /[A-Z]:[\\/](?:Users|Souqak)|\.t3[\\/]|sourceMappingURL=/,
      name,
    );
  }
});
