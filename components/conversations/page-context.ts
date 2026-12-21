import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import type { ConversationLocale } from "./copy";
import { localConversationsHost } from "./local-host";

export type ConversationPageProps = {
  searchParams: Promise<{ lang?: string | string[] }>;
};

export async function conversationLocale(
  searchParams: ConversationPageProps["searchParams"],
): Promise<ConversationLocale> {
  const request = await headers();
  if (
    !localConversationsHost(
      process.env.SOUQAK_LOCAL_CONVERSATIONS,
      process.env.SOUQAK_DASHBOARD_ORIGIN,
      request.get("host"),
      process.env.RENDER !== undefined ||
        Object.hasOwn(globalThis, "souqakGatedOrigin"),
    )
  )
    notFound();

  const { lang } = await searchParams;
  if (lang === "en" || lang === "ar") return lang;
  return (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
}
