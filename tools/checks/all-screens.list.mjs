// Every screen of Souqak, one line each: what stands behind it today, and how all-screens.mjs opens it.
//
// A new screen: change its line. `state` becomes works() or without("what is left out and why"), and `page` says how to
// open it. Nothing else has to be written, and `node tools/checks/all-screens.mjs --ledger` prints the ledger from here.
//
//   screen(id, checkpoint, name, state, address, page)
//
// checkpoint  0 to 5, when the plan wants it ready. `--until=<n>` makes every screen up to n a must.
// state       works() · without(what and why) · sample(why) · missing(why)
// address     the real address for a person who reads the ledger, null while there is none
// page        null while there is no real page, else { at, ... }:
//   at        the address the check opens with data. `empty` and `denied`: another address for these states, or false: this page has no such state.
//   who       { data, empty, denied }: who opens it, a name of tests/fixtures/test-people.mjs or vendor-applicants.mjs. null is a guest.
//   guest     "opens" for a public page. Without it a guest must land on /sign-in?next=<the address>.
//   names     what a page with data must show: "goods" (names of products, the default), "store", or false when it has none.
//   dead      [pattern, reason]: words and buttons without a function that the owner may expect. The ledger prints them.
//   known     [pattern, what is wrong]: faults of the page itself that are still open. They are told in each run and fail once the screen is due.
//   fixed     patterns of figures that belong to the page itself and not to anybody's data.
//   errors    patterns of console errors that the page cannot avoid, with the reason beside them.
//   open      async (page, press) => {}: the way to a window or a state. Only with data. `press(name)` clicks a button by its name.
//   area      where this screen lies in the page, when it is not all of it.
//   same      the id of the screen that this one is a state of. That one's result counts.
//   old       true for a page in the look before the approved design. It counts as not built once the screen is due.
//   proof     the other checks that prove what the page does.
export const works = () => ({ kind: "works" });
export const without = left => ({ kind: "works without", left });
export const sample = left => ({ kind: "sample data", left });
export const missing = left => ({ kind: "missing", left });

/** Without a function on every page that has the frame. Each entry names both languages. */
export const frames = {
  shop: [
    [/^(Membership|عضويتنا)$/, "\"Membership\" is a word: no page"],
    [/^(Contact us|اتصل بنا)$/, "\"Contact us\" is a word: no page"],
    [/^(Discount codes|أكواد خصم)$/, "\"Discount codes\" is a word: no page"],
    [/^(Notifications are not available yet|الإشعارات غير متاحة بعد)$/, "the bell is off: W009"],
  ],
  vendor: [
    [/^(Orders|الطلبات|Suppliers|الموردين|Investment|الاستثمار|Factories|المصانع|Digital products|المنتجات الرقمية|Categories and attributes|الفئات والسمات|Customers|العملاء|Wallet|المحفظة|Buy from other stores|شراء من متاجر أخرى|Store settings|إعدادات المتجر)$/,
      "in the side menu only Home, My website, Products and Staff and users are links"],
    [/^(Services|الخدمات)$/, "open point until checkpoint 4 (N005): \"Services\" stands in the side menu without a link"],
    [/^(My website|موقعي|Products|المنتجات|Orders|الطلبات|Suppliers|الموردين|Investment|الاستثمار|Factories|المصانع|Digital products|المنتجات الرقمية|Categories and attributes|الفئات والسمات|Customers|العملاء|Wallet|المحفظة|Buy from other stores|شراء من متاجر أخرى|Store settings|إعدادات المتجر|Services|الخدمات|Staff and users|الموظفين واليوزرات)(Locked|مقفلة)$/,
      "before the approval the side menu is locked except Home"],
  ],
};

const shop = page => ({ frame: ["shop"], who: { data: "shopper", empty: "shopper", denied: null }, denied: false, guest: "opens", ...page });
/** In the dashboard: the vendor's store has products, test-empty has none, and twoStores is no member of either. */
const vendor = (at, page) => ({ frame: ["shop", "vendor"], at: at + "?store=test-one", empty: at + "?store=test-empty", denied: at + "?store=test-one",
  who: { data: "vendor", empty: "closedStore", denied: "twoStores" }, ...page });

