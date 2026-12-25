import { cookies, headers } from "next/headers";
import { HelpPage } from "../../../components/store/help";
import { shopPage } from "../../../lib/shop-page";

/** A topic that staff have taken down, or a wrong address: the topics that are there. */
export default async function NoSuchTopic() {
  const lang = (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;
  const { header, help } = await shopPage(await headers(), "/help");
  return <HelpPage lang={lang} header={header} help={help} missing />;
}
