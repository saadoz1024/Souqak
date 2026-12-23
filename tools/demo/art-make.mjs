// Cuts the demo's pictures out of the design data, on this computer only. The pictures never go into Git.
//   node tools/demo/art-make.mjs <render dir> <art dir> [key,key]
// <render dir> holds what the private renderer wrote: <FRAME>.imgs.json, <FRAME>.svg, images/ and ../pictures.json.
// Keys come from the maps in art/*.json: "p012" is the widest view of picture 12, "p012@W001" and "p012@W001#1"
// are that view in one frame, "p012@all" is the whole source picture (up to 800 px), and every name under
// "vectors" is a drawing cut from a frame's svg.
import http from "node:http";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const [source, target, only] = process.argv.slice(2);
if (!source || !target) throw Error("Give the render dir and the art dir");
const render = resolve(source);
const out = resolve(target);
// Windows writes the drive letter in either case.
if (`${out}/`.replaceAll("\\", "/").toLowerCase().startsWith(`${resolve(here, "../..")}/`.replaceAll("\\", "/").toLowerCase())) throw Error("The art dir must be outside the repository");
mkdirSync(out, { recursive: true });
const { chromium } = createRequire(join(resolve(process.env.PW_ROOT ?? "."), "x.js"))("playwright");

const keys = new Set();
const vectors = {};
for (const name of readdirSync(join(here, "art")).filter((item) => item.endsWith(".json"))) {
  const map = JSON.parse(readFileSync(join(here, "art", name), "utf8"));
  Object.assign(vectors, map.vectors);
  for (const entry of [...Object.values(map.frames).flat(), ...(map.products ?? [])]) for (const key of [].concat(entry.art)) if (key && key !== "product") keys.add(key);
}
const hashes = Object.fromEntries(JSON.parse(readFileSync(join(render, "../pictures.json"), "utf8")).map((item) => [item.k, item.h]));

