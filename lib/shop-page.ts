// What home, help and the information pages all need besides their own content: the header and the ways to reach us.
// Server only.
import { cache } from "react";
import type { HeaderData } from "../components/store/dashboard.tsx";
import { publicSnapshot } from "./dashboard-server.ts";
import type { HelpArticle, HelpContact, HelpTopic } from "./help.ts";
import type { HomeSlots } from "./home.ts";
import { visibleLabels } from "./labels.ts";
import { publicArticles, publicHelp, publicHome } from "./server/content.ts";
import { app } from "./server/request.ts";
import { shopVisitor } from "./visitor.ts";

export type Help = Readonly<{ topics: readonly HelpTopic[]; contacts: readonly HelpContact[] }>;

export async function shopPage(asked: Headers, here: string): Promise<{ header: HeaderData; help: Help | null }> {
  const [snapshot, { visitor, person, basket }, help] = await Promise.all([
    publicSnapshot(asked).catch(() => null), shopVisitor(asked), publishedHelp(),
  ]);
  const products = snapshot && snapshot.query(new URLSearchParams()).items;
  return {
    header: {
      products, categories: visibleLabels(products ?? []).categories,
      visitor, owner: person?.accountId ?? null, first: basket, here,
    },
    help,
  };
}

/** Read once for a page and its title. Null when nobody could read it, which is not the same as nothing published. */
export const publishedHelp = cache(async (): Promise<Help | null> => {
  try {
    const running = await app();
    if (!running) return { topics: [], contacts: [] };
    const found = await publicHelp(running.guest);
    return found.ok ? found.value as unknown as Help : null;
  } catch {
    return null;
  }
});

/** The answers of one topic, or the ones a search finds in all of them. "missing": no such topic. Null: not read. */
export async function helpAnswers(topic: string | null, words: string | null): Promise<readonly HelpArticle[] | "missing" | null> {
  try {
    const running = await app();
    if (!running) return topic === null ? [] : "missing";
    const found = await publicArticles(running.guest, topic, words);
    if (found.ok) return found.value as HelpArticle[];
    return found.code === "missing" ? "missing" : null;
  } catch {
    return null;
  }
}

/** The parts of the home page that staff published. Nothing when it could not be read: the products still show. */
export async function publishedHome(): Promise<HomeSlots> {
  try {
    const running = await app();
    const found = running && await publicHome(running.guest);
    return found?.ok ? found.value.slots as HomeSlots : {};
  } catch {
    return {};
  }
}
