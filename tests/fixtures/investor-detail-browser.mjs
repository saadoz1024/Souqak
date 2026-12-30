import assert from "node:assert/strict";
import { join } from "node:path";
import { expect } from "@playwright/test";

const screens = [
  {
    lang: "en", paper: "Paper Mill", subject: "Conversation", thread: "Open conversation",
    denied: "Conversations are unavailable in this session.", unavailable: "This conversation is unavailable.",
  },
  {
    lang: "ar", paper: "مصنع الورق", subject: "محادثة", thread: "المحادثة المفتوحة",
    denied: "لا يمكنك الوصول إلى المحادثات في هذه الجلسة.", unavailable: "هذه المحادثة غير متاحة.",
  },
];
const sizes = [{ width: 1366, height: 900 }, { width: 390, height: 844 }];
const matrix = screens.flatMap(screen => sizes.map(size => ({ ...screen, ...size })));

export async function checkInvestorDetail(t, {
  origin, sql, addPerson, session, investor, paperId, sendPaperReply, output,
}) {
  const noticeReader = await addPerson("investor-notice-reader");
  await sql(`INSERT INTO souqak.memberships
    SELECT $1, 'fund', true, ARRAY(SELECT right_name FROM unnest(permissions) AS right_name
      WHERE right_name LIKE 'investor.%')
    FROM souqak.memberships WHERE merchant_id='fund' AND user_id=$2`, [noticeReader.accountId, investor.accountId]);
  const { context: investorContext } = await session(investor);
  const { context: noticeContext } = await session(noticeReader);
  const threadPath = `/api/messages/${paperId}`;
  const isThread = url => url.origin === origin && url.pathname === threadPath &&
    url.searchParams.get("business") === "fund";
  const setParticipant = business =>
    sql("UPDATE messaging.conversations SET asker_business=$2 WHERE id=$1", [paperId, business]);
  const save = async (page, name) => {
    if (output) await page.screenshot({ path: join(output, `inv016-${name}.png`), animations: "disabled" });
  };

  try {
    for (const { lang, width, height, paper, subject, thread, denied, unavailable } of matrix) {
      const address = `${origin}/investor/conversations?lang=${lang}`;
      await t.test(`INV-016 refuses notification-only direct entry (${lang}, ${width}px)`, async () => {
        assert.equal((await noticeContext.request.get(origin + "/api/notifications/unread")).status(), 200);
        const refused = await noticeContext.request.get(`${origin}${threadPath}?business=fund`, {
          headers: { "x-souqak-account": noticeReader.accountId },
        });
        assert.equal(refused.status(), 403);
        assert.deepEqual(await refused.json(), { error: "denied" });

        const page = await noticeContext.newPage();
        const requests = [];
        page.on("request", request => {
          const { pathname } = new URL(request.url());
          if (pathname === "/api/messages" || pathname.startsWith("/api/messages/")) requests.push(pathname);
        });
        try {
          await page.setViewportSize({ width, height });
          await page.goto(address);
          await expect(page.getByRole("heading", { name: denied, exact: true })).toBeVisible();
          await expect(page.getByRole("region", { name: thread, exact: true })).toHaveCount(0);
          await expect(page.locator("main ul li")).toHaveCount(0);
          assert.deepEqual(requests, []);
          await save(page, `${lang}-${width}-denied`);
        } finally {
          await page.close();
        }
      });

      await t.test(`INV-016 hides messages when the participant changes before the receipt (${lang}, ${width}px)`, async () => {
        await sendPaperReply(`Stored INV-016 reply (${lang})`);
        const page = await investorContext.newPage();
        try {
          await page.setViewportSize({ width, height });
          await page.goto(address);
          await page.route(isThread, async route => {
            if (route.request().method() === "PATCH") await setParticipant("test-one");
            await route.continue();
          });
          const row = page.locator("main ul li")
            .filter({ has: page.getByText(subject, { exact: true }) })
            .filter({ has: page.getByText(paper, { exact: true }) });
          await expect(row).toHaveCount(1);
          const read = page.waitForResponse(response => isThread(new URL(response.url())) &&
            response.request().method() === "GET");
          const receipt = page.waitForResponse(response => isThread(new URL(response.url())) &&
            response.request().method() === "PATCH");
          const [fetched, refused] = await Promise.all([read, receipt, row.getByRole("button").click()]);
          assert.equal(fetched.status(), 200);
          assert.equal(refused.status(), 404);
          assert.deepEqual(await refused.json(), { error: "missing" });
          await expect(page.getByRole("heading", { name: unavailable, exact: true })).toBeVisible();
          await expect(page.getByRole("region", { name: thread, exact: true })).toHaveCount(0);
          await expect(page.getByText("First message", { exact: true })).toHaveCount(0);
          await save(page, `${lang}-${width}-unavailable`);
        } finally {
          try {
            await page.close();
          } finally {
            await setParticipant("fund");
          }
        }
      });
    }
  } finally {
    await Promise.all([investorContext.close(), noticeContext.close()]);
  }
}