/* Every visible view of every picture, in drawing order inside its frame. */
const views = {};
for (const name of readdirSync(render).filter((item) => item.endsWith(".imgs.json")).sort()) {
  const frame = name.split(".")[0];
  const seen = {};
  for (const image of JSON.parse(readFileSync(join(render, name), "utf8"))) {
    const clip = image.clip ?? [-1e5, -1e5, 1e5, 1e5];
    const box = [Math.max(image.x, clip[0]), Math.max(image.y, clip[1]), Math.min(image.x + image.w, clip[2]), Math.min(image.y + image.h, clip[3])];
    if (box[2] - box[0] < 2 || box[3] - box[1] < 2) continue;
    const index = (seen[image.hash] = (seen[image.hash] ?? -1) + 1);
    (views[image.hash] ??= []).push({ frame, index, box, image });
  }
}
const area = (view) => (view.box[2] - view.box[0]) * (view.box[3] - view.box[1]);
const pick = (key) => {
  const whole = key.match(/^(p\d+)@all$/)?.[1];
  if (whole) return hashes[whole] && { box: [0, 0, 400, 400], whole: true, image: { hash: hashes[whole] } };
  const [, picture, frame, index] = key.match(/^(p\d+)(?:@([A-Z]\d+)(?:#(\d+))?)?$/) ?? [];
  const list = (views[hashes[picture]] ?? []).filter((view) => (!frame || view.frame === frame) && (index === undefined || view.index === +index));
  return list.sort((a, b) => area(b) - area(a))[0];
};

const server = http.createServer((request, response) => {
  const file = resolve(render, `.${decodeURIComponent(request.url.split("?")[0])}`);
  if (request.url === "/") return response.writeHead(200, { "Content-Type": "text/html" }).end("<meta charset=utf-8>");
  if (!file.startsWith(render)) return response.writeHead(404).end();
  let body;
  try { body = readFileSync(file); } catch { return response.writeHead(404).end(); }
  response.writeHead(200, { "Content-Type": extname(file) === ".svg" ? "image/svg+xml" : "application/octet-stream" }).end(body);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ deviceScaleFactor: 2 });
await page.goto(`${origin}/`);

/* Cuts away the see-through rim and writes a WebP under 150 KB. `draw` gives the full picture as a data address. */
const finish = (data) => page.evaluate(async (address) => {
  const image = new Image();
  image.src = address;
  await image.decode();
  const full = document.createElement("canvas");
  full.width = image.width;
  full.height = image.height;
  const context = full.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, full.width, full.height).data;
  let [left, top, right, bottom] = [full.width, full.height, -1, -1];
  for (let y = 0; y < full.height; y++) {
    for (let x = 0; x < full.width; x++) {
      if (pixels[(y * full.width + x) * 4 + 3] <= 8) continue;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) return null;
  let scale = 1;
  let quality = 0.86;
  for (;;) {
    const small = document.createElement("canvas");
    small.width = Math.max(1, Math.round((right - left + 1) * scale));
    small.height = Math.max(1, Math.round((bottom - top + 1) * scale));
    const draw = small.getContext("2d");
    draw.imageSmoothingQuality = "high";
    draw.drawImage(full, left, top, right - left + 1, bottom - top + 1, 0, 0, small.width, small.height);
    const result = small.toDataURL("image/webp", quality);
    if (result.length * 0.75 < 150000) return result;
    if (quality > 0.7) quality -= 0.08;
    else scale *= 0.85;
  }
}, data);
const write = (key, data) => {
  writeFileSync(join(out, `${key}.webp`), Buffer.from(data.split(",")[1], "base64"));
  return statSync(join(out, `${key}.webp`)).size;
};

const missing = [];
let made = 0;
let bytes = 0;
const list = only ? only.split(",") : [...keys, ...Object.keys(vectors)].filter((key, i, all) => all.indexOf(key) === i);
for (const key of list.filter((item) => !vectors[item])) {
  const view = pick(key);
  if (!view) { missing.push(key); continue; }
  const data = await page.evaluate(async ({ box, whole, image, url }) => {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const canvas = document.createElement("canvas");
    if (whole) {
      const scale = Math.min(1, 800 / Math.max(picture.width, picture.height));
      canvas.width = Math.round(picture.width * scale);
      canvas.height = Math.round(picture.height * scale);
      const plain = canvas.getContext("2d");
      plain.imageSmoothingQuality = "high";
      plain.drawImage(picture, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    }
    canvas.width = Math.round((box[2] - box[0]) * 2);
    canvas.height = Math.round((box[3] - box[1]) * 2);
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.setTransform(2, 0, 0, 2, -box[0] * 2, -box[1] * 2);
    context.transform(...image.m);
    /* The shape of the box that holds the picture, then the picture as the design crops it. */
    context.beginPath();
    context.rect(0, 0, image.nw, image.nh);
    context.clip();
    context.transform(...image.t);
    context.globalAlpha = image.op;
    context.drawImage(picture, 0, 0, 1, 1);
    return canvas.toDataURL("image/png");
  }, { box: view.box, whole: view.whole, image: view.image, url: `${origin}/images/${view.image.hash}` });
  const result = await finish(data);
  if (!result) { missing.push(key); continue; }
  bytes += write(key, result);
  made++;
}

/* A drawing: everything the frame's svg paints wholly inside the rectangle, on a clear ground. */
for (const key of list.filter((item) => vectors[item])) {
  const { frame, rect } = vectors[key];
  const [x, y, width, height] = rect;
  await page.goto(`${origin}/${frame}.svg`);
  await page.evaluate(([left, top, w, h]) => {
    for (const shape of document.querySelectorAll("path,rect,text,image")) {
      if (shape.closest("defs")) continue;
      const box = shape.getBoundingClientRect();
      const inside = box.left >= left - 1 && box.top >= top - 1 && box.right <= left + w + 1 && box.bottom <= top + h + 1;
      if (!inside) shape.style.visibility = "hidden";
    }
  }, rect);
  await page.setViewportSize({ width: Math.ceil(x + width), height: Math.ceil(y + height) });
  const shot = await page.screenshot({ clip: { x, y, width, height }, omitBackground: true });
  await page.goto(`${origin}/`);
  const result = await finish(`data:image/png;base64,${shot.toString("base64")}`);
  if (!result) { missing.push(key); continue; }
  bytes += write(key, result);
  made++;
}
await browser.close();
server.close();
console.log(`${made} pictures, ${Math.round(bytes / 1024)} KB -> ${out}${missing.length ? `\nNo picture for: ${missing.join(" ")}` : ""}`);
