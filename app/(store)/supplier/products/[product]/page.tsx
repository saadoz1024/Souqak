import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ProductForm, ProductGone } from "../../../../../components/store/product-form";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../../components/store/supplier-frame";
import type { Details, Stored } from "../../../../../lib/product-form";
import { readOptions } from "../../../../../lib/server/product-options";
import { readProduct } from "../../../../../lib/server/products";
import { readMinimum } from "../../../../../lib/server/quotes";
import { openSupplier, supplierHeader } from "../../../../../lib/server/supplier-page";

export const dynamic = "force-dynamic";
const base = "/supplier/products";
const titles = { new: { ar: "إضافة منتج جديد", en: "Add a new product" }, edit: { ar: "تعديل المنتج", en: "Edit product" } };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

type Props = { params: Promise<{ product: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [lang, { product }] = [await locale(), await params];
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + titles[product === "new" ? "new" : "edit"][lang] };
}

/** The vendor's form for a supplier. With the address "new" for a product that is not there yet. */
export default async function ProductPage({ params, searchParams }: Props) {
  const [{ product }, { store: given }, lang, sent] = await Promise.all([params, searchParams, locale(), headers()]);
  const asked = typeof given === "string" ? given : "", isNew = product === "new", title = titles[isNew ? "new" : "edit"];
  const address = (store: string) => `${base}/${encodeURIComponent(product)}` + (store && "?" + new URLSearchParams({ store }));
  const door = await openSupplier(sent, asked, "supplier.catalog.write");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(address(asked)) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(address(door.business.id));
  const header = await supplierHeader(sent, door.kind, address(asked));
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="products" header={header} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href={address("")} stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door, may = (right: string) => business.permissions.includes(right);
  const gone = (why: "missing" | "archived") => frame(<ProductGone lang={lang} store={business.id} why={why} base={base} />);
  let stored: Stored | null = null;
  if (!isNew) {
    const [found, more, least] = await Promise.all([readProduct(member, product), readOptions(member, product), readMinimum(member, product)]);
    if (found.ok ? !found.value.product : found.code === "missing") return gone("missing");
    if (!found.ok || !more.ok || !least.ok) return frame(<SupplierNotice lang={lang} kind="failed" title={title} />);
    if (found.value.product!.status === "archived") return gone("archived");
    // The form reads the pictures itself, because it can ask for them again.
    stored = { product: found.value.product!, details: more.value.product as Details, pictures: null, minimum: least.value };
  }
  // The server keeps categories, brands and specifications for vendors only, so these boxes stay away (terms: null).
  return frame(<ProductForm key={product} lang={lang} owner={member.accountId} store={business.id} stored={stored} terms={null} base={base}
    rights={{ publish: may("supplier.catalog.publish"), stock: may("supplier.stock.write"), terms: false }} />);
}
