import type { Page } from "@playwright/test";
import type { UnreadCase } from "./unread-copy-fixture.mjs";

export function checkUnreadCopy(page: Page, lang: "ar" | "en", unreadCase: UnreadCase): Promise<void>;