const screens = [];
const screen = (id, checkpoint, name, state, address, page = null) => screens.push({ id, checkpoint, name, ...state, address, page });

const pager = [/^(Previous|السابق|Next|التالي)$/, "Previous and Next are off at the first and the last page"];
const gift = [/^(Order as a gift|اطلب كهدية|.*(gift|هدية).*)$/, "the gift box is off: the server has no gift"];
const oldLook = "Old look: the page of app/(shop) is not the approved drawing.";
const noStores = "The server answers only when the owner sets SOUQAK_PUBLIC_STORES.";
const noPage = "No page. The server part exists.";
const signIn = [[/^(Forgot password\?|نسيت كلمة المرور ؟)$/, "\"Forgot password\" is a word: W013"], [/^(Sign up|تسجيل)$/, "\"Sign up\" is a word: W016"]];

// Shop
screen("W001", 3, "Home", without(oldLook + " With a database it shows only the products: no hero, categories, banners, stores or offers. The foot of the page calls it a local preview."), "/",
  shop({ at: "/", empty: false, old: true }));
screen("W002", 3, "Account menu", without("Only Sign out: no name, email, orders, payment or help."), "/search, account button",
  shop({ at: "/search", empty: false, guest: false, names: false, area: "#account-panel", open: async (page, press) => { await press(/^(Account menu|قائمة الحساب)$/); } }));
screen("W003", 3, "Categories menu", without("A plain list of categories: no brands and no sub-departments with pictures."), "/search, category box",
  shop({ at: "/search?category=furniture", empty: false, area: ".store-header", names: false }));
screen("W004", 3, "Sign out window", missing("Sign out works at once, without the window that asks."), null);
screen("W005", 3, "Search: no history", without(oldLook + " No trending words; the header of the new look has no panel."), "/, search box", shop({ same: "W001" }));
screen("W006", 3, "Search suggestions", without(oldLook + " Up to five products, no stores."), "/, search box", shop({ same: "W001" }));
screen("W007", 3, "Recent searches", without(oldLook + " Kept in this browser only, not in the account; no way to remove one."), "/, search box", shop({ same: "W001" }));
screen("W008", 3, "Basket window, empty", without(oldLook + " Shows the basket of this browser, not of the account; no subtotal."), "/, basket button", shop({ same: "W001" }));
screen("W009", 3, "Notifications window", missing("The bell is off. The server part exists (api/notifications)."), null);
screen("W010", 3, "Language list", without("The new header switches between Arabic and English with one press; the list with a search is only on the old header."), "every page, language button", shop({ same: "W031" }));
screen("W011", 2, "Sign in", without("No Google, no Apple, no \"Remember me\". The way to registering and to a new password is closed, because those pages do not exist."), "/sign-in",
  shop({ frame: [], at: "/sign-in", who: { data: null, empty: null, denied: null }, empty: false, names: false, proof: "tests/sign-in-page.spec.ts",
    dead: signIn }));
screen("W012", 2, "Sign in: wrong password", without("The same as W011."), "/sign-in, after a wrong password",
  shop({ frame: [], at: "/sign-in", who: { data: null, empty: null, denied: null }, empty: false, guest: false, names: false, errors: [/401/ /* the browser itself logs the refusal */],
    open: async page => {
      await page.fill("#email", `nobody-${crypto.randomUUID()}@example.test` /* one address may try only five times a minute */);
      await page.fill("#password", "not the password");
      await page.press("#password", "Enter");
      await page.locator('main [role="alert"]').filter({ hasText: /\S/ }).first().waitFor();
    },
    dead: signIn }));
