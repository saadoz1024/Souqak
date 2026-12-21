import type { InvestorDemoLanguage } from "./investor-demo-shell";
import comparison from "./investor-explore.module.css";
import styles from "./investor-demo-quick-comparison.module.css";

// Average order value from the seven fictional orders in the approved 30-day sample.
const averageOrderValue = 21.59;

export function InvestorDemoQuickComparison({ lang }: { lang: InvestorDemoLanguage }) {
  const ar = lang === "ar";
  const average = averageOrderValue.toLocaleString(ar ? "ar-SA-u-nu-arab" : "en", {
    style: "currency", currency: "SAR",
  });

  return <div className={`${comparison.comparison} ${styles.screen}`}>
    <header>
      <h1>{ar ? "تحليلات المتجر" : "Store analytics"}</h1>
      <p>{ar ? "بيانات طلبات تجريبية فقط." : "Synthetic order samples only."}</p>
    </header>
    <section className={styles.panel} aria-labelledby="investor-quick-comparison">
      <h2 id="investor-quick-comparison">{ar ? "مقارنة سريعة مع السوق" : "Quick market comparison"}</h2>
      <table className={comparison.table} aria-labelledby="investor-quick-comparison">
        <thead><tr>
          <th scope="col">{ar ? "المؤشر" : "Metric"}</th>
          <th scope="col">{ar ? "المتجر" : "Store"}</th>
          <th scope="col">{ar ? "متوسط السوق" : "Market average"}</th>
        </tr></thead>
        <tbody><tr>
          <th scope="row">{ar ? "متوسط قيمة الطلب" : "Average order value"}</th>
          <td><bdi>{average}</bdi></td>
          <td>{ar ? "لا توجد بيانات" : "No coverage"}</td>
        </tr></tbody>
      </table>
      <div className={styles.unavailable}>
        <button type="button" disabled aria-describedby="investor-report-unavailable">
          {ar ? "عرض تقرير المقارنة بالكامل" : "View full comparison report"}
        </button>
        <small id="investor-report-unavailable">{ar ? "غير متاح في العرض التجريبي" : "Unavailable in this demo"}</small>
      </div>
    </section>
  </div>;
}
