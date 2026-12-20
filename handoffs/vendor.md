# Vendor inventory preview

The Vendor Dashboard Officer owns the quantity editor, its preview route and its browser checks on `feature/vendor-catalog-stock`. The branch starts at `b62cff0` after merchant handover landed on main. The merchant inventory HTTP binding belongs to Backend.

## What to review

The existing December inventory editor lets a merchant enter an on-hand quantity, review a newer quantity after a conflict and reopen to check the result. It uses the December preview transport. The candidate is limited to the loopback opt-in route `/vendor/inventory?lang=ar` or `?lang=en`. The normal app returns 404 for that route. Until a merchant-scoped service is wired, the browser suite supplies synthetic inventory responses. It uses the running app to open the preview and start its dashboard session.

To exercise the fixture in Chrome, build the application and set `SOUQAK_LOCAL_INVENTORY=1` and `SOUQAK_DASHBOARD_ORIGIN` to the same free loopback origin in the server and test shells. Start the app on that port and run `npx playwright test tests/vendor-inventory-preview.spec.ts`. Run with the flag unset and the server restarted to check the default closed route. The screenshots are under Playwright's ignored results folder.

## Recovery evidence

- The original catalog-insights diff from tree `56c16a3874a4109c12407431b56981b233212ad2` to `b3f47b4336703fbff612301b19d6938addf52bad` reproduced 41,756 bytes and SHA-256 `b76be9f8dbb945c533d05d72d8df44a2a878b9c331c140828ac15c8e5bd24e87`. It covers read-only item and taxonomy backend work. The changed `cf25bd6` candidate was held out.
- The page and three frontend files matched the recorded SHA-256 digests in Quality's `b24b2b9ab641b04db4b3d3660e80073d736dcac8` verification before reuse. The editor now requires a newer revision carrying the submitted quantity before it displays success.
- Reviewed the archived Vendor source map and the verified Arabic and English implementation. Figma returned its Starter plan call limit on the Vendor page lookup. Reviewed the [Input With Select](https://21st.dev/%40ruixen.ui/components/input-with-select) and [Select With Separator](https://21st.dev/%40shadcnspace/components/select-09) references. The existing quantity field needs one numeric input and no menu.

## Integration dependency

Backend must supply the merchant-scoped inventory transport and confirm the current session, selected store and product, read and adjust grants, and revision handling. Test on the assembled route with separate merchants before adding a dashboard link or enabling the feature for merchants. Neither this branch nor its browser fixture verifies a merchant database write.

## Local verification

- Chrome opened the production build at 1366 × 900 and 390 × 844 in both languages. The fixture exercised loading, invalid input, conflict, refresh with draft preserved, an unconfirmed save, saved zero, reopen, denial, service failure and unset inventory. The suite checked focus, touch targets, horizontal overflow, axe and page errors.
- With the opt-in off, the preview returned 404. The existing authorized-stock and publication-freshness browser checks also passed. TypeScript, production build, 314 unit tests, four tracker tests and both local production preview smoke runs passed.
- Gitleaks and manual review found no credentials or customer records in the branch diff. Merchant database writes, physical phones, screen readers and deployed environments were outside the local fixture checks.

## Draft PR follow-up

PR #16 incorporates `2da4fd5` from `main` for the protected handover fixture. Its default-off inventory guard and the separate Backend inventory binding remain in place. Review the GitHub `verify` run for the current draft head, the local inventory and protected handover HTTP results, and the four Arabic and English Chrome fixture cases before handing the draft back to Head.

The archived bilingual captures and 21st.dev links are available for review of the editor. A comparison with the live Vendor Figma file and verification in a dedicated Souqak Chrome profile require access to those sources. Screen acceptance and enabling inventory for merchants remain separate decisions.
