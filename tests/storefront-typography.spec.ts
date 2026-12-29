import { expect, test, type Page } from "@playwright/test";

// Computed CSS only shows what was asked for. CSS.getPlatformFontsForNode
// reports the faces Chrome really used to draw each element's own text.
type Sample = {
  selector: string;
  text: string;
  weight: string;
  arabic: boolean;
  latin: boolean;
  fonts: string[];
};

async function renderedFonts(page: Page): Promise<Sample[]> {
  await page.evaluate(() => document.fonts.ready);
  const nodes = await page.evaluate(() =>
    [...document.body.querySelectorAll<HTMLElement>("*")]
      .filter((el) => !el.closest("svg,script,style,noscript,select"))
      .flatMap((el) => {
        const text = [...el.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent)
          .join("")
          .trim();
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        // Screen-reader-only and closed-menu text is never painted.
        if (!text || box.width < 2 || box.height < 2) return [];
        if (style.visibility === "hidden") return [];
        const id = String(document.querySelectorAll("[data-type-id]").length);
        el.dataset.typeId = id;
        const name =
          el.tagName.toLowerCase() +
          [...el.classList].map((c) => `.${c}`).join("");
        const parent = el.parentElement?.classList[0];
        return [
          {
            id,
            selector: parent ? `.${parent} > ${name}` : name,
            text: text.slice(0, 40),
            weight: style.fontWeight,
            arabic: /\p{Script=Arabic}/u.test(text),
            latin: /\p{Script=Latin}/u.test(text),
          },
        ];
      }),
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
  const samples: Sample[] = [];
  for (const { id, ...node } of nodes) {
    const { nodeId } = await cdp.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: `[data-type-id="${id}"]`,
    });
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    if (!fonts.length) continue;
    samples.push({
      ...node,
      fonts: fonts.map(
        (f) =>
          `${f.familyName}${f.isCustomFont ? "" : " (system)"} x${f.glyphCount}`,
      ),
    });
  }
  return samples;
}

/** What Chrome drew in the visible fields: their value or hint is in a part that the page cannot see. */
async function fieldFonts(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  type Node = typeof root;
  const parts = (node: Node): Node[] => [
    node, ...[...(node.children ?? []), ...(node.shadowRoots ?? [])].flatMap(parts),
  ];
  const drawn: string[] = [];
  for (const field of parts(root).filter((node) => node.nodeName === "INPUT"))
    for (const { nodeId } of parts(field)) {
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      drawn.push(...fonts.map((f) => `${f.familyName}${f.isCustomFont ? "" : " (system)"}`));
    }
  return drawn;
}

for (const lang of ["en", "ar"] as const) {
  for (const path of [
    "/",
    "/?category=electronics",
    "/?product=iphone",
    "/about",
    "/privacy",
    "/returns",
    "/terms",
  ]) {
    test(`rendered storefront fonts: ${lang} ${path}`, async ({
      page,
      context,
      baseURL,
    }, info) => {
      await context.addCookies([
        { name: "souqak-lang", value: lang, url: baseURL! },
      ]);
      const fontRequests: string[] = [];
      page.on("request", (request) => {
        if (request.resourceType() === "font") fontRequests.push(request.url());
      });
      await page.goto(path, { waitUntil: "networkidle" });
      await expect(page.locator("html")).toHaveAttribute(
        "dir",
        lang === "en" ? "ltr" : "rtl",
      );
      const samples = await renderedFonts(page);
      const faces = await page.evaluate(() =>
        [...document.fonts]
          .filter((face) => face.status === "loaded")
          .map((face) => `${face.family} ${face.weight}`),
      );
      await info.attach("rendered-fonts.json", {
        body: JSON.stringify({ faces: [...new Set(faces)], samples }, null, 2),
        contentType: "application/json",
      });

      // 29 December 2026: Readex Pro in both languages, on the search page only (W031).
      const search = path === "/?category=electronics";
      const expected = search ? "Readex Pro" : lang === "en" ? "Inter Tight" : "Alexandria";
      const latin = samples.filter((s) => s.latin && !s.arabic);
      const arabic = samples.filter((s) => s.arabic);
      const primary = lang === "en" ? latin : arabic;
      expect(primary.length).toBeGreaterThan(0);
      for (const sample of primary)
        expect
          .soft(sample.fonts.join(), `${sample.selector} "${sample.text}"`)
          .toContain(expected);
      // Arabic words on an English page (such as the language switch) keep the Arabic font.
      for (const sample of arabic)
        expect
          .soft(sample.fonts.join(), `${sample.selector} "${sample.text}"`)
          .toContain(search ? "Readex Pro" : "Alexandria");
      expect(faces.join()).toContain(
        search
          ? "Souqak Readex 160 700"
          : lang === "en"
            ? "Inter Tight Variable 100 900"
            : "Alexandria Variable 100 900",
      );
      if (search) {
        for (const sample of samples)
          expect.soft(sample.fonts.join(), sample.selector).not.toMatch(/Alexandria|Inter/);
        const fields = await fieldFonts(page);
        expect(fields.length).toBeGreaterThan(0);
        expect(new Set(fields)).toEqual(new Set(["Readex Pro"]));
        for (const field of await page.locator("input:visible").all())
          await expect(field).toHaveCSS("font-family", /^"Souqak Readex Field"/);
      }
      expect(fontRequests.length).toBeGreaterThan(0);
      for (const url of fontRequests)
        expect(new URL(url).origin).toBe(new URL(baseURL!).origin);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
    });
  }
}

for (const lang of ["en", "ar"] as const) {
  test(`the font follows the page between home and search: ${lang}`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "souqak-lang", value: lang, url: baseURL! }]);
    const own = lang === "en" ? "Inter Tight" : "Alexandria";
    const drawn = async (font: string) => {
      const text = (await renderedFonts(page)).filter((s) => (lang === "en" ? s.latin && !s.arabic : s.arabic));
      expect(text.length).toBeGreaterThan(10);
      for (const sample of text)
        expect.soft(sample.fonts.join(), `${sample.selector} "${sample.text}"`).toContain(font);
    };
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(() => Object.assign(window, { sameDocument: true }));
    await drawn(own);
    await page.locator('header a[href="?shop=1"]').click();
    await expect(page.getByTestId("result-status")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await drawn("Readex Pro");
    await page.goBack();
    await expect(page.getByTestId("result-status")).toHaveCount(0);
    await drawn(own);
    await page.goForward();
    await expect(page.getByTestId("result-status")).toBeVisible();
    await drawn("Readex Pro");
    expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
  });
}
