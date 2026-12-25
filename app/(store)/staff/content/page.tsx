import list from "../../../../components/store/staff-applications.module.css";
import { ContentList, ContentTabs } from "../../../../components/store/staff-content";
import { Failed } from "../../../../components/store/staff-parts";
import { readContent } from "../../../../lib/server/content";
import { contentAddress, kindOf, readContentPart, type ContentLine, type ContentRow } from "../../../../lib/staff-content";
import { staffPlaces } from "../../../../lib/staff-pages";
import { openStaffPage, staffTitle, type Search } from "../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = () => staffTitle(staffPlaces.content.name);

/** The home page, the help topics and articles, and how to reach Souqak: writing, publishing, hiding and deleting. */
export default async function ContentPage({ searchParams }: { searchParams: Search }) {
  const part = readContentPart((await searchParams).part);
  return openStaffPage("content", contentAddress(part), async (staff, lang) => {
    // An article belongs to a topic, so its form needs their names.
    const [found, topics] = await Promise.all([readContent(staff, kindOf[part][0]), part === "articles" ? readContent(staff, "topic") : null]);
    return (
      <section className={list.list}>
        <ContentTabs lang={lang} part={part} />
        {!found.ok || topics?.ok === false ? <Failed lang={lang} /> : <ContentList key={part} lang={lang} part={part} rows={found.value.rows as unknown as ContentRow[]} history={found.value.history as ContentLine[]}
          topics={(topics?.ok ? topics.value.rows : []) as unknown as ContentRow[]} account={staff.accountId} now={new Date().toISOString()} />}
      </section>
    );
  });
}
