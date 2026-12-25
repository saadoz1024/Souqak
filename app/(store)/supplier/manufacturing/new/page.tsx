import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RequestForm, RequestMissing } from "../../../../../components/store/manufacturing-form";
import { formAddress, formTitle as title, requestAddress, type Factory } from "../../../../../lib/manufacturing";
import { readPartner } from "../../../../../lib/server/business-profile";
import { readManufacturing } from "../../../../../lib/server/manufacturing";
import { openSupplierPage, readQuery, supplierMetadata, type Query } from "../../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = (): Promise<Metadata> => supplierMetadata(title);

/** S016 to S018. With `factory` that one is chosen already, with `request` a draft goes on. */
export default async function NewRequestPage({ searchParams }: { searchParams: Query }) {
  const params = await readQuery(searchParams), asked = params.get("store") ?? "";
  const factory = params.get("factory") ?? "", request = params.get("request") ?? "";
  const to = (store: string) => store ? formAddress(store, { request, factory }) : "/supplier/manufacturing/new";
  const door = await openSupplierPage({ current: "factories", title, path: to(""), to, asked, right: "supplier.manufacturing.write" });
  if (!("lang" in door)) return door.page;
  const { lang, member, business, frame, notice } = door, may = (right: string) => business.permissions.includes(right);
  const rest = { lang, owner: member.accountId, store: business.id, maySend: may("supplier.manufacturing.send"), mayRead: may("supplier.manufacturing.read") };

  if (request) {
    const read = await readManufacturing("supplier", member, request);
    if (!read.ok && read.code === "missing") return frame(<RequestMissing lang={lang} store={business.id} />);
    if (!read.ok) return notice(read.code === "denied" ? "denied" : "failed");
    // Sent already: it can be read, and not written any more.
    if (read.value.status !== "draft") redirect(requestAddress(business.id, read.value.id));
    return frame(<RequestForm key={read.value.id} {...rest} draft={read.value} factories={read.value.factories ?? []} lost={false} />);
  }
  const found = factory ? await readPartner(member, "factory", factory) : null;
  const chosen: Factory[] = found?.ok ? [{ id: found.value.id, name: found.value.name, city: found.value.city, available: true }] : [];
  return frame(<RequestForm key={"new " + factory} {...rest} draft={null} factories={chosen} lost={!!found && !found.ok} />);
}
