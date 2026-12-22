// S012 wallet and S013 withdraw dialog. Sample data only.
"use strict";
{
  const { L, icon, head, badge, table, num, money } = Kit;
  const { code, actions, pages, empty } = List;
  const $ = (id) => document.getElementById(id);
  const frame = (Frame.params.get("frame") || "").toLowerCase() === "s013" ? "s013" : "s012";

  // Plain drawings of this page.
  const draw = (name, cls = "") => `<svg class="k-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${{
    riyal: '<path d="M10 3v14l-7 2M15 3v12M3 12l18-4M3 15.5l18-4M15 20l6-1.500"/>',
    earned: '<rect x="3" y="9" width="18" height="12" rx="3" fill="currentColor" stroke="none" opacity=".45"/><circle cx="12" cy="15" r="3" fill="currentColor" stroke="none"/><path d="M12 6V2.500M7 6.500V4.500M17 6.500V4.500"/>',
    watch: '<circle cx="12" cy="13.500" r="8.500" fill="currentColor" stroke="none" opacity=".5"/><path stroke-width="2" d="M12 9.500v4l2 1.500M9.500 2.500h5M12 3v2M4.500 5.500l1 1M19.500 5.500l-1 1"/>',
    calendar: '<rect x="3" y="4" width="18" height="17" rx="4"/><path d="M8 2v4M16 2v4M3 9.500h18M9 13.500l1.500-.8v4.300M13.500 13h2.500l-1.500 4"/>',
  }[name]}</svg>`;
  const riyal = `${draw("riyal", "riyal")}<span class="vf-sr">${L("ريال سعودي", "Saudi riyals")}</span>`;

  // The first two figures follow their period choice: value, change, amount today.
  const periods = [["all", L("الكل", "All")], ["month", L("الشهر", "Month")], ["week", L("الأسبوع", "Week")]];
  const sums = {
    earned: { all: ["14,000", "10%", "$150"], month: ["4,200", "8%", "$150"], week: ["1,050", "5%", "$150"] },
    moving: { all: ["100,070", "25%", "$250"], month: ["32,400", "12%", "$250"], week: ["7,800", "6%", "$250"] },
  };
  const change = ([, percent, today]) => `<bdi class="up">${percent}</bdi><svg class="up arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3h7.500L3 10.500Z" fill="currentColor"/><path d="m6 6 7 7" stroke="currentColor" stroke-width="1.500"/></svg><span class="vf-sr">${L("زيادة", "increase")}</span><span>+ <bdi>${today}</bdi> ${L("اليوم", "today")}</span>`;
  const sum = (key, label, pic) => `<li class="score ${key}"><span class="score-icon">${draw(pic)}</span><p class="score-label">${label}</p><p class="score-value"><bdi id="${key}-value">${sums[key].all[0]}</bdi>${riyal}</p>
    <label class="score-pick"><span class="vf-sr">${L("فترة", "Period of")} ${label}</span><select data-sum="${key}">${periods.map(([v, name]) => `<option value="${v}">${name}</option>`).join("")}</select>${icon("down")}</label><p class="score-change" id="${key}-change">${change(sums[key].all)}</p></li>`;
  const balance = `<li class="score balance"><svg class="score-mark" viewBox="0 0 136 136" aria-hidden="true"><path fill="#fff" fill-opacity=".09" d="M0 36h110a26 26 0 0 1 26 26v48a26 26 0 0 1-26 26H26a26 26 0 0 1-26-26ZM44 32C52 12 66 0 84 0s31 12 37 32Z"/><circle cx="103" cy="87" r="13" fill="#32128e" fill-opacity=".7"/></svg>
    <span class="score-icon">${icon("tone-wallet")}</span><p class="score-label">${L("رصيدك المتاح", "Available balance")}</p><p class="score-value"><bdi>18,980</bdi>${riyal}</p>
    <button type="button" class="withdraw" id="withdraw" aria-haspopup="dialog">${icon("download")}${L("سحب الرصيد", "Withdraw")}</button><p class="score-change">${L("آخر تحديث: اليوم 09:30 ص", "Updated today, 09:30 AM")}</p></li>`;

  // The line is read off the design; one square unit is one pixel at 1440.
  const line = "M0 157.500C24 149 48 131 74 131S118 138.500 140 138.500 215 109 255 109 325 118.500 358 118.500 427 87 461 87 546 106 577 106 662 46 704 46 823 169 893 169C955 169 1004 80 1032 0";
  const days = Array.from({ length: 15 }, (_, i) => 2 * i + 2);
  const chart = `<section class="k-card earnings" aria-labelledby="earnings"><div class="earnings-head"><h2 id="earnings">${L("الأرباح خلال آخر 30 يوم", "Earnings over the last 30 days")}</h2><p class="score-change">${L("مقارنة بال 30 يوم السابقة", "Compared with the previous 30 days")} <bdi class="up">10%</bdi><svg class="up arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3h7.500L3 10.500Z" fill="currentColor"/><path d="m6 6 7 7" stroke="currentColor" stroke-width="1.500"/></svg><span class="vf-sr">${L("زيادة", "increase")}</span></p></div>
    <div class="chart" dir="ltr" role="img" aria-label="${L("رسم خطي: تبدأ الأرباح قرب 570، وتصل إلى 870 في اليوم 21، ثم تنخفض إلى 530 في اليوم 26 وترتفع إلى 1,000 في اليوم 30. القيمة المحددة 680 دولارًا.", "Line chart: earnings start near 570, reach 870 on day 21, fall to 530 on day 26 and rise to 1,000 on day 30. The marked value is 680 dollars.")}">
      <div class="levels">${["1,000", "900", "800", "700", "600", "500"].map((n) => `<span>${n}</span>`).join("")}</div>
      <div class="plot"><svg viewBox="0 0 1033 192" preserveAspectRatio="none"><defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7444a4" stop-opacity=".24"/><stop offset="1" stop-color="#7444a4" stop-opacity="0"/></linearGradient></defs>
        <path class="grid" d="${[0, 1, 2, 3, 4, 5].map((i) => `M0 ${(i * 36.3 + 0.5).toFixed(1)}H1033`).join("")}"/><path fill="url(#fade)" d="${line}V192H0Z"/><path class="curve" d="${line}"/></svg>
        <span class="marker"><b>$680.00</b><i></i></span></div>
      <div class="days">${days.map((n) => `<span>${n}</span>`).join("")}</div></div></section>`;

  const states = { ended: [L("ملغاة", "Cancelled"), "ended"], moving: [L("قيد التحويل", "In transfer"), "k-orange"], paid: [L("تم الدفع", "Paid"), ""] };
  const profit = L("تحويل أرباح الطلبات", "Order earnings transfer");
  const months = { 10: L("أكتوبر", "October"), 11: L("نوفمبر", "November"), 12: L("ديسمبر", "December") };
  const list = [
    [profit, "847392", -220, "15", 11, "ended"], [profit, "958673", 300, "18", 11, "moving"], [profit, "957382", 190, "27", 10, "paid"],
    [L("رسوم خدمة المنصة", "Platform service fee"), "295873", 170, "03", 12, "paid"], [profit, "104958", 300, "18", 11, "moving"],
  ];
  const deals = `<section class="k-card deals" aria-labelledby="deals"><div class="deals-head"><h2 id="deals">${L("المعاملات", "Transactions")}</h2><p class="vf-note" id="rows-note">${L("عرض المعاملة وخياراتها غير متاح في المعاينة.", "Viewing a transaction and its options is unavailable in this preview.")}</p>
    <label class="l-choice">${draw("calendar")}<span class="vf-sr">${L("الفترة", "Period")}</span><select id="span"><option value="">${L("آخر 30 يوم", "Last 30 days")}</option>${Object.entries(months).map(([key, name]) => `<option value="${key}">${name}</option>`).join("")}</select>${icon("down", "l-arrow")}</label></div>
    <div id="rows">${table(L("المعاملات", "Transactions"), [{ label: L("العملية", "Operation") }, { label: L("رقم الطلب", "Order number") }, { label: L("المبلغ", "Amount") }, { label: L("تاريخ الطلب", "Order date") }, { label: L("الحالة", "Status") }, { label: L("الإجراءات", "Actions"), wide: true }],
      list.map(([what, id, value, day, month, state]) => [what, code(`#${id}`), `<span class="l-strong">${money(value)}</span>`, `${day} ${months[month]} 2024`, badge(...states[state]), actions(`#${id}`)]))}${empty()}</div>${pages()}</section>`;

  Frame.page({
    menu: "supplier",
    current: "wallet",
    height: 1267,
    title: frame === "s013" ? { ar: "سحب الرصيد", en: "Withdraw balance" } : { ar: "المحفظة", en: "Wallet" },
    body: `${head(L("المحفظة", "Wallet"), L("إدارة رصيدك وأرباحك وعمليات السحب", "Manage your balance, earnings and withdrawals"))}
      <ul class="scores" aria-label="${L("أرقام المحفظة", "Wallet figures")}">${sum("earned", L("إجمالي الأرباح", "Total earnings"), "earned")}${sum("moving", L("قيد التحويل", "In transfer"), "watch")}${balance}</ul>${chart}${deals}`,
  });

  document.querySelectorAll("[data-sum]").forEach((select) => select.addEventListener("change", () => {
    const now = sums[select.dataset.sum][select.value];
    $(`${select.dataset.sum}-value`).textContent = now[0];
    $(`${select.dataset.sum}-change`).innerHTML = change(now);
  }));
  $("span").addEventListener("change", (event) => {
    let shown = 0;
    document.querySelectorAll("#rows tbody tr").forEach((row, i) => {
      row.hidden = event.target.value !== "" && String(list[i][4]) !== event.target.value;
      shown += !row.hidden;
    });
    $("empty").hidden = shown > 0;
    $("found").textContent = L(`عدد الصفوف المعروضة: ${shown}`, `Rows shown: ${shown}`);
  });

  // ---------- S013, the withdraw dialog ----------
  const TOP = 28450;
  const text = (n) => n.toLocaleString("en-US");
  const full = (n) => num(L(`${n.toLocaleString("en-US", { minimumFractionDigits: 2 })} ريال`, `SAR ${n.toLocaleString("en-US", { minimumFractionDigits: 2 })}`));
  const dots = '<span class="w-dots" aria-hidden="true">•••• •••• ••••</span>';
  const dialog = `<section class="k-drawer w-dialog" role="dialog" aria-modal="true" aria-labelledby="w-title" aria-describedby="w-sub">
    <header class="w-head"><div><h2 id="w-title">${L("سحب الرصيد", "Withdraw balance")}</h2><p id="w-sub">${L("حول أرباحك إلى حسابك البنكي بأمان", "Move your earnings to your bank account safely")}</p></div><button type="button" class="w-close" data-close aria-label="${L("إغلاق", "Close")}">${icon("close")}</button></header>
    <div class="w-top"><div><p>${L("الرصيد المتاح للسحب", "Available to withdraw")}</p><strong><bdi>28,450.00</bdi>${riyal}</strong></div><span class="w-art"></span></div>
    <h3>${L("الحساب البنكي", "Bank account")}</h3>
    <div class="w-card"><span class="k-art"></span><p><strong>${L("صاحب حساب تجريبي", "Sample account holder")}</strong><span><span class="vf-sr">${L("بطاقة تنتهي بالرقم", "Card ending in")}</span>${L(`<bdi>9980</bdi> ${dots}`, `${dots} <bdi>9980</bdi>`)}</span></p><button type="button" class="w-change" disabled aria-describedby="w-note">${L("تغيير", "Change")}</button></div>
    <label class="w-label" for="amount">${L("المبلغ", "Amount")}</label>
    <div class="w-field">${draw("riyal", "riyal")}<input id="amount" type="text" inputmode="decimal" autocomplete="off" value="10,000" aria-describedby="w-error"></div>
    <div class="w-quick" role="group" aria-label="${L("مبالغ سريعة", "Quick amounts")}">${[25000, 20000, 15000, 10000, 5000].map((n) => `<button type="button" data-amount="${n}" aria-pressed="false">${text(n)}</button>`).join("")}</div>
    <p class="w-error" id="w-error" role="status"></p>
    <section class="w-sum" aria-labelledby="w-sum"><h3 id="w-sum">${L("ملخص العملية", "Summary")}</h3><dl><div><dt>${L("المبلغ", "Amount")}</dt><dd id="w-amount"></dd></div><div><dt>${L("الرسوم", "Fees")}</dt><dd>${full(0)}</dd></div><div class="w-total"><dt>${L("سيصل إليك", "You will receive")}</dt><dd id="w-get"></dd></div></dl></section>
    <p class="w-info"><svg class="k-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor" opacity=".45"/><path stroke="currentColor" stroke-width="2.200" stroke-linecap="round" d="M12 11v6M12 7.200h.01"/></svg>${L("سيتم تحويل المبلغ خلال 1 - 3 أيام عمل", "The amount is transferred within 1 - 3 working days")}</p>
    <p class="vf-note w-note" id="w-note">${L("تأكيد السحب وتغيير الحساب غير متاحين في المعاينة.", "Confirming and changing the account are unavailable in this preview.")}</p>
    <footer class="w-foot"><button type="button" class="w-main" disabled aria-describedby="w-note">${icon("download")}${L("تأكيد سحب الرصيد", "Confirm withdrawal")}</button><button type="button" class="w-cancel" data-close>${L("إلغاء", "Cancel")}</button></footer></section>`;

  const open = () => {
    Overlay.open(dialog, { cls: "w-shade", from: $("withdraw") });
    const field = $("amount");
    const quick = [...document.querySelectorAll("[data-amount]")];
    const update = () => {
      // Arabic digits are read too.
      const typed = field.value.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[,٬\s]/g, "").replace("٫", ".");
      const value = /^\d+(\.\d{1,2})?$/.test(typed) ? Number(typed) : 0;
      const wrong = !value ? L("اكتب مبلغًا أكبر من صفر.", "Enter an amount above zero.") : value > TOP ? L("المبلغ أكبر من الرصيد المتاح.", "The amount is above your available balance.") : "";
      field.setAttribute("aria-invalid", String(Boolean(wrong)));
      $("w-error").textContent = wrong;
      $("w-amount").innerHTML = $("w-get").innerHTML = full(wrong ? 0 : value);
      quick.forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.amount) === value)));
    };
    field.addEventListener("input", update);
    quick.forEach((b) => b.addEventListener("click", () => { field.value = text(Number(b.dataset.amount)); update(); }));
    update();
  };
  $("withdraw").addEventListener("click", open);
  if (frame === "s013") open();
}
