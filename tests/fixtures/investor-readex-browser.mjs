import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const digests = {
  ar: "b5815b71c48e513b5e65eb281dd53e5d6a556d6dac511a5d2cd00d628850d5c4",
  en: "7074eeb987a25349069ed5c784e204904b928f4c878e9c3c88d636c01081ae52",
};
const normal = "Souqak Readex";
const field = "Souqak Readex Field";
const firstFamily = (value) => value.split(",")[0].trim().replace(/^["']|["']$/g, "");

export function observeFontRequests(page, origin) {
  const requests = [];
  const responses = [];
  const isFont = (request) => request.resourceType() === "font";
  const request = (entry) => { if (isFont(entry)) requests.push(entry); };
  const response = (entry) => { if (isFont(entry.request())) responses.push(entry); };
  page.on("request", request);
  page.on("response", response);

  return {
    async verify(lang, control = false) {
      assert.ok(requests.every((entry) => new URL(entry.url()).origin === new URL(origin).origin),
        "font request must stay on the app origin");
      const found = new Map();
      for (const entry of responses) {
        if (entry.status() !== 200) continue;
        const hash = createHash("sha256").update(await entry.body()).digest("hex");
        if (Object.values(digests).includes(hash)) found.set(hash, entry.url());
      }
      if (control) {
        assert.equal(found.size, 0, "control page fetched a Readex subset");
      } else {
        assert.ok(found.has(digests[lang]), "expected a same-origin HTTP 200 with the pinned font bytes");
      }
      return [...found.values()];
    },
    close() {
      page.off("request", request);
      page.off("response", response);
    },
  };
}

async function inkMask(page, locator, setHidden) {
  const capture = () => locator.screenshot({ animations: "disabled", scale: "css" })
    .then((bytes) => bytes.toString("base64"));
  const visible = await capture();
  let hidden;
  try {
    await setHidden(true);
    hidden = await capture();
  } finally {
    await setHidden(false);
  }
  return page.evaluate(async ([shown, blank]) => {
    async function pixels(base64) {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return { width: image.width, data: ctx.getImageData(0, 0, image.width, image.height).data };
    }
    const a = await pixels(shown);
    const b = await pixels(blank);
    const points = [];
    for (let i = 0; i < a.data.length; i += 4) {
      const difference = Math.max(...[0, 1, 2].map((channel) =>
        Math.abs(a.data[i + channel] - b.data[i + channel])));
      if (difference >= 24) points.push([(i / 4) % a.width, Math.floor(i / 4 / a.width)]);
    }
    return points;
  }, [visible, hidden]);
}

function measure(points) {
  assert.ok(points.length >= 20, "placeholder produced too few measurable ink pixels");
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const loX = Math.min(...xs);
  const loY = Math.min(...ys);
  const mask = new Set(points.map(([x, y]) => (x - loX) + "," + (y - loY)));
  return { width: Math.max(...xs) - loX + 1, height: Math.max(...ys) - loY + 1, mask };
}

async function checkArabicInk(page, input) {
  await input.scrollIntoViewIfNeeded();
  const clip = await input.boundingBox();
  assert.ok(clip && clip.x >= 0 && clip.y >= 0, "input must be on screen");
  const id = "inv015-readex-font-probe";
  await input.evaluate((element, id) => { element.dataset.inv015Readex = id; }, id);
  const toggle = await page.addStyleTag({ content:
    `[data-inv015-readex="${id}"][data-inv015-hide]::placeholder { color: transparent !important; }` });
  let reference;
  try {
    const actual = measure(await inkMask(page, input, (hide) => input.evaluate((element, value) => {
      element.toggleAttribute("data-inv015-hide", value);
    }, hide)));
    await input.evaluate((element, id) => {
      const pseudo = getComputedStyle(element, "::placeholder");
      const box = document.createElement("span");
      const text = document.createElement("span");
      box.id = id;
      Object.assign(box.style, {
        position: "fixed", top: "8px", right: "8px", zIndex: "2147483647",
        display: "block", background: "white", padding: "24px", lineHeight: "normal",
        overflow: "visible", pointerEvents: "none",
      });
      Object.assign(text.style, {
        fontFamily: pseudo.fontFamily, fontSize: pseudo.fontSize, fontWeight: pseudo.fontWeight,
        fontStyle: pseudo.fontStyle, fontStretch: pseudo.fontStretch,
        fontKerning: pseudo.fontKerning, fontFeatureSettings: pseudo.fontFeatureSettings,
        fontVariationSettings: pseudo.fontVariationSettings, letterSpacing: pseudo.letterSpacing,
        wordSpacing: pseudo.wordSpacing, textTransform: pseudo.textTransform,
        whiteSpace: "pre", color: "#000", lineHeight: "normal",
      });
      text.dir = getComputedStyle(element).direction;
      text.lang = element.closest("[lang]")?.lang || "ar";
      text.textContent = element.placeholder;
      box.append(text);
      document.body.append(box);
    }, id);
    reference = page.locator("#" + id);
    const expected = measure(await inkMask(page, reference, (hide) => reference.evaluate((box, value) => {
      box.firstElementChild.style.visibility = value ? "hidden" : "";
    }, hide)));
    let covered = 0;
    for (const point of expected.mask) {
      const [x, y] = point.split(",").map(Number);
      if ([-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => actual.mask.has((x + dx) + "," + (y + dy))))) {
        covered++;
      }
    }
    const metrics = { actual: [actual.width, actual.height], reference: [expected.width, expected.height],
      coverage: covered / expected.mask.size };
    assert.ok(Math.abs(actual.width - expected.width) <= 2 &&
      Math.abs(actual.height - expected.height) <= 1 && metrics.coverage >= 0.97,
    `Arabic placeholder ink differs from unclipped reference: ${JSON.stringify(metrics)}`);
    return metrics;
  } finally {
    await reference?.evaluate((box) => box.remove());
    await toggle.evaluate((style) => style.remove());
    await input.evaluate((element) => {
      element.removeAttribute("data-inv015-readex");
      element.removeAttribute("data-inv015-hide");
    });
  }
}

export async function checkReadexI006(page, { lang, title, row, bubble, search, composer, openThread }) {
  const firstHint = async (locator) => locator.evaluate((element) => ({
    family: getComputedStyle(element, "::placeholder").fontFamily,
    text: element.placeholder,
    empty: element.value === "",
  }));
  async function checkText(locator, label) {
    await locator.waitFor({ state: "visible" });
    assert.equal(firstFamily(await locator.evaluate((el) => getComputedStyle(el).fontFamily)), normal, label);
  }
  async function checkHint(locator, label) {
    await locator.waitFor({ state: "visible" });
    const hint = await firstHint(locator);
    assert.ok(hint.text && hint.empty, label + " must show a placeholder");
    assert.equal(firstFamily(hint.family), field, label);
  }
  await checkText(title, "title");
  await checkText(row, "thread row");
  await checkHint(search, "header search");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const header = lang === "ar" ? await checkArabicInk(page, search) : undefined;
  await openThread();
  await checkText(bubble, "message bubble");
  await checkHint(composer, "message box");
  const faces = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].map(({ family, status, unicodeRange }) => ({ family, status, unicodeRange }));
  });
  for (const family of [normal, field]) {
    const matching = faces.filter((face) => firstFamily(face.family) === family &&
      /U\+0?600-/i.test(face.unicodeRange) === (lang === "ar"));
    assert.ok(matching.some((face) => face.status === "loaded"), `${family} ${lang} face is loaded`);
  }
  return lang === "ar" ? {
    header,
    composer: await checkArabicInk(page, composer),
  } : {};
}

export async function checkControlFont(heading, lang) {
  await heading.waitFor({ state: "visible" });
  const actual = await heading.evaluate(async (el) => {
    await document.fonts.ready;
    return getComputedStyle(el).fontFamily;
  });
  assert.equal(firstFamily(actual), lang === "ar" ? "Alexandria Variable" : "Inter Variable");
}