const recovery = "Drawing at /demo/recovery behind SOUQAK_LOCAL_RECOVERY_DEMO. The server can reset a password (api/account/recovery); mail goes only to a mailbox on this PC.";
screen("W013", 2, "Recovery code", sample(recovery), "/demo/recovery");
screen("W014", 2, "New password", sample(recovery), "/demo/recovery");
screen("W015", 2, "Password changed", sample(recovery), "/demo/recovery");
const registering = "Drawing at /demo/registration behind SOUQAK_LOCAL_REGISTRATION_DEMO. The server can register (api/account/register) when SOUQAK_REGISTRATION is set.";
screen("W016", 2, "Start with email", sample(registering), "/demo/registration");
screen("W017", 2, "Choose account type", sample(registering), "/demo/registration");
screen("W018", 2, "Create account form", sample(registering), "/demo/registration");
screen("W019", 2, "First address", sample("Drawing at /demo/registration. The server part exists (api/account/addresses)."), "/demo/registration");
screen("W020", 2, "Interests", sample("Drawing at /demo/registration. The server part exists (api/account/profile)."), "/demo/registration");
screen("W021", 2, "Account ready", sample("Drawing at /demo/registration, fixed text."), "/demo/registration");
screen("W022", 2, "Product details", without(oldLook + " No options, stock number, \"Buy now\", delivery box, store card or small pictures; the basket is only in this browser. The foot of the page names four stores from the code (lib/labels.ts), not from the database."), "/product/<slug>",
  shop({ at: "/product/chair", empty: false, old: true }));
screen("W023", 2, "Product: specifications", without(oldLook + " Only brand, category and store."), "/product/<slug>, Specifications", shop({ same: "W022" }));
screen("W024", 3, "Product: reviews", missing("No reviews on the page. " + noStores), null);
screen("W025", 2, "Product: warnings", without(oldLook + " A fixed sentence says that the warnings are not available."), "/product/<slug>, Warnings", shop({ same: "W022" }));
screen("W026", 2, "Product: compare", without(oldLook + " Not the drawn table of three products."), "/, Compare", shop({ same: "W001" }));
screen("W027", 3, "Photo gallery", without(oldLook + " One picture made larger, no gallery: no picture can be uploaded yet."), "/product/<slug>, Enlarge", shop({ same: "W022" }));
screen("W028", 2, "Basket feedback", without(oldLook + " One line with Undo, not the window."), "/product/<slug>, Add to basket", shop({ same: "W022" }));
screen("W029", 2, "Saved toast", without(oldLook + " No message, and saved only in this browser."), "/product/<slug>, heart", shop({ same: "W022" }));
screen("W030", 2, "Share window", without(oldLook + " Copies the address; the six places to share to are not connected."), "/product/<slug>, Share", shop({ same: "W022" }));
screen("W031", 2, "Filtered search results", without("No three quick choices, no switch for shops nearby, delivery time or specification filters, no \"Recommended\" order, no number of ratings or sales."), "/search",
  shop({ at: "/search", empty: "/search?q=zzzz", dead: [pager], proof: "tests/search-page.spec.ts" }));
screen("W032", 2, "No results", works(), "/search?q=<unknown>", shop({ same: "W031" }));
screen("W033", 3, "Store page", missing("No page. " + noStores + " /store/<store> opens only an appearance of the local test editor."), null);
screen("W034", 2, "Store collection", missing("No page. /search takes a store and a category, without the store's own frame."), null);
screen("W035", 3, "Store branches map", missing("No page. " + noStores), null);
const basketAt = { at: "/basket", empty: "/basket", who: { data: "shopper", empty: "vendor", denied: null }, dead: [gift], proof: "tools/checks/basket.mjs, basket-safety.mjs" };
screen("W036", 2, "Populated basket", without("No store logo and no verified mark: the server does not give them, no boxes for size and colour, no address chooser."), "/basket", shop(basketAt));
screen("W037", 2, "Empty basket", without("Nothing but the gift box of W036."), "/basket, empty", shop({ same: "W036" }));
screen("W038", 2, "Remove an item", works(), "/basket, Remove",
  shop({ ...basketAt, dead: [], empty: false, guest: false, area: "dialog[open]", open: async (page, press) => { await press(/^(Remove from the basket|إزالة من السلة)$/); await page.locator("dialog[open]").waitFor(); } }));
