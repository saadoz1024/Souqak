import type { DemoText, FactorySpecificationRead, FactoryRequestSpecifications } from "../../lib/demo-contract";
import styles from "./factory-request-specifications.module.css";

type FactoryRequestSpecificationSelection = Pick<FactorySpecificationRead, "date"> & {
  factorySpecifications: FactoryRequestSpecifications;
};

const copy = {
  ar: {
    title: "تفاصيل الطلب",
    sizes: "المقاسات",
    color: "اللون",
    fabric: "نوع القماش",
    print: "الطباعة",
    date: "تاريخ الطلب",
  },
  en: {
    title: "Request details",
    sizes: "Sizes",
    color: "Color",
    fabric: "Fabric type",
    print: "Print",
    date: "Request date",
  },
};

export default function FactoryRequestSpecifications({ selection, lang }: {
  selection: FactoryRequestSpecificationSelection;
  lang: keyof DemoText;
}) {
  const { factorySpecifications: specifications, date } = selection;
  const text = copy[lang];
  const dateLabel = new Intl.DateTimeFormat(lang === "ar" ? "ar-SA" : "en-GB", {
    calendar: "gregory",
    numberingSystem: "latn",
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(date));

  return (
    <section className={styles.section} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <h2 className={styles.title}>{text.title}</h2>
      <dl className={styles.rows}>
        <div className={styles.row}>
          <dt>{text.sizes}</dt>
          <dd><bdi dir="ltr">{specifications.sizes}</bdi></dd>
        </div>
        <div className={styles.row}>
          <dt>{text.color}</dt>
          <dd><bdi>{specifications.color[lang]}</bdi></dd>
        </div>
        <div className={styles.row}>
          <dt>{text.fabric}</dt>
          <dd className={styles.fabric}><bdi>{specifications.fabric[lang]}</bdi></dd>
        </div>
        <div className={styles.row}>
          <dt>{text.print}</dt>
          <dd><bdi>{specifications.print[lang]}</bdi></dd>
        </div>
        <div className={styles.row}>
          <dt>{text.date}</dt>
          <dd><time dateTime={date}>{dateLabel}</time></dd>
        </div>
      </dl>
    </section>
  );
}
