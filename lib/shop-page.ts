// What home, help and the information pages all need besides their own content: the header and the ways to reach us.
// Server only.
import type { HeaderData } from "../components/store/dashboard.tsx";
import { publicSnapshot } from "./dashboard-server.ts";
import type { HelpContact, HelpTopic } from "./help.ts";
import { visibleLabels } from "./labels.ts";
import { publicHelp } from "./server/content.ts";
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

/** Null when nobody could read it, which is not the same as nothing published. */
async function publishedHelp(): Promise<Help | null> {
  try {
    const running = await app();
    if (!running) return { topics: [], contacts: [] };
    const found = await publicHelp(running.guest);
    return found.ok ? found.value as unknown as Help : null;
  } catch {
    return null;
  }
}