screen("W039", 2, "Checkout shipping", without("No order for pickup: the server keeps no branch."), "/checkout",
  shop({ at: "/checkout", empty: "/checkout", guest: undefined, names: false /* it shows the sums of the basket, not its products */, who: { data: "shopper", empty: "vendor", denied: null }, proof: "tools/checks/checkout.mjs",
    dead: [[/^(Pickup|استلام)/, "\"Pickup\" is off: the server has no branches to pick up from"], [/^(Shipping|الشحن)$/, "\"Shipping\" is the only choice, so a press does nothing"], [/^(Continue to payment|المتابعة إلى الدفع)$/, "\"Continue to payment\" is off: W041 has no page"]] }));
screen("W040", 2, "Add address", without("Only addresses in Saudi Arabia."), "/checkout, New address",
  shop({ at: "/checkout", empty: false, guest: false, names: false, area: "dialog[open]", proof: "tools/checks/checkout.mjs",
    open: async (page, press) => { await press(/^(New address|عنوان جديد)$/); await page.locator("dialog[open]").waitFor(); } }));
const pay = "No page. The server part exists with a simulated payment (SOUQAK_SIMULATED_PAYMENT).";
screen("W041", 2, "Checkout payment", missing(pay), null);
screen("W042", 2, "Promo code applied", missing("No page. The server part exists (api/shopper/coupon)."), null);
screen("W043", 2, "Payment processing", missing(pay), null);
screen("W044", 2, "Order summary", missing("No page. The server part exists; it gives no product picture and no card digits."), null);
screen("W045", 3, "My account", missing(noPage), null);
screen("W046", 3, "My orders", missing(noPage), null);
screen("W047", 3, "Order details", missing(noPage), null);
screen("W048", 3, "Completed order", missing(noPage + " It has no contact with the driver."), null);
screen("W049", 3, "Payment methods", missing("No page and no server part: nobody keeps cards yet."), null);
screen("W050", 3, "My addresses", missing(noPage + " The form of W040 can be used again."), null);
screen("W051", 3, "Help and support", sample("Drawing at /demo/help-center behind SOUQAK_LOCAL_HELP_CENTER_DEMO. The server part exists (api/content/help)."), "/demo/help-center");

// Vendor
const joining = "Drawing at /vendor/onboarding that saves nothing. The server part exists (api/applications).";
screen("V001", 2, "Seller sign-in", without("The shop's own sign-in page: no Google, Apple, phone or Nafath."), "/sign-in", shop({ same: "W011" }));
screen("V002", 2, "Account type", sample(joining), "/vendor/onboarding");
screen("V003", 2, "Merchant account details", sample(joining + " Registering needs SOUQAK_REGISTRATION."), "/vendor/onboarding");
screen("V004", 2, "Account confirmation", sample(joining + " The code goes only to a mailbox on this PC."), "/vendor/onboarding");
screen("V005", 2, "Business activity", sample(joining), "/vendor/onboarding");
screen("V006", 2, "Store setup", sample(joining + " No logo and no cover: uploads are closed."), "/vendor/onboarding");
screen("V007", 2, "Delivery address", sample(joining), "/vendor/onboarding");
// The numbers of the steps and how many of the six are done. They belong to the page, also for a new vendor.
const steps = [/^[1-6]$/, /^\d of 6 done$/, /^تمت \d من 6$/, /^\d steps? (is|are) left before your store opens\.$/, /^بقيت \d خطوات قبل افتتاح متجرك\.$/];
const finish = [/^(Finish registering|Continue registering|أكمل التسجيل|إكمال التسجيل)/, "\"Finish registering\" is off: V002 to V007 have no real pages"];
screen("V008", 2, "Documents", without("Nothing can be uploaded or sent: no storage and no virus scanner is chosen (lib/server/file-store.ts)."), "/vendor/documents",
  { frame: ["shop", "vendor"], at: "/vendor/documents", empty: false, denied: false, who: { data: "applicantDraft", empty: null, denied: null }, names: false, proof: "tools/checks/vendor-documents.mjs",
    dead: [[/^(Send|أرسل|إرسال)/, "Sending is off while uploads are closed"]] });
