import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { FactoryNotice } from "../../../../components/store/factory-frame";
import { FactoryHome } from "../../../../components/store/factory-home";
import type { Locale } from "../../../../lib/catalog";
import { homeAddress, homeRights, homeTitle as title, part, shownNotices, type Home, type Requests } from "../../../../lib/factory-home";
import { openFactory } from "../../../../lib/server/factory-page";
import { listManufacturing } from "../../../../lib/server/manufacturing";
import { listNotices, type NoticeList } from "../../../../lib/server/notifications";
import { factoryFigures, type FactoryFigures } from "../../../../lib/server/reports";
import type { Business, Member } from "../../../../lib/server/request";
import { factoryMetadata, openFactoryPage, readQuery, type Query } from "../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Promise<Metadata> => factoryMetadata(title);

/** F001: what waits for the factory, and what it is asked for most. */
export default async function HomePage({ searchParams }: { searchParams: Query }) {
  const asked = (await readQuery(searchParams)).get("store") ?? "", [requests, reports] = homeRights;
  // The door takes one right, and a person may hold only the second.
  const right = (await openFactory(await headers(), asked, requests)).kind === "denied" ? reports : requests;
  const door = await openFactoryPage({ current: "home", title, path: homeAddress(), to: homeAddress, asked, right });
  if (!("lang" in door)) return door.page;
  const { lang, member, business, frame } = door;
  return frame(<Suspense fallback={<FactoryNotice lang={lang} kind="loading" title={title} />}><Content lang={lang} member={member} business={business} /></Suspense>);
}

async function Content({ lang, member, business }: { lang: Locale; member: Member; business: Business }) {
  const requests = (status: string) => part<Requests>(listManufacturing("factory", member, new URLSearchParams({ status })));
  const [fresh, making, asked, notices] = await Promise.all([requests("new"), requests("production"),
    part<FactoryFigures>(factoryFigures(member, { days: "30" })), part<NoticeList>(listNotices(member, { size: String(shownNotices) }))]);
  const home: Home = { fresh, making, asked, notices }, parts = Object.values(home);
  // With nothing to show, the whole page says what is wrong.
  if (parts.every(({ kind }) => kind !== "open"))
    return <FactoryNotice lang={lang} kind={parts.some(({ kind }) => kind === "failed") ? "failed" : "denied"} title={title} />;
  return <FactoryHome lang={lang} store={business.id} name={business.name} permissions={business.permissions} home={home} />;
}
