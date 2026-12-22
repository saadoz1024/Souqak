import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

/* The repository is public and the design's pictures are private. Only these app pictures may be tracked here. */
const app = new Set(`airpods.webp apple.webp arrow.svg avatar.webp baby.webp bag.svg bags.webp bell.svg cart.svg cases.webp chair.webp charger.webp cup.webp dairy.webp dove.webp electronics.webp flag.svg friday.webp frozen.webp glow.svg goodlands.webp heart.svg home.webp hoodie.webp ipad.webp iphone.webp living.webp logo.svg market.webp perfume-set.webp perfume.webp phone.webp plus.svg produce.webp recovery-demo/check.webp recovery-demo/complete.webp recovery-demo/edit.webp recovery-demo/eye-closed.webp recovery-demo/eye-open.webp recovery-demo/flag-us.webp recovery-demo/language-chevron.webp recovery-demo/logo.webp recovery-demo/mail.webp registration/customer.webp registration/entry-apple.webp registration/entry-google.webp registration/entry-mark.webp registration/interest-beauty.webp registration/interest-electronics.webp registration/interest-fashion.webp registration/interest-food.webp registration/interest-grocery.webp registration/interest-home.webp registration/interest-sports.webp registration/interest-toys.webp registration/investor.webp registration/products.webp registration/seller.webp samsung.webp search.svg sign-in-demo/apple.webp sign-in-demo/error.webp sign-in-demo/eye-off.webp sign-in-demo/eye.webp sign-in-demo/google.webp sign-in-demo/mark.webp sign-in-demo/products.webp snacks.webp star.svg sweater.webp vacuum.webp verified.svg watch.webp`.split(" "));
const tracked = execFileSync("git", ["ls-files", "-z", "tools/demo", "public"], { encoding: "utf8" }).split("\0").filter(Boolean);

test("no picture of the design is tracked under tools/demo or public", () => {
  const pictures = tracked.filter((file) => /\.(png|jpe?g|webp|gif|avif|bmp|tiff?|heic|ico|fig|psd)$/i.test(file));
  assert.deepEqual(pictures.filter((file) => !(file.startsWith("public/design/") && app.has(file.slice("public/design/".length)))), []);
});

test("no picture is written into a demo or gallery file as base64", () => {
  const text = tracked.filter((file) => /\.(html|css|js|mjs|json|svg|md)$/i.test(file));
  assert.deepEqual(text.filter((file) => /data:image\/(png|jpe?g|webp|gif|avif)[^"')\s]{0,40};base64,[A-Za-z0-9+/]{40}/i.test(readFileSync(file, "utf8"))), []);
});
