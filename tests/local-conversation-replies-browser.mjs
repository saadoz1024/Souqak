import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

let handle;
const server = createServer((request, response) => handle(request, response));
await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const origin = `http://127.0.0.1:${port}`;
const output = process.argv[2];
let app, browser;
try {
  assert.equal(process.env.SOUQAK_DATABASE_URL, undefined);
  Object.assign(process.env, {
    NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", SOUQAK_DASHBOARD_ORIGIN: origin,
    SOUQAK_LOCAL_CONVERSATIONS: "1", SOUQAK_LOCAL_CONVERSATION_REPLIES: "1",
  });
  const { default: next } = await import("next");
  const { selectLocalConversationAuthority } = await import("../lib/dashboard-server.ts");
  app = next({ dev: false, hostname: "127.0.0.1", port });
  await app.prepare();
  handle = app.getRequestHandler();
  browser = await chromium.launch({ channel: "chrome" });
  if (output) await mkdir(output, { recursive: true });

  const endpoint = "/api/local-conversations";
  const session = "/api/dashboard/session";
  const roles = [
    ["SUP-028", "supplier", "demo-supplier-quote", { en: "Demo quote", ar: "عرض تجريبي" }],
    ["INV-021", "investor", "demo-investor-update", { en: "Demo update", ar: "تحديث تجريبي" }],
  ];
  const words = {
    en: {
      write: "Write a draft", text: "Draft text", review: "Review draft", back: "Back to conversations",
      simulate: "Simulate reply", saved: "Reply simulated. No message was sent.",
      cancel: "Cancel draft", canceled: "Draft canceled.",
      failed: "The reply simulation failed. Your draft is still here. Try again.",
      empty: "There are no conversations.",
    },
    ar: {
      write: "كتابة مسودة", text: "نص المسودة", review: "مراجعة المسودة", back: "العودة إلى المحادثات",
      simulate: "محاكاة الرد", saved: "تمت محاكاة الرد. لم تُرسل أي رسالة.",
      cancel: "إلغاء المسودة", canceled: "أُلغيت المسودة.",
      failed: "تعذّرت محاكاة الرد. مسودتك محفوظة هنا ويمكنك إعادة المحاولة.",
      empty: "لا توجد محادثات.",
    },
  };

  async function assign(context, role, principal) {
    const bootstrap = await context.request.post(origin + session, { headers: { Origin: origin } });
    assert.equal(bootstrap.status(), 204);
    const status = await context.request.get(origin + session);
    assert.equal(status.status(), 204);
    const headers = {
      Origin: origin,
      Host: `127.0.0.1:${port}`,
      Cookie: bootstrap.headers()["set-cookie"].split(";")[0],
      "X-Session-Instance": status.headers()["x-session-instance"],
    };
    assert.equal(selectLocalConversationAuthority(new Request(origin + endpoint, { method: "POST", headers }), {
      source: "synthetic", permission: "local.conversations.read", activeMembership: true,
      principal, role, tenant: "synthetic-merchant-a", replyPermission: "local.conversations.reply.simulate",
    }), true);
    return { Origin: origin, "X-Session-Instance": headers["X-Session-Instance"] };
  }

  for (const [requirement, role, id, title] of roles) {
    for (const [layout, viewport] of [
      ["desktop", { width: 1366, height: 900 }], ["phone", { width: 390, height: 844 }],
      ...(output ? [["comparison", { width: 1440, height: role === "supplier" ? 1185 : 1221 }]] : []),
    ]) {
      for (const [lang, copy] of Object.entries(words)) {
        if (layout === "comparison" && lang !== "ar") continue;
        const context = await browser.newContext({ viewport, baseURL: origin });
        try {
          await assign(context, role, `synthetic-${role}-a`);
          const page = await context.newPage();
          const errors = [];
          page.on("pageerror", error => errors.push(error.message));
          const attempts = [];
          await page.route("**" + endpoint, async route => {
            const data = route.request().postDataJSON();
            if (data.action !== "simulate-reply") return route.continue();
            attempts.push(data);
            if (attempts.length === 1) return route.fulfill({ status: 503 });
            return route.continue();
          });
          const path = `/${role}/conversations?lang=${lang}`;
          assert.equal((await page.goto(path)).status(), 200);
          await expect(page.getByRole("main")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
          const row = page.getByRole("button", { name: new RegExp(title[lang]) });
          await row.click();
          await expect(page.getByRole("heading", { name: title[lang] })).toBeFocused();
          if (layout !== "phone") await expect(row).toBeVisible();
          if (layout === "phone") await expect(row).toBeHidden();
          const draft = "  Synthetic reply\nالرد التجريبي  ";
          const write = page.getByRole("button", { name: copy.write });
          await write.focus();
          await write.press("Enter");
          const field = page.getByRole("textbox", { name: copy.text });
          await expect(field).toBeFocused();
          if (layout === "comparison") {
            await page.evaluate(async () => {
              await document.fonts.ready;
              document.activeElement.blur();
              window.scrollTo(0, 0);
            });
            await page.screenshot({ path: `${output}/${requirement}-comparison-ar.png` });
            console.log(`${new Date().toISOString()} ${requirement} Arabic open composer captured at ${viewport.width}×${viewport.height}`);
            continue;
          }
          await field.fill("Canceled synthetic draft");
          await page.getByRole("button", { name: copy.cancel }).press("Enter");
          await expect(page.getByText(copy.canceled, { exact: true })).toBeVisible();
          await expect(write).toBeFocused();
          await write.press("Enter");
          await expect(field).toHaveValue("");
          await field.fill(draft);
          await page.getByRole("button", { name: copy.review }).click();
          await page.getByRole("button", { name: copy.simulate }).click();
          await expect(page.getByRole("main").getByRole("alert")).toHaveText(copy.failed);
          await expect(field).toHaveValue(draft);
          await expect(field).toBeFocused();
          if (output) await page.screenshot({ path: `${output}/${requirement}-${layout}-${lang}-failed.png`, fullPage: true });
          await page.getByRole("button", { name: copy.review }).click();
          const response = page.waitForResponse(response =>
            new URL(response.url()).pathname === endpoint && response.request().postDataJSON().action === "simulate-reply");
          await page.getByRole("button", { name: copy.simulate }).click();
          const accepted = await response;
          assert.equal(accepted.status(), 200);
          assert.deepEqual(await accepted.json(), { simulated: true });
          await expect(page.getByText(copy.saved, { exact: true })).toBeVisible();
          assert.deepEqual(attempts, Array(2).fill({ action: "simulate-reply", id, text: draft }));
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          await page.getByRole("button", { name: copy.back }).click();
          await row.click();
          await expect(page.getByRole("button", { name: copy.write })).toBeVisible();
          await expect(page.getByText("Synthetic reply", { exact: false })).toHaveCount(0);
          assert.deepEqual(errors, []);

          const observer = await browser.newContext({ viewport });
          try {
            const headers = await assign(observer, role, `synthetic-${role}-observer`);
            const list = await observer.request.post(origin + endpoint, { headers, data: { action: "list" } });
            assert.deepEqual(await list.json(), { area: role, items: [] });
            headers["X-Conversation-Generation"] = list.headers()["x-conversation-generation"];
            for (const data of [{ action: "detail", id }, { action: "simulate-reply", id, text: draft }]) {
              const denied = await observer.request.post(origin + endpoint, { headers, data });
              assert.equal(denied.status(), 404);
              assert.deepEqual(await denied.json(), { error: "unavailable" });
            }
            const deniedPage = await observer.newPage();
            await deniedPage.goto(origin + path);
            await expect(deniedPage.getByText(copy.empty)).toBeVisible();
            await expect(deniedPage.getByRole("button", { name: copy.write })).toHaveCount(0);
          } finally {
            await observer.close();
          }
          console.log(`${new Date().toISOString()} ${requirement} ${layout} ${lang} passed failure recovery, retry and nonparticipant denial`);
        } finally {
          await context.close();
        }
      }
    }
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  await app?.close();
}
