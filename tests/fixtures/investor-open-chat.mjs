import { expect } from "@playwright/test";

export const conversationLabels = {
  en: {
    thread: "Open conversation", search: "Search conversations", all: "All",
    favorite: "Favorite", clear: "Clear search", empty: "No conversations match your search or filters.",
  },
  ar: {
    thread: "المحادثة المفتوحة", search: "البحث في المحادثات", all: "الكل",
    favorite: "المفضلة", clear: "مسح البحث", empty: "لا توجد محادثات تطابق البحث أو التصفية.",
  },
};

export async function expectOpenChatDuringListChanges(page, {
  paperName, clayName, paperMessage, clayMessage, labels = conversationLabels.en,
}) {
  const main = page.getByRole("main");
  const paperButton = main.getByRole("button", { name: new RegExp(RegExp.escape(paperName)) });
  const clayButton = main.getByRole("button", { name: new RegExp(RegExp.escape(clayName)) });
  const thread = main.getByRole("region", { name: labels.thread, exact: true });
  const search = main.getByRole("searchbox", { name: labels.search, exact: true });
  const all = main.getByRole("button", { name: labels.all, exact: true });
  const favorite = main.getByRole("button", { name: labels.favorite, exact: true });

  async function updateList(find, show, act) {
    const [response] = await Promise.all([
      page.waitForResponse(response => {
        const url = new URL(response.url());
        return response.request().method() === "GET" && url.pathname === "/api/messages" &&
          (url.searchParams.get("find") ?? "") === find &&
          (url.searchParams.get("show") ?? "all") === show;
      }, { timeout: 8_000 }),
      act(),
    ]);
    expect(response.status()).toBe(200);
  }

  async function expectPaperChat(step) {
    await expect(thread, `The Paper Mill chat stays visible ${step}`).toBeVisible();
    await expect(thread.getByText(paperName, { exact: true })).toBeVisible();
    await expect(thread.getByText(paperMessage, { exact: true })).toBeVisible();
  }

  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(clayButton).toBeVisible();
  await paperButton.click();
  await expectPaperChat("after opening it");
  await expect(paperButton).toHaveAttribute("aria-current", "true");

  await updateList(clayMessage, "all", () => search.fill(clayMessage));
  await expect(clayButton).toBeVisible();
  await expect(paperButton).toHaveCount(0);
  await expectPaperChat("when search removes its list row");

  await updateList("", "all", () => main.getByRole("button", { name: labels.clear, exact: true }).click());
  await expect(search).toHaveValue("");
  await expect(clayButton).toBeVisible();
  await expect(paperButton).toHaveAttribute("aria-current", "true");
  await expectPaperChat("after clearing search");

  await updateList("", "favorite", () => favorite.click());
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await expect(main.getByRole("status")).toHaveText(labels.empty);
  await expect(paperButton).toHaveCount(0);
  await expectPaperChat("under the Favorite filter");

  await updateList("", "all", () => all.click());
  await expect(clayButton).toBeVisible();
  await expect(paperButton).toHaveAttribute("aria-current", "true");
  await expectPaperChat("after restoring All");
}
