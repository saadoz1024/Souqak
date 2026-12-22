/* V005 business activity. The list scrolls inside the card; every row is reachable with Tab. */
(() => {
  "use strict";
  const { t, svg, stepPage, button, heading } = Auth;
  const activities = [
    ["electronics", t("الإلكترونيات", "Electronics"), '<rect x="3" y="7" width="18" height="14" rx="3"/><path d="m8 3 4 4 4-4M8 15l2.5-2.5 3 3L16 13"/>'],
    ["fashion", t("الأزياء والإكسسوارات", "Fashion & accessories"), '<path d="m8 3 1.5 5.5L5 20c4 1.5 10 1.5 14 0L14.5 8.5 16 3M9.5 8.5h5"/>', true],
    ["home", t("المنزل والمعيشة", "Home & living"), '<path d="M3 11 12 4l9 7M5 10v10h14V10M9 20v-5h6v5"/>'],
    ["sports", t("الرياضة في الهواء الطلق", "Outdoor sports"), '<circle cx="12" cy="12" r="9"/><path d="M12 12c0-4 2-7 4.5-8M12 12c3.5 2 7 2 9 0M12 12c-3.5 2-5 5-4.5 8M7 5c-1 4 1 6 5 7"/>', true],
    ["beauty", t("الجمال والصحة", "Beauty & health"), '<circle cx="15" cy="9" r="6"/><path d="m10.5 13.5-7 7"/>', true],
    ["grocery", t("البقالة", "Groceries"), '<path d="M8 2h6M9 2v4l-3 4v11h7M13 2v4l2 4"/><path d="M13 15h8c0 4-2 6-4 6s-4-2-4-6Z"/>'],
    ["supplies", t("المواد الغذائية", "Food supplies"), '<path d="M8 2h6M9 2v4l-3 4v11h7M13 2v4l2 4"/><path d="M13 15h8c0 4-2 6-4 6s-4-2-4-6Z"/>'],
    ["toys", t("الألعاب ومستلزمات الأطفال", "Toys & baby"), '<rect x="3" y="10" width="18" height="11" rx="2"/><path d="M6 10V6h4v4M14 10V6h4v4"/>'],
  ];
  const row = ([id, name, shape, on]) => `<label class="choice"><span class="choice-icon">${svg(18, shape)}</span><span class="choice-name">${name}</span><input type="checkbox" name="activity" value="${id}" ${on ? "checked" : ""}></label>`;
  Auth.frame("v005", {
    title: ["التسجيل: اختر نشاطك", "Registration: your activity"],
    render: () => stepPage(`<form class="card wide" data-next="v006">
      ${heading(t("اختر نشاطك", "Choose your business activity"), t("يساعدنا في مراجعة طلبك", "Your selection helps us review your application."))}
      <div class="choices-box"><div class="choices" role="group" aria-label="${t("الأنشطة", "Activity options")}">${activities.map(row).join("")}</div></div>
      ${button(Reg.forward(t("التالي", "Next")))}</form>`, { steps: [4, 7] }),
    ready: (node) => {
      const list = node.querySelector(".choices");
      list.addEventListener("scroll", () => list.parentElement.classList.toggle("ended", list.scrollTop + list.clientHeight >= list.scrollHeight - 2));
      /* A row reached with the keyboard comes fully above the fade. */
      list.addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible")) e.target.closest("label").scrollIntoView({ block: "nearest" }); });
    },
  });
})();
