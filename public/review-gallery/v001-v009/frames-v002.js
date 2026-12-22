/* V002 account type: the merchant card is the only one with screens here */
(() => {
  "use strict";
  const { t, stepPage, button } = Auth;
  const card = (value, size, title, text, extra = "") => {
    const chosen = value === "merchant";
    return `<label class="kind ${extra}">
      <input type="radio" name="account" value="${value}" class="${chosen ? "dot" : "sr"}" ${chosen ? "checked" : 'disabled aria-describedby="kind-reason"'}>
      <span class="art" data-size="${size}"></span><span class="kind-title">${title}</span><span class="kind-text">${text}</span></label>`;
  };
  Auth.frame("v002", {
    title: ["التسجيل: نوع الحساب", "Registration: account type"],
    render: () => stepPage(`<form class="types kinds" data-next="v003">
      <h1 id="kinds-title">${t("ابدأ رحلتــــك مــــع التجــــارة الإلكترونيــــة", "Start your e-commerce journey")}</h1>
      <p class="lead">${t("سواء كنت عميلاً تبحث عن أفضل المنتجات، أو بائعًا ترغب في تنمية تجارتك، أو مستثمرًا تبحث عن فرص — كل ما تحتاجه متاح هنا في مكان واحد", "Find the products, tools, and opportunities you need as a customer, seller, or investor.")}</p>
      <div class="kind-list"><div class="kind-grid" role="radiogroup" aria-labelledby="kinds-title">
        ${card("investor", "95x120", t("سجل كمستثمر", "Register as an investor"), t("اكتشف فرص استثمارية في الأسواق.", "Discover investment opportunities in the markets."))}
        ${card("merchant", "118x120", t("سجل كتاجر", "Register as a merchant"), t("بيع منتجاتك لملايين العملاء.", "Sell your products to millions of customers."))}
        ${card("customer", "111x120", t("سجل كعميل", "Register as a customer"), t("تسوق، تتبع الطلبات، واحصل على توصيات.", "Shop, track orders, and get recommendations."))}
        ${card("verify", "220x117", t("توثيق المتجر", "Verify your store"), t("وثق متجرك في لحظات", "Verify your store in moments."), "verify")}
        ${card("supplier", "180x120", t("سجل كمورد", "Register as a supplier"), t("وفّر المنتجات للعملاء ووسّع توزيعك.", "Supply products to customers and expand your distribution."))}
        ${card("factory", "179x120", t("سجل كمصنع", "Register as a factory"), t("اعرض منتجاتك للتجار بسهولة.", "Showcase your products to merchants."))}
      </div>
      <p class="reason" id="kind-reason">${t("في هذه المعاينة يمكن التسجيل كتاجر فقط، وباقي الأنواع غير متاحة.", "This preview continues as a merchant only; the other account types are not available.")}</p></div>
      ${button(Reg.forward(t("استمرار", "Continue")))}
      <div class="help"><p class="reason" id="help-reason">${t("واتساب غير متاح في هذه المعاينة.", "WhatsApp is not available in this preview.")}</p>
        <button type="button" class="help-button" disabled aria-label="${t("التواصل عبر واتساب", "Contact on WhatsApp")}" aria-describedby="help-reason">${Auth.svg(24, '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>')}</button></div>
    </form>`, { steps: [1, 7] }),
  });
})();
