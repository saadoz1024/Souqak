import type { VendorOverviewArtwork } from "./artwork";
import { Card, CardContent, CardTitle } from "./card";
import styles from "./overview.module.css";

const copy = {
  ar: {
    heading: "المدفوعات",
    pending: "قيد التحويل",
    available: "الرصيد المتاح",
    unavailable: "غير متاح في العرض التجريبي",
  },
  en: {
    heading: "Payments",
    pending: "Pending transfer",
    available: "Available balance",
    unavailable: "Unavailable in this demo",
  },
};

export function Payments({
  lang,
  artwork,
}: {
  lang: keyof typeof copy;
  artwork: VendorOverviewArtwork;
}) {
  const text = copy[lang];
  return (
    <Card as="section" className={styles.payments} aria-label={text.heading}>
      <CardTitle>{text.heading}</CardTitle>
      <CardContent className={styles.balances}>
        {(["pending", "available"] as const).map((type) => (
          <div key={type} className={styles[type]}>
            <dl className={styles.balance}>
              <dt>{text[type]}</dt>
              <dd>{text.unavailable}</dd>
            </dl>
            <img className={styles.paymentArtwork} src={artwork[type]} alt="" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
