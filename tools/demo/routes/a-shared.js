/* Shared helpers may go here. Slices own the other files in this folder. */
SouqakDemo.routes({
  rules: [
    /* The header writes the other language as plain text. The page's own button, which only phones show, does the work. */
    { from: ["V022", "V023", "V024", "V025"], on: ".store-bar > span", lang: "other", widths: [801, 9999], run: () => { document.querySelector("#language").click(); } },
  ],
});
