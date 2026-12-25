import { ServicesOf } from "../../../../../components/store/services";
import { listServices } from "../../../../../lib/server/services";
import { isKind, kindPage, kindWords, readAsked, servicesPage, servicesTitle } from "../../../../../lib/services";
import { reason, servicesFrame, servicesMetadata, type Search } from "../frame";

export const dynamic = "force-dynamic";
type Asked = { params: Promise<{ kind: string }>; searchParams: Search };

export async function generateMetadata({ params }: Asked) {
  const { kind } = await params;
  return servicesMetadata(isKind(kind) ? kindWords[kind].many : servicesTitle);
}

/** The companies, the models or the influencers. */
export default async function ServicesOfPage({ params, searchParams }: Asked) {
  const { kind } = await params;
  if (!isKind(kind)) return servicesFrame({ title: servicesTitle, here: servicesPage }, searchParams, async () => "missing");
  const { search, page } = readAsked(await searchParams);
  return servicesFrame({ title: kindWords[kind].many, here: store => kindPage(store, kind, search, page) }, searchParams, async ({ lang, store, member }) => {
    const found = await listServices(member, kind, { search, page: String(page), size: "12" });
    return found.ok ? <ServicesOf lang={lang} store={store} kind={kind} search={search} list={found.value} /> : reason(found.code);
  });
}
