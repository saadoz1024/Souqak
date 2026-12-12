# Souqak project track

Started 2026-12-12. Open the [local board](track-board/Souqak.html) from the Head worktree in Chrome. The board is private. This file records its evidence and update process. Session links stay in the [private roster](../ROSTER.md).

## Where we are

| Area | State on 12 December 2026 | Evidence |
|---|---|---|
| Project skill | Merged | [PR #2](https://github.com/saadoz1024/Souqak/pull/2) put the independently reviewed tree on main at `5f478e3`. The original seven inputs match `c1ab0f9`. |
| Worktrees | Synchronized | Checked main, Head, four vice heads and 15 officer branches for ancestry, skill content, whitespace and four passing builder tests each. |
| Local storefront | Production build tested locally | On `feat/storefront`, inspect `docs/superpowers/plans/2026-12-12-storefront.md` and `handoffs/storefront.md`. At `792c281`, 11 Node and 30 browser tests passed. Visual acceptance and comprehensive screen-state checks remain open. |
| Infrastructure | Separate draft | [PR #1](https://github.com/saadoz1024/Souqak/pull/1) still needs review against current main. No hosted environment or payments are enabled by this work. |

## The plan

- **0. Project setup.** Keep only the Souqak project skill in scope. Preserve the original input, validate the merge and check all reporting branches.
- **A. Catalog and search.** Project only published entries from active stores. Test Arabic and English queries, integer halalas and inclusive bounds. Resolve guest access before offering an anonymous API.
- **B. Shopping in two languages.** Match the Figma home, results and detail references. Check language persistence, categories, filters, product links and browser history.
- **C. Saved products and basket.** Store only local identifiers and quantities. Verify reload, undo, invalid state, blocked storage and totals without real orders.
- **D. Screen and code checks.** Run type checks, Node tests, a production build, browser tests and independent reviews. Check both languages at 390 × 844 and 1366 × 900. Keep screenshots local.
- **E. Merchant workspaces.** Review the vendor, supplier, investor and factory workflows separately. Define membership and data boundaries before implementation. These are future proposals.
- **F. Review and delivery.** Keep setup and storefront submissions separate. Review the exact candidate, collect decisions through the Head, and leave releases, purchases, account changes and payment features off.

## Sessions

| Accountable role | Steps | How work reaches the board |
|---|---|---|
| Head | P1–P4, A3, D4, F3 | Verify evidence, record owner decisions and maintain the private board. |
| Frontend vice head | B1–B4, C1–C2, E1–E4 | Collect Website UI, Design System, four dashboards and storefront integration reports. |
| Backend vice head | A1–A3, E5 | Review Database, API, Authentication and Permissions, and Integrations findings. |
| Quality vice head | D1–D4 | Check independent Design Review, Functional Testing and Code Review results. |
| Infrastructure vice head | P2–P3, F1–F3 | Confirm branch and deployment readiness with GitHub and Deployment, Cloud and Monitoring. |

## How we work

1. Officers and temporary task sessions report their assigned step, exact revision, check and remaining risk to their vice head. Vice heads check their area and report to the Head. Only the Head brings necessary decisions to the owner.
2. The Head is the sole writer of this local board. Read the latest [plan](track-board/plan.json) and current row before applying a change. If the file has moved, reread and reconcile. Preserve all other rows. Store the full list of parts when editing a part.
3. Set `status`, a short `note`, `by` and actual UTC `updated` using `new Date().toISOString().slice(0,19) + "Z"`. Keep one or two unfinished steps in focus. Give each open row a concrete check. Award a solid tick only after inspecting live evidence with a location and date. A report alone cannot earn a tick.
4. Run `node docs/track-board/build.cjs` at the Head checkout root. It invokes the project’s [builder](../.claude/skills/track-board/scripts/build.js) and reads the generated store batches. Keep the ignored store private. The local HTML embeds the current rows, works offline and checks its adjacent revision marker every 15 seconds while visible. An inline preview is a snapshot.
5. For browser verification, set `NODE_PATH` to the storefront worktree’s installed `node_modules` directory for the current shell. Run `node docs/track-board/check.cjs` with local Chrome. Confirm all six filters, summary counts, every phase and proof, keyboard access, contrast, small screens and refresh behavior. Log the change here.
6. Keep private links, credentials, design captures and personal data out of board rows. No external artifact has been published. A hosted board requires the owner's explicit destination and upload approval through the Head. If a hosted store is approved later, update `data/track/steps/<id>` using the last read version, retry on a version conflict and never overwrite current rows by replaying stale batches.

## Log

- 2026-12-12 — Reviewed all first reports and the owner’s activation instruction. Added Design System under Frontend. Confirmed the 20 reporting roles and their branches.
- 2026-12-12 — Revised all four sections of the storefront plan on the integration branch. The local catalog, browser journey and device basket work started before the board was built.
- 2026-12-12 — Resolved the skill review findings. Verified the project copy on main and 20 coordination and officer checkouts, 84 test executions in total.
- 2026-12-12 — Built the board with the project copy. Fixed a dark-mode contrast finding and verified offline Chrome at 360, 390, 728 and 1366 pixels. A simulated new revision preserved the selected filter and expanded row.
- 2026-12-12 — Quality identified a refresh failure when browser storage is disabled. Reproduced it, then verified that the updated board reloads with the default view when it cannot save preferences. Screenshots now go into the ignored local store.
- 2026-12-12 — On the running Arabic storefront, the Head searched for آيفون, opened the 3,899 SAR handset and returned to both results. Updated captures showed the corrected phone and tablet banners. Arabic decimal input, blocked storage, duplicate IDs, keyboard focus and two-tab basket updates passed the expanded suite.
- 2026-12-12 — The additional Undo test failed on both screen sizes before `792c281`. The final production run passed 30 of 30 cases, including Undo after adding products in a different order. Git whitespace and Gitleaks checks passed on the local application change.
- 2026-12-12 — Frontend and Quality cleared the local synthetic demo. The integration handoff at `a0e2546` records the remaining Figma differences, missing variant and gallery controls, and simultaneous-write limitation. The Head kept B4, D2 and D4 open. No application code was pushed.
