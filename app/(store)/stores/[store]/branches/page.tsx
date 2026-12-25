import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StoreBranches } from "../../../../../components/store/store-branches";
import { readIntegrations, type MapLink } from "../../../../../lib/server/integrations";
import { app } from "../../../../../lib/server/request";
import { publicBranches } from "../../../../../lib/server/store-settings";
import { branchesAddress, inWords, mapPlace, withOpenPictures, type Branch } from "../../../../../lib/store-page";
import { around, locale, read, Unavailable } from "../open-page";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ store: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await locale(), found = await read((await params).store);
  if (typeof found === "string") return { title: lang === "ar" ? "سوقك" : "Souqak" };
  const name = inWords(found.store.name, lang);
  return { title: lang === "ar" ? `سوقك | فروع ${name}` : `Souqak | Branches of ${name}` };
}

let map: MapLink | undefined;

/** The link that shows the way to each branch, as far as its place is known. */
function waysTo(branches: Branch[]): Record<string, string> {
  try {
    const { directions } = map ??= readIntegrations(process.env).map;
    return Object.fromEntries(branches.flatMap(branch => {
      const place = mapPlace(branch);
      return place ? [[branch.id, directions(place)]] : [];
    }));
  } catch {
    // One half-filled setting of any outside service lands here. The addresses are still worth showing.
    console.error("The way to a store's branches has no link: the settings of the outside services could not be read");
    return {};
  }
}

export default async function BranchesRoute({ params }: Props) {
  const { store: handle } = await params, lang = await locale();
  const [found, shop] = await Promise.all([read(handle), around()]);
  if (found === "missing") notFound();
  if (typeof found === "string" || !shop) return <Unavailable lang={lang} closed={found === "closed"} here={branchesAddress(handle)} />;

  const { guest } = (await app())!, answer = await publicBranches(guest, handle).catch(() => null);
  const branches = answer?.ok ? await withOpenPictures(guest, answer.value as Branch[], ["pictureFileId"]) : "failed";
  return <StoreBranches lang={lang} store={found.store} branches={branches} ways={branches === "failed" ? {} : waysTo(branches)} {...shop} />;
}
