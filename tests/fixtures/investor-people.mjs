// Invented investors, and three invented stores that agreed to show them their figures. They join the people of
// test-people.mjs, for tests and local screen checks. The consent goes through the app's own function. The orders of
// past weeks, the names, the ratings and the followers are written straight into the test database: the app itself
// makes an order only today.
import { readConsent, setConsent } from "../../lib/server/investor.ts";

const messages = ["business.message.read", "business.message.send"];
const cast = {
  investor: ["fund-one", ["investor.store.read", "investor.compare", "investor.enquiry.write", "investor.report.export", "investor.watchlist.own", ...messages]],
  reader: ["fund-one", ["investor.store.read"]],
};
const keeping = ["vendor.investment.read", "vendor.investment.answer", "vendor.investment.consent", ...messages];

/** `orders(week)`: how many in that whole week, 0 is the last one that is over. A week needs ten to be shown. */
const shops = {
  full: { id: "invented-full", ar: "متجر تجريبي كامل", en: "Invented Full Shop", city: "الرياض", groups: ["sales", "growth", "orders", "products"],
    orders: week => week === 5 ? 4 : week < 13 ? 12 + week % 4 : 10 + week % 3, stars: [5, 4, 4], followers: 3 },
  sales: { id: "invented-sales", ar: "متجر المبيعات فقط", en: "Sales Only Shop", city: "جدة", groups: ["sales"], orders: () => 11, stars: [], followers: 0 },
  few: { id: "invented-few", ar: "دكان الطلبات القليلة", en: "Few Orders Shop", city: "الدمام", groups: ["sales", "growth", "orders", "products"],
    orders: () => 3, stars: [2], followers: 1 },
};
/** Name, price, in every how many orders, how many pieces. The chair is in too few orders of a week to be named. */
const goods = [["cup", "كوب تجريبي", "Invented cup", 4500, 1, 2], ["lamp", "مصباح تجريبي", "Invented lamp", 11900, 1, 1], ["chair", "كرسي تجريبي", "Invented chair", 24000, 6, 1]];

const dayMs = 86_400_000, letters = "0123456789abcdefghjkmnpqrstvwxyz";
/** Noon in Riyadh, `n` days before the last Saturday that is over there. */
function noon(n) {
  const yesterday = Date.parse(new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10)) - dayMs;
  return new Date(yesterday - ((new Date(yesterday).getUTCDay() + 1) % 7 + n) * dayMs + 9 * 3_600_000).toISOString();
}