screen("V009", 2, "Request sent", without("Can be reached only when uploads are open (test storage)."), "/vendor/start, waiting",
  { frame: ["shop", "vendor"], at: "/vendor/start", empty: "/vendor/start", denied: false, who: { data: "applicantChecking", empty: "applicantNew", denied: null }, names: false, fixed: steps, proof: "tools/checks/vendor-start.mjs",
    dead: [finish, [/^(Open the store|افتح المتجر)$/, "\"Open the store\" is off: the page does not call the server part that exists"]] });
screen("V010", 2, "Store dashboard", without("The steps for shipping and for the plan lead nowhere: V043 and V049 have no pages."), "/vendor/start",
  vendor("/vendor/start", { names: "store", fixed: steps, proof: "tools/checks/vendor-start.mjs", dead: [[/^(Open the store|افتح المتجر)$/, "\"Open the store\" is off: the page does not call the server part that exists"]] }));
const oldHome = "Sample data in the old look. The server part exists.";
screen("V011", 2, "Orders", sample(oldHome), "/vendor/home?tab=orders");
screen("V012", 2, "Order details", sample(oldHome), "/vendor/home?tab=orders");
const noLists = "No page. The server answers only when the owner sets SOUQAK_CUSTOMER_LISTS.";
screen("V013", 3, "Customers", missing(noLists), null);
screen("V014", 3, "Customer details", missing(noLists), null);
screen("V015", 3, "Block customer", missing(noLists), null);
screen("V016", 3, "Add coupon", missing(noPage), null);
screen("V017", 3, "Store management centre", missing("No page. It needs only links."), null);
screen("V018", 3, "Wallet", missing(noPage), null);
screen("V019", 3, "Withdraw balance", missing(noPage), null);
screen("V020", 3, "Wallet (same picture as V018)", missing(noPage), null);
screen("V021", 4, "Digital products", missing("No page, and the server says itself that there are none."), null);
const terms = "No page. The server part exists (api/vendor/taxonomy); it wants every name in Arabic and in English, the drawing has one box.";
screen("V022", 3, "Category list", missing(noPage), null);
screen("V023", 3, "Attribute list", missing(noPage), null);
screen("V024", 3, "Brand list", missing(noPage + " It gives no number of items for a brand."), null);
screen("V025", 3, "Tag list", missing(noPage), null);
screen("V026", 3, "Add category", missing(terms), null);
screen("V027", 3, "Add attribute", missing(terms), null);
screen("V028", 3, "Add brand", missing(terms), null);
screen("V029", 3, "Add tag", missing(terms), null);
screen("V030", 4, "Suppliers", sample("Sample data in the old look. The list exists on the server (api/vendor/suppliers), without pictures, verified mark, category, minimum and order."), "/vendor/home?tab=suppliers");
screen("V031", 4, "Supplier profile", sample("Sample data in the old look. The server part exists, without pictures and past work."), "/vendor/home?tab=suppliers");
screen("V032", 4, "Request a quote", missing("No page. The server part exists (api/vendor/quotes)."), null);
screen("V033", 3, "Investment requests", missing(noPage), null);
screen("V034", 3, "Investment request details", missing(noPage), null);
screen("V035", 3, "Notification settings", missing(noPage), null);
screen("V036", 3, "Chats", sample("Test conversations of this PC (api/local-conversations). The real server part waits for SOUQAK_MESSAGES."), "/vendor/conversations");
screen("V037", 2, "Shipping companies", missing(noPage), null);
screen("V038", 2, "Choose a company", missing(noPage), null);
screen("V039", 2, "Company keys", missing(noPage), null);
screen("V040", 2, "Own company", missing(noPage), null);
screen("V041", 2, "Connected", missing(noPage), null);
screen("V042", 2, "Company added", missing(noPage), null);
screen("V043", 2, "Shipping settings", missing(noPage), null);
screen("V044", 3, "Security", missing(noPage), null);
screen("V045", 3, "Appearance", missing(noPage), null);
screen("V046", 3, "Themes", without("Three ready pages to start from on the first visit, not the four colour themes of the drawing."), "/vendor/site",
  vendor("/vendor/site", { names: "store" }));
