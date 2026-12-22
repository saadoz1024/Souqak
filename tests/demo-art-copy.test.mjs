import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const box = (dataset = {}) => ({ dataset: { ...dataset }, style: { setProperty() {} }, closest: () => null, setAttribute() {}, removeAttribute() {}, querySelectorAll: () => [] });

test("a box that is copied while its picture still loads gets the picture too", async () => {
  const boxes = [box()];
  const images = [];
  const observers = [];
  const window = {
    SOUQAK_ART: { files: ["visa"], base: "/demo-app/", frames: { V049: [{ on: ".icon", art: "visa" }] } },
    SouqakDemo: { frame: "V049", frames: { V049: {} }, lang: "en" },
  };
  vm.runInNewContext(readFileSync("tools/demo/art.js", "utf8"), {
    window,
    document: { readyState: "complete", body: {}, documentElement: { lang: "en" }, querySelectorAll: () => boxes },
    getComputedStyle: () => ({ direction: "ltr" }),
    Image: class { constructor() { images.push(this); } },
    MutationObserver: class { constructor(run) { observers.push(run); } observe() {} },
    setTimeout,
  });
  const settle = () => new Promise((done) => setTimeout(done, 5));

  boxes.push(box(boxes[0].dataset));
  observers[0]();
  await settle();
  for (const image of images) image.onload();
  await settle();

  assert.deepEqual(boxes.map((each) => each.dataset.art), ["box", "box"]);
  assert.equal(images.length, 1);
});
