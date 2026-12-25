import { cookies } from "next/headers";
import empty from "../../../../components/store/empty.module.css";

/** A store that nobody can visit. Whether it ever was open, the page does not say. The framework draws this along with every
 * store page, so it reads nothing but the language. */
export default async function NoStore() {
  const en = (await cookies()).get("souqak-lang")?.value === "en";
  return (
    <main className={empty.empty}>
      <div className={empty.circle} aria-hidden="true"><img src="/design/search.svg" alt="" width="72" height="72" /></div>
      <h1>{en ? "We could not find this store" : "لم نجد هذا المتجر"}</h1>
      <p>{en ? "It may be closed now, or the link may be wrong." : "ربما أُغلق المتجر الآن، أو أن الرابط غير صحيح."}</p>
      <a className={empty.homeButton} href="/search">{en ? "Search the products" : "ابحث في المنتجات"}</a>
      <a className={empty.all} href="/">{en ? "Back to the home page" : "العودة إلى الصفحة الرئيسية"}</a>
    </main>
  );
}