screen("V047", 3, "Theme editor", without("Saves a draft. There is no button to publish, although the server can, and none to look at the store."), "/vendor/site/edit",
  vendor("/vendor/site/edit", { names: "store", proof: "tests/site-editor-browser.mjs",
    known: [[/^axe frame-title/, "the frame with the page has no title for a screen reader"], [/^axe color-contrast/, "the headings of the drawer with new blocks are too pale"],
      [/^axe landmark-unique/, "two parts of the page have the same landmark and name"], [/^axe region/, "some text lies outside every landmark"],
      [/^axe aria-prohibited-attr/, "the waiting sign of the editor (Puck) has a name on an element that may not have one"]],
    // The first visit asks for a ready page. Several visits at once may begin it together, then the page loads again.
    open: async page => {
      const begin = page.locator("main li > button").first(), editor = page.getByRole("button", { name: /^(Undo|تراجع)$/ });
      await begin.or(editor).first().waitFor();
      if (await begin.isVisible()) await begin.click();
      await editor.waitFor();
      await page.frameLocator("#preview-frame").locator(".shop").first().waitFor();
    } }));
screen("V048", 3, "Store settings", missing(noPage), null);
screen("V049", 3, "Plans and payment", missing(noPage), null);
screen("V050", 4, "Verification: details", missing("No page and no server part."), null);
screen("V051", 4, "Verification: documents", missing("No page and no server part."), null);
screen("V052", 3, "Investment profile", missing(noPage), null);
screen("V053", 2, "Vendor home", sample(oldHome), "/vendor/home");
screen("V054", 2, "Product details", missing(noPage), null);
const listed = { proof: "tools/checks/vendor-products.mjs", dead: [
  [/^(Add product|إضافة منتج)$/, "\"Add product\" is off: V057 has no page"], [/^(Edit|تعديل): /, "Edit is off: V057"],
  [/^(View details|عرض التفاصيل): /, "View details is off: V054"], [/^(More|المزيد): /, "More is off: nothing is behind it yet"], pager] };
screen("V055", 2, "Delete product confirmation", works(), "/vendor/products, Delete",
  vendor("/vendor/products", { ...listed, dead: [], empty: false, denied: false, guest: false, area: "dialog[open]",
    open: async (page, press) => { await page.locator("tbody input[type=checkbox]").first().check(); await press(/^(Delete|حذف)$/); await page.locator("dialog[open]").waitFor(); } }));
screen("V056", 2, "Products", without("No product number of the vendor (SKU) and no uploaded pictures: the server's list gives neither."), "/vendor/products", vendor("/vendor/products", listed));
const form = "No page. The server part exists; it wants the name in Arabic and in English, the drawing has one box.";
screen("V057", 2, "Product basics", missing(form), null);
screen("V058", 2, "Product images", missing("No page. Uploads are closed."), null);
screen("V059", 2, "Product shipping", missing(noPage), null);
screen("V060", 2, "Product published", missing(noPage), null);
screen("V061", 2, "Product options", missing(noPage), null);
screen("V062", 2, "Add option", missing(form), null);

