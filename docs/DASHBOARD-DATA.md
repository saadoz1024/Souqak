# Dashboard and storefront data contracts

This is a local development specification for synthetic data. The new read operations use the existing session and command handler. They require no database, cloud account or additional packages. No production permission, hosted setting or deployed schema changed.

## Finding the right surface

| Destination | What it does | Data boundary |
|---|---|---|
| Website and search | Browse products, stores and categories | Published products of active stores only, with the public field allowlist |
| `/dashboards` | Choose a workspace or open supplier discovery | Navigation only. A link confers no access. |
| `/vendor/home?tab=suppliers` | Discover suppliers and inspect their listed sample products | Vendor directory grant and explicit listing required |
| `/supplier/home` | Inspect the supplier's own quotes, orders and stock | Supplier home and supplier list grants. No directory read by implication. |
| `/vendor/home`, `/investor/home`, `/factory/home` | Open the other three homes | Each has its own grants. Query parameters select display state only. |
| `/vendor`, `/supplier`, `/investor`, `/factory` | Existing focused workflows | Existing product, paired reference and count checks still apply |

Frontend owns navigation and screen presentation. These routes describe the integration agreement. The backend checks below exercise the command handler in process.

## Read protocol

1. The existing server creates a per-session synthetic fixture. An active fixture may use `POST /api/dashboard` with a JSON body and the same-origin checks already in place. Clients cannot select a user, merchant, grant, role or tenant dataset.
2. Each home accepts one action, `vendor.home.read`, `supplier.home.read`, `investor.home.read` or `factory.home.read`. The only optional field is `period`, one of `7d`, `30d`, `90d` or `all`. Default is `30d`. The separate `vendor.suppliers.read` action takes no other fields. The follow-up reads below have their own permissions.
3. Match exactly one active membership for the trusted user and selected merchant. The merchant must own the dataset. Require `demo.<area>.home.read` and every returned tab's `demo.<area>.<tab>.list`. Deny the whole home if any required grant is missing. The separate directory uses `demo.vendor.suppliers.list`. No synthetic grants enter the existing database role model.
4. Use the [shared result types](../lib/demo-contract.ts) via type-only imports. The fixture tables belong on the server. Each result carries `illustrative: true`. Names, titles, descriptions and labels contain only Arabic and English text. Amounts are illustrative nonnegative integer SAR halalas. Quantities are units. A missing value stays absent.
5. Filter rows by their calendar date before computing cards and charts. The preview uses a fixed business date of 2026-12-13, inclusive at both ends. Seven days starts on December 7. All starts at the earliest fixture date. Daily points count records in the first tab and include dates with no records. They never represent income. Each KPI value is the count of its tab rows with the indicated status.
6. Filter status, bilingual search and selected details locally within the returned tab. A KPI opens its own `tab` and `status`. Resolve a row by area, tab and ID together. The same short ID in two areas must never imply the same authority. A changed period, session or area invalidates the previous selection. No endpoint accepts arbitrary row IDs from these lists.

Example request and response shape

```json
{ "action": "supplier.home.read", "period": "7d" }
```

The result contains `area`, `period`, `asOf`, `illustrative`, `kpis`, `series` and `tabs`. Each item has `id`, `title`, `status`, `date`, `detail` and optional `amountHalalas` and `quantity`. Do not serialize storage keys, customer profiles, contacts, grants, membership records or the complete source fixture.

### Feedback and recovery

| Case | Consumer behavior |
|---|---|
| Valid empty list or zero-count day | Show a real zero. Keep the period and clearable filters. |
| Session missing, expired or replaced | Discard protected content. Never substitute zero or cached values. Require deliberate re-entry. |
| Unknown action, bad period, extra selector, unavailable resource or denied scope | Same unavailable response. Do not reveal other records or actor details. |
| Loading or network failure | Show loading or a recoverable error. Retry a read only if the same session is valid. |
| Publication confirmed | Read the Vendor product and refresh its home and catalog projection. Never replay a write after loss. |

The existing handler returns 403 for an invalid session or origin, 404 for a refused command, 400 for unreadable JSON and 415 for an unsupported content type. Responses use `no-store`. The fixed four-hour lifetime and session instance checks remain separate from permissions. A valid replacement cookie can represent a new fixture. Discard the old tab's state when the instance changes. Publication requires the previously observed instance header.

## Implemented synthetic coverage

The four homes provide 14 scoped tabs, 74 fictional records across all dates and 16 drillable count cards. The table shows fresh fixture values for the default period. Each row's first tab supplies its chart.

