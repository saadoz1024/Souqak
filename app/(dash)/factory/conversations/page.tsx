import { FACTORY_CONTACT_UNAVAILABLE_REASON } from "../../../../lib/conversations-contract";
import {
  conversationLocale,
  type ConversationPageProps,
} from "../../../../components/conversations/page-context";
import styles from "../../../../components/conversations/conversations.module.css";

export const dynamic = "force-dynamic";

export default async function FactoryConversations({
  searchParams,
}: ConversationPageProps) {
  const locale = await conversationLocale(searchParams);
  return (
    <main
      className={styles.page}
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
    >
      <p>{FACTORY_CONTACT_UNAVAILABLE_REASON[locale]}</p>
    </main>
  );
}