/** `as`, `addPerson` and `database` come from openTestPeople. */
export async function addInvestors({ as, addPerson, database }) {
  await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ('fund-one',true,'investor','صندوق تجريبي')");
  const people = {}, orders = [], ratings = [];
  const join = (name, business, rights) => as(null, "INSERT INTO souqak.memberships VALUES ($1,$2,true,$3)", [people[name].accountId, business, rights]);
  for (const [name, [business, rights]] of Object.entries(cast)) { people[name] = await addPerson(name); await join(name, business, rights); }
  people.keeper = await addPerson("keeper");

  for (const { id, ar, en, city, orders: count, stars } of Object.values(shops)) {
    await as(null, "INSERT INTO souqak.stores (id, active, kind, label) VALUES ($1,true,'vendor',$2)", [id, ar]);
    await join("keeper", id, keeping);
    await as(null, "INSERT INTO souqak.store_handles VALUES ($1,$1)", [id]);
    await as(null, "INSERT INTO appearance_private.published_versions VALUES ($1,1,$2)", [id, JSON.stringify({ profile: { handle: id, name: { ar, en } } })]);
    await as(null, "INSERT INTO appearance_private.live_versions VALUES ($1,1,$1)", [id]);
    await as(null, `INSERT INTO souqak.store_locations (id, merchant_id, revision, created_at, updated_at, published, main, name_ar, country, city, address)
      VALUES ($1,$1,1,now(),now(),true,true,$2,'SA',$3,'شارع تجريبي 1')`, [id, ar, city]);
    for (const [good, nameAr, nameEn, price] of goods)
      await as(null, "INSERT INTO souqak.products VALUES ($1,$2,$1,true,$3,$4,'وصف تجريبي','Test description','home','brand',$5,$5,4,'store',1)", [`${id}-${good}`, id, nameAr, nameEn, price]);
    // 26 weeks: thirteen, and the thirteen before them to compare with.
    for (let week = 0; week < 26; week++) for (let n = 0; n < count(week); n++) {
      const at = noon(week * 7 + n % 7), number = orders.length;
      const lines = goods.filter(([, , , , every]) => n % every === 0).map(([good, name_ar, name_en, price, , pieces], i) => ({ line: i + 1, product: `${id}-${good}`, name_ar, name_en, price, pieces }));
      const tail = Array.from({ length: 8 }, (_, i) => letters[Math.floor(number / 32 ** (7 - i)) % 32]).join("");
      // Every third order comes from one of twenty who buy again.
      orders.push({ id: `ord-${at.slice(2, 10).replaceAll("-", "")}-${tail}`, store: id, at, lines, total: lines.reduce((sum, { price, pieces }) => sum + price * pieces, 0),
        shopper: "invented-shopper-" + (n % 3 ? "x" + number : week % 20) });
    }
    const own = orders.filter(({ store }) => store === id);
    stars.forEach((count, i) => ratings.push({ product: `${id}-cup`, store: id, person: "invented-critic-" + i, bought: own[i].id, stars: count }));
  }

  const put = (sql, rows) => as(null, sql, [JSON.stringify(rows)]);
  await put("INSERT INTO souqak.identities (user_id) SELECT DISTINCT value FROM jsonb_array_elements_text($1::jsonb)", [...orders.map(one => one.shopper), "invented-critic-0", "invented-critic-1", "invented-critic-2"]);
  await put(`INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision, status, held_until, delivery, ship_to, bill_to,
      items_minor, savings_minor, discount_minor, shipping_minor, tax_minor, total_minor, placed_at, paid_at)
    SELECT id, shopper, gen_random_uuid(), 'd', 1, 'paid', at, 'standard', '{"name":"Invented shopper","city":"Riyadh"}', '{}', total, 0, 0, 0, 0, total, at, at
    FROM jsonb_to_recordset($1::jsonb) o(id text, shopper text, at timestamptz, total bigint)`, orders);
  await put(`INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en, status, items_minor, savings_minor, discount_minor,
      shipping_minor, tax_minor, total_minor, expected_on, received_at, placed_at)
    SELECT id, store, 'متجر', 'Store', 'completed', total, 0, 0, 0, 0, total, at::date + 3, at, at
    FROM jsonb_to_recordset($1::jsonb) o(id text, store text, at timestamptz, total bigint)`, orders);
  await put(`INSERT INTO souqak.shopper_order_lines (order_id, merchant_id, line, product_id, slug, name_ar, name_en, quantity, unit_price_minor, original_price_minor, discount_minor)
    SELECT o.id, o.store, l.line, l.product, l.product, l.name_ar, l.name_en, l.pieces, l.price, l.price, 0
    FROM jsonb_to_recordset($1::jsonb) o(id text, store text, lines jsonb)
    CROSS JOIN jsonb_to_recordset(o.lines) l(line integer, product text, name_ar text, name_en text, price bigint, pieces integer)`, orders);
  await put(`INSERT INTO souqak.shopper_order_payments (order_id, method, amount_minor, status, ended_at)
    SELECT id, 'card', total, 'succeeded', at FROM jsonb_to_recordset($1::jsonb) o(id text, at timestamptz, total bigint)`, orders);
  await put(`INSERT INTO souqak.reviews (product_id, merchant_id, person_id, order_id, stars)
    SELECT product, store, person, bought, stars FROM jsonb_to_recordset($1::jsonb) r(product text, store text, person text, bought text, stars integer)`, ratings);
  for (const { id, followers } of Object.values(shops)) await as(null,
    "INSERT INTO souqak.shopper_follows (account_id, store_id) SELECT 'invented-critic-' || n, $1 FROM generate_series(0, $2::integer - 1) n", [id, followers]);

  /** One of the people in one business, as the server's functions want it. */
  const member = (name, merchantId, permissions = cast[name]?.[1] ?? keeping) => {
    const { accountId } = people[name], identity = { personId: accountId, businessId: merchantId };
    return { accountId, merchantId, memberships: [{ userId: accountId, merchantId, active: true, permissions }],
      query: (sql, values) => database.query(identity, sql, values), transaction: work => database.transaction(identity, work) };
  };
  for (const { id, groups } of Object.values(shops)) {
    const keeper = member("keeper", id), now = await readConsent(keeper);
    const given = now.ok && await setConsent(keeper, { ...Object.fromEntries(["sales", "growth", "orders", "products"].map(group => [group, groups.includes(group)])), revision: now.value.revision });
    if (!given.ok) throw Error("Test consent: " + JSON.stringify(given || now));
  }
  return { people, member, stores: Object.fromEntries(Object.entries(shops).map(([name, { id, ar, en }]) => [name, { id, ar, en }])) };
}