// Supplier
const flags = " Its parts open only with SOUQAK_LOCAL_* on this PC.";
screen("S001", 4, "Supplier home", sample(oldHome), "/supplier/home");
screen("S002", 4, "Quotes", sample(oldHome + flags), "/supplier/home?tab=quotes");
screen("S003", 4, "Quote: choose trader", missing("No page. The server part exists (api/supplier/quotes/<store>/traders)."), null);
screen("S004", 4, "Quote: add products", sample(oldHome + flags), "/supplier/home?tab=quotes");
screen("S005", 4, "Quote: details", sample(oldHome + flags), "/supplier/home?tab=quotes");
screen("S006", 4, "Quote sent", sample(oldHome + flags), "/supplier/home?tab=quotes");
screen("S007", 4, "Add a product window", sample(oldHome + flags), "/supplier/home?tab=quotes");
screen("S008", 3, "Chats", sample("Test conversations of this PC. The real server part waits for SOUQAK_MESSAGES."), "/supplier/conversations");
screen("S009", 4, "Products", sample(oldHome), "/supplier/home?tab=products");
screen("S010", 4, "Orders", sample(oldHome), "/supplier/home?tab=orders");
screen("S011", 4, "Order details", sample(oldHome), "/supplier/home?tab=orders");
screen("S012", 3, "Wallet", missing(noPage), null);
screen("S013", 3, "Withdraw", missing(noPage), null);
const plants = "Sample data in the old look. The list exists on the server (api/supplier/factories), without pictures, figures, reviews and past work.";
screen("S014", 4, "Factories", sample(plants), "/supplier/home?tab=factories");
screen("S015", 4, "Factory details", sample(plants), "/supplier/home?tab=factories");
screen("S016", 4, "Request: product type", sample(oldHome), "/supplier/home?tab=factories");
screen("S017", 4, "Request: files and notes", sample(oldHome + " Uploads are closed."), "/supplier/home?tab=factories");
screen("S018", 4, "Request: shipping and details", sample(oldHome), "/supplier/home?tab=factories");

// Factory
screen("F001", 4, "Factory home", sample(oldHome), "/factory/home");
screen("F002", 4, "Manufacturing requests", sample(oldHome), "/factory/home?tab=requests");
screen("F003", 4, "Manufacturing request", sample(oldHome), "/factory/home?tab=requests");

// Investor
const figures = "Drawing behind SOUQAK_LOCAL_INVESTOR_DEMO. The real server part waits for SOUQAK_INVESTOR_FIGURES.";
screen("I001", 4, "Investor home", sample(figures), "/investor/demo/portfolio");
screen("I002", 4, "Compare stores", sample(figures), "/investor/demo/comparison");
screen("I003", 4, "Explore stores", sample(figures), "/investor/demo/directory");
screen("I004", 3, "Choose a plan", sample("Drawing behind SOUQAK_LOCAL_INVESTOR_DEMO. The server part exists (api/business/plan)."), "/investor/demo/portfolio");
screen("I005", 4, "One store", sample(figures), "/investor/demo/analytics");
screen("I006", 3, "Chats", sample("Test conversations of this PC. The real server part waits for SOUQAK_MESSAGES."), "/investor/demo/chat");

// Without a number in the design: the seven that the owner added.
const joined = "No page in this commit. It comes with the join of checkpoint 0";
screen("N001", 2, "Staff approval", missing("No page. The server part exists (api/staff/applications)."), null);
screen("N002", 0, "Staff and users", missing(joined + "."), null);
screen("N003", 4, "Invitation", missing(joined + "; the server part exists (api/account/invitations)."), null);
screen("N004", 0, "Waybill", missing(joined + "."), null);
screen("N005", 4, "Services", missing(joined + ", and is finished in checkpoint 4. Open point until then: \"Services\" stands in the vendor's side menu without a link (components/store/dashboard.tsx)."), null);
screen("N006", 4, "Affiliates", missing(joined + ", and is finished in checkpoint 4."), null);
screen("N007", 4, "Booking", missing(joined + ", and is finished in checkpoint 4."), null);

export default screens;
