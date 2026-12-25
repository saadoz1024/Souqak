import { cookies } from "next/headers";
import empty from "../../../../components/store/empty.module.css";

/** A product that is not for sale. Whether it ever was, the page does not say. The framework draws this along with every product page,
 * so it reads nothing but the language. */
export default async function NotForSale() {
  const en = (await cookies()).get("souqak-lang")?.value === "en";
  return (
    <main className={empty.empty}>
      <div className={empty.circle} aria-hidden="true"><img src="/design/search.svg" alt="" width="72" height="72" /></div>
      <h1>{en ? "This product is not for sale" : "هذا المنتج غير معروض للبيع"}</h1>
      <p>{en ? "Its store may have stopped selling it, or the link may be wrong." : "ربما توقف المتجر عن بيعه، أو أن الرابط غير صحيح."}</p>
      <a className={empty.homeButton} href="/search">{en ? "Search for another product" : "ابحث عن منتج آخر"}</a>
      <a className={empty.all} href="/">{en ? "Back to the home page" : "العودة إلى الصفحة الرئيسية"}</a>
    </main>
  );
}
