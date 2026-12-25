import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

/* The repository is public and the design's pictures are private. Only these app pictures may be tracked here. */
const app = new Set(`airpods.webp apple.webp arrow.svg avatar.webp baby.webp bag.svg bags.webp bell.svg cart.svg cases.webp chair.webp charger.webp cup.webp dairy.webp dove.webp electronics.webp flag.svg friday.webp frozen.webp glow.svg goodlands.webp heart.svg home.webp hoodie.webp ipad.webp iphone.webp living.webp logo.svg market.webp perfume-set.webp perfume.webp phone.webp plus.svg produce.webp recovery-demo/check.webp recovery-demo/complete.webp recovery-demo/edit.webp recovery-demo/eye-closed.webp recovery-demo/eye-open.webp recovery-demo/flag-us.webp recovery-demo/language-chevron.webp recovery-demo/logo.webp recovery-demo/mail.webp registration/customer.webp registration/entry-apple.webp registration/entry-google.webp registration/entry-mark.webp registration/interest-beauty.webp registration/interest-electronics.webp registration/interest-fashion.webp registration/interest-food.webp registration/interest-grocery.webp registration/interest-home.webp registration/interest-sports.webp registration/interest-toys.webp registration/investor.webp registration/products.webp registration/seller.webp samsung.webp search.svg sign-in-demo/apple.webp sign-in-demo/error.webp sign-in-demo/eye-off.webp sign-in-demo/eye.webp sign-in-demo/google.webp sign-in-demo/mark.webp sign-in-demo/products.webp snacks.webp star.svg sweater.webp vacuum.webp verified.svg watch.webp`.split(" "));
const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\0").filter(Boolean);
/* The renderer writes every design page as an SVG, so drawings, documents and archives count as pictures too. */
const PICTURE = /\.(png|jpe?g|jfif|webp|gif|avif|bmp|tiff?|heic|ico|svgz?|eps|ai|fig|psd|sketch|pdf|zip|7z|rar|t?gz|tar|mp4|webm|mov)$/i;
const PLAIN = new Set(["deploy/hostinger/Dockerfile", "deploy/production/Dockerfile"]);

test("no picture of the design is tracked, in any folder", () => {
  const pictures = tracked.filter((file) => PICTURE.test(file) || !(/\.\w+$/.test(file) || PLAIN.has(file)));
  assert.deepEqual(pictures.filter((file) => !(file.startsWith("public/design/") && app.has(file.slice("public/design/".length)))), []);
});

test("no picture is written into a file as text", () => {
  /* A picture as a data address, or the first letters that every PNG, JPEG, WebP and GIF has in base64. */
  const data = /data:image\/[a-z+.-]+[^"')\s]{0,40};base64,[A-Za-z0-9+/]{40}/i;
  const bare = /(iVBORw0KGgo|\/9j\/4AAQ|UklGR[A-Za-z0-9+/]{6}V0VCU|R0lGOD(lh|dh))[A-Za-z0-9+/]{40}/;
  const text = tracked.filter((file) => !/\.(woff2?|ttf)$/i.test(file) && !PICTURE.test(file));
  assert.deepEqual(text.filter((file) => { const body = readFileSync(file, "utf8"); return data.test(body) || bare.test(body); }), []);
});
