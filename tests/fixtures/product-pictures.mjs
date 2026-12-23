// Draws the pictures of the test store's products. They are our own simple drawings, so no other
// company has rights to them. Only this code is in Git: tools/app-local.mjs draws them each time it starts.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const shade = '<ellipse cx="300" cy="500" rx="170" ry="22" fill="#000" opacity=".09"/>';
const pictures = {
  1: ["#f3ece2", '<path d="M190 210h200v220a50 50 0 0 1-50 50H240a50 50 0 0 1-50-50Z" fill="#c8643f"/><path d="M390 260h30a55 55 0 0 1 0 130h-30" fill="none" stroke="#c8643f" stroke-width="26"/><path d="M190 210h200v36H190Z" fill="#a94f2e"/>'],
  2: ["#e6eef2", '<path d="M220 130h160l55 170H165Z" fill="#f0b63c"/><path d="M288 300h24v165h-24Z" fill="#46525c"/><rect x="210" y="465" width="180" height="30" rx="15" fill="#46525c"/>'],
  3: ["#ece9f4", '<path d="M165 340V300a135 135 0 0 1 270 0v40" fill="none" stroke="#3f3a5a" stroke-width="28"/><rect x="135" y="320" width="75" height="140" rx="34" fill="#7a5fb0"/><rect x="390" y="320" width="75" height="140" rx="34" fill="#7a5fb0"/>'],
  4: ["#e7f0e8", '<path d="M245 170a55 55 0 0 1 110 0" fill="none" stroke="#2f5d46" stroke-width="20"/><rect x="180" y="165" width="240" height="325" rx="70" fill="#3f8a63"/><rect x="215" y="330" width="170" height="115" rx="22" fill="#2f6f4e"/><path d="M215 365h170" stroke="#e7f0e8" stroke-width="8"/>'],
  5: ["#f4e9e6", '<rect x="205" y="130" width="190" height="200" rx="30" fill="#b9574b"/><rect x="180" y="320" width="240" height="56" rx="24" fill="#d0695b"/><path d="M205 376l-22 118M395 376l22 118" stroke="#6b4a34" stroke-width="22" stroke-linecap="round"/>'],
  6: ["#eef1e4", '<path d="M300 330c-10-90-80-120-120-120 0 70 50 120 120 120ZM300 330c5-110 80-150 125-150 0 80-55 150-125 150ZM300 330c-25-80-10-150 10-190 35 50 30 130-10 190Z" fill="#5d9a4a"/><path d="M205 330h190l-24 165H229Z" fill="#d08a54"/><path d="M195 320h210v34H195Z" fill="#b87442"/>'],
  7: ["#e8edf5", '<path d="M250 110h100v110H250ZM250 380h100v110H250Z" fill="#33415c"/><circle cx="300" cy="300" r="112" fill="#5a75a8"/><circle cx="300" cy="300" r="86" fill="#fff"/><path d="M300 240v60l42 26" fill="none" stroke="#33415c" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>'],
  8: ["#e3f1f1", '<rect x="262" y="105" width="76" height="60" rx="12" fill="#2d5f66"/><path d="M262 165h76c0 40 42 50 42 100v190a40 40 0 0 1-40 40h-80a40 40 0 0 1-40-40V265c0-50 42-60 42-100Z" fill="#3fa0a6"/><rect x="220" y="310" width="160" height="90" fill="#e3f1f1"/>'],
  9: ["#f2eee9", '<rect x="175" y="135" width="250" height="350" rx="16" fill="#8b4a62"/><path d="M175 455h250v14a16 16 0 0 1-16 16H191a16 16 0 0 1-16-16Z" fill="#fff"/><rect x="225" y="205" width="150" height="16" rx="8" fill="#f2d9c0"/><rect x="225" y="240" width="100" height="16" rx="8" fill="#f2d9c0"/>'],
  10: ["#f6efdc", '<rect x="160" y="190" width="280" height="250" rx="60" fill="#e2a93b"/><path d="M160 260 440 370M160 370 440 260" stroke="#f6d58c" stroke-width="14"/><circle cx="300" cy="315" r="16" fill="#a8741a"/>'],
  // 11 is archived. 12 has no picture on purpose: that state has to be seen too.
};
/** Writes the pictures into `folder` and answers their paths. */
export async function drawPictures(folder) {
  const files = [];
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  for (const [n, [ground, drawing]] of Object.entries(pictures)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><rect width="600" height="600" fill="${ground}"/>${shade}${drawing}</svg>`;
    const url = await page.evaluate(async source => {
      const image = new Image(), canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 600 });
      image.src = "data:image/svg+xml," + encodeURIComponent(source);
      await image.decode();
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", 0.85);
    }, svg);
    const file = join(folder, `test-one-product-${n}.webp`);
    writeFileSync(file, Buffer.from(url.split(",")[1], "base64"));
    files.push(file);
  }
  await browser.close();
  return files;
}