| Area | Tabs and supported statuses | Card targets and expected counts |
|---|---|---|
| Vendor | Orders — new, processing, completed, cancelled. Products — draft, published. Notifications — unread, read. | New orders 1, processing 2, completed 3, published products 2 before publishing |
| Supplier | Quotes — new, processing, completed, cancelled. Orders — pending, ready, shipped, completed. Products — available, low. Notifications — unread, read. | New quotes 1, quotes in progress 2, pending orders 1, low stock 2 |
| Investor | Stores — saved, watching. Opportunities — new, reviewed. Notifications — unread, read. | New opportunities 2, saved stores 3, tracked stores 3, reviewed opportunities 1 |
| Factory | Requests — open, new, review, ready, completed. Quotes — new, processing, completed, cancelled. Products — available, low. Notifications — unread, read. | New requests 1, under review 2, ready for pricing 2, completed 2 |

Every demo browser uses the same synthetic actor with explicit grants for all four areas. A restricted membership can access only its granted data. This is a multi-area demonstration with independent browser state. It does not establish separate signed-in accounts. The existing investor order count remains the count of the original scoped order fixtures. Vendor orders and supplier fulfillment rows describe separate examples. Do not combine these populations or treat quotation values as realized revenue.

**Vendor supplier discovery.** Eight fictional profiles are listed. The unlisted control is removed before any client filtering. Returned fields are `id`, bilingual `name`, `category` and `city`, `rating`, `minimumHalalas` and bilingual product labels. No listing flag, personal information, quote terms, file or contact details. Local search, category and minimum-value filters, sort and detail operate only on these eight profiles. Do not infer supplier eligibility from a shopper-facing store.

**Protected details.** The existing `vendor.catalog.read` and `vendor.catalog.publish` commands concern only `p1`. This product's status follows its server fixture. Other products in the home are illustrative records and never become public catalog entries through the summary. The only linked supplier order/document is `o1` with `d1`. The only factory request/attachment is `r1` with `f1`. Require both the parent and file permissions and the exact stored association. Return the reference ID alone. Only `investor.metrics.read` returns the original scoped `orderCount`.

## Follow-up reads for separate integration

These [discovery types](../lib/demo-discovery-contract.ts) and server commands are separate from the first build. Use the same session and POST handler. The directories and comparisons are read-only. A home grant alone authorizes neither.

| Command | Required synthetic grants | Result |
|---|---|---|
| `supplier.factories.read` with no parameters | `demo.supplier.factories.list` | `FactoryDirectory` with six explicitly listed profiles. Only ID, bilingual name, city, capabilities and products, illustrative `leadDays` and `minimumUnits`. No contacts, prices, files, certification or booking. |
| `investor.compare.read` with optional `period` | Both `demo.investor.compare.read` and `demo.investor.stores.list` | `StoreComparison` for the current merchant's eight saved or watched examples. The caller cannot supply a store, grant or merchant selector. |

Both return `illustrative: true` and `items`. The comparison uses the complete authorized list. A period filters orders, independently of the dates stores were saved. Compare selected stores locally within the response. A sample cannot add a store to the list. The only per-store fields are `id`, bilingual `name`, `available` and the four metrics below.

The comparison includes `source: "synthetic-order-samples"`, `period`, `from` and `asOf`. All periods end on 2026-12-13 inclusive. Start dates are 2026-12-07 for seven days, 2026-11-14 for the default 30 days, 2026-09-15 for 90 days and **2026-08-15** for `all`, the fixed start of this sample history.

- `orderCount` counts in-period samples. `activeDays` counts distinct dates with at least one order.
- `totalHalalas` sums their illustrative SAR amounts. `averageOrderHalalas` divides the total by order count and rounds half a halala up. These figures convey no profit, return or investment guidance.
- Require a unique merchant and store match covering the entire period. Missing, ambiguous, incomplete or unsafe data gives `available: false` with four null metrics. With full coverage and no orders, counts and total are zero and the average is null. For a 30-day check, `store-stamps` lacks coverage and `store-travel` has zero orders.
- A denied command returns an error for the entire request. Never infer access, zero sales or a list of other merchants from it. Do not expose individual orders or join these samples to the legacy investor count.

## Reference coverage and decisions

The team inspected local desktop design exports. The following rows describe business requirements visible in those exports. The implemented column above is the authoritative preview subset. A visible control is not an approval to perform its action. Exact mobile, English and interaction fidelity requires separate screen review under the [UI guide](UI-SKILLS.md).

