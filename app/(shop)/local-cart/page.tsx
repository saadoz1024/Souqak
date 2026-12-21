import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { readLocalCart } from "../../../lib/server/local-cart";
import { LocalCart } from "./local-cart";

export default async function LocalCartPage() {
  const cart = await readLocalCart(await headers());
  if (!cart) notFound();
  const lang = (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
  return (
    <main>
      <dialog open className="collection" aria-labelledby="local-cart-title">
        <div className="between">
          <h1 id="local-cart-title">{lang === "ar" ? "السلة" : "Cart"}</h1>
        </div>
        <div className="collectionBody">
          {cart === "unavailable" ? (
            <p>{lang === "ar" ? "تعذر تحميل السلة. حاول مرة أخرى." : "Couldn’t load your cart. Try again."}</p>
          ) : <LocalCart {...cart} lang={lang} />}
        </div>
      </dialog>
    </main>
  );
}
