import type { Metadata } from "next";
import { FactoryRequestPage } from "../../../../../components/store/factory-request";
import { readRequests, requestAddress, requestsAddress, requestTitle as title } from "../../../../../lib/factory-requests";
import { readManufacturing } from "../../../../../lib/server/manufacturing";
import shared from "../../../../../components/store/products.module.css";
import { factoryMetadata, openFactoryPage, readQuery, type Query } from "../../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Promise<Metadata> => factoryMetadata(title);

/** F003: one request, its quote, its production and its handover. */
export default async function RequestPage({ params, searchParams }: { params: Promise<{ request: string }>; searchParams: Query }) {
  const { request } = await params, asked = (await readQuery(searchParams)).get("store") ?? "", bare = "/factory/requests/" + encodeURIComponent(request);
  const door = await openFactoryPage({ current: "requests", title, path: bare, to: store => store ? requestAddress(store, request) : bare, asked, right: "factory.request.read" });
  if (!("lang" in door)) return door.page;
  const { lang, member, business, frame, notice } = door, read = await readManufacturing("factory", member, request), back = requestsAddress(business.id, readRequests(new URLSearchParams()));
  if (!read.ok && read.code === "missing") return frame(<div className={shared.page}><h1>{title[lang]}</h1><div className={shared.notice}><p>{lang === "ar" ? "هذا الطلب غير موجود في مصنعك." : "This request is not in your factory."}</p>
    <a href={back}>{lang === "ar" ? "عرض كل الطلبات" : "See all requests"}</a></div></div>);
  if (!read.ok) return notice(read.code === "denied" ? "denied" : "failed");
  const may = (right: string) => business.permissions.includes("factory." + right);
  return frame(<FactoryRequestPage key={read.value.id} lang={lang} owner={member.accountId} store={business.id} back={back} request={read.value}
    rights={{ quote: may("request.quote"), reject: may("request.reject"), plan: may("production.plan"), progress: may("production.progress"), handover: may("production.handover") }} />);
}