| Surface and observed feature family | Data needed beyond the current preview | Boundary or decision outstanding |
|---|---|---|
| Website home, category navigation, search suggestions and history | Editorial groups, category tree, availability, featured stores and suggestion ranking | Derive public suggestions only from eligible products. Keep private search history on this device. |
| Website results and detail | Price bands, stock, discount and delivery filters, gallery, variants, review distributions, comparison and related products | Confirm stock freshness, delivery area, ranking and review source. Never infer availability or delivery promises from price. |
| Store discovery and profile | Branches, maps, ratings, new arrivals and store-specific collections | Dedicated public store projection needed for additional fields. No location lookup or contact action. |
| Cart, account and checkout | Seller grouping, order tracking, purchase totals, addresses, saved methods, access and support | Device-only basket and favorites remain separate. No login, customer data, payment, checkout or messaging. |
| Vendor home, orders and catalog | Setup progress, sales, pending balances, order details, customer history, SKU, stock, media, categories, attributes, tags, brands and digital goods | Decide time windows, fulfillment and inventory rules. No customer import, account changes, bulk actions, uploads or stock editing. |
| Vendor directory, factories and investments | Supplier verification, availability, volume limits, response time, offer history, performance and manufacturing relationships | Only explicit directory fields are visible. Quote requests, favorites, investment commitments and third-party orders require separate scope. |
| Vendor operations | Customer activity tabs, shipping setup, appearance, notifications, chat, security and wallet tabs | Require field-specific decisions for customer access, activation, export and finances. Do not expose private messages, bank or payout data. |
| Supplier home, quotes, orders, products | Quote desk, merchant selection, expiry, fulfillment stages, shipping, inventory thresholds, bulk prices, product picking, best sellers and margins | Confirm whether quote statuses mirror order statuses. No quote submission, pricing changes, document transfer, stock reservation or order transition. |
| Supplier factories and manufacturing steps | Portfolio, certifications, product specifications, files, shipping options and packaging | The follow-up covers listed profiles, capabilities, products, minimum units and lead time. Decide assignment, document permissions and retention before exchanging any content. |
| Investor home, discovery and comparisons | Category filters, subscription eligibility, growth, repeat purchases and satisfaction | The follow-up compares only the authorized sample orders in aggregate. No other merchant's metrics, revenue claims, returns, subscriptions, paid reports, exports or conversations. |
| Factory home, requests and quote details | Manufacturing and cancelled stages, lead times, product demand, quantities, material and print specs, history and attachment metadata | Current open request is merchant-scoped. Individual assignment, file contents, quotation sends, rejection, chat and status transitions stay unavailable. |
| Common notifications, settings, help and financial displays | Delivery/read state, preferences, balances, movements and security settings | Only illustrative rows and counts. No sending, real balance, transfer, identity changes or service integration. |

## Website filter contract

Frontend owns the price interaction and `lib/filters.ts`. The separate [read-only summary](../lib/catalog-summary.ts) is a backend check and is not required for the dashboard patch.

- Project published products of active stores before filtering, counts, brand options and detail. Reject malformed public records and ambiguous visible slugs. A hidden duplicate cannot suppress a published record. SQL reserves a slug across all states.
- Use SAR decimal input, Arabic or Persian digits and the Arabic decimal separator. Convert once to safe integer halalas. Both ends are inclusive. Reject negative, reversed and over-precision bounds. Do not independently clamp typed prices into a different effective query.
- For each facet retain every other restriction and remove only its own. Price range and chart use the eligible set before price filtering. A valid out-of-range query may have no matches and still have useful bounds to reset to. No eligible prices yields `price: null`. A single price has equal ends.
- `catalogSummary(entries, params)` accepts unique `q`, `store`, `category`, `brand`, `rating`, `min`, `max` and `sort`. It returns match count, optional price range with count, brand counts and cumulative minimum-rating counts. Invalid or unavailable selectors return null. Hidden names and contacts never become options.

## Verification

Run on Node 24 with the first three dashboard patches applied. The same commands include the additional discovery checks when the follow-up is present. No browser or database is required.

```sh
node --test tests/demo-*.test.ts tests/session-lifetime.test.ts tests/dashboard-boundary.test.ts
node --test tests/*.test.ts
```

The independent permission tests check absent and expired sessions, expiry while parsing, forged authority, injected tabs and malformed commands. Policy tests cover role-only memberships, duplicates, foreign merchants, missing list grants, private metadata, unlisted suppliers, dates, card reconciliation and publication isolation. The follow-up also checks unlisted factories, comparison boundaries, ambiguous coverage, unsafe amounts and rounding. Frontend and Quality own integrated rendering, keyboard, responsive and visual checks.
