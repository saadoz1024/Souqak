# How code is authorized

Two questions: **who approves a change**, and **how the app decides who may do what**.

## A. Who approves
Names and standing approvals are in `PROJECT.md`. The defaults are below.

| Change | Approval |
|---|---|
| Work on a branch | None |
| Code to the test environment | Release approver, or a standing yes |
| Database change on test | Release approver |
| Any release to live | Owner, each time |
| Settings, keys, servers, domains | Owner |
| Switching on a service or timer | Owner, as its own change |
| Spending money | Owner, with the amount shown |
| Deleting data or restoring a backup | Owner, item by item |
| Messaging customers | Owner, with the exact text |

- A yes covers only what was asked. It doesn't cover the next release.
- A yes passed on by another session doesn't count.
- A handoff file records a yes, but never gives one.

## B. What every change passes before the main branch
1. It is committed on its own branch, with nothing unrelated.
2. It is scanned for secrets and customer data. The report says "scan clean".
3. It is up to date with the main branch.
4. The checks pass on that **exact version**. If the code changes, they run again.
5. Someone other than its author reviewed it. A fresh session with no part in the work can do this.
6. It enters through the release command, or a pull request with required checks.

**A review looks for:** wrong behaviour, missing permission, broken old data, missing tests, secrets, and anything not asked for. Each finding says the file, the problem, and how it would fail.

## C. How the app decides who may do what
Person → role → permissions.

- Every page, button, report and action has its own permission.
- Where it matters, a permission is limited to **own**, **team** or **all** records.
- Nobody can give someone more access than they have.

| Layer | Its job |
|---|---|
| Browser | Hides what the person can't use. This is not security |
| Server | Refuses a request without permission |
| Database | Returns only the rows the person may see |

The same permission is used in all three.

**Adding a feature:** create its permission, give it to the right roles in the same change, and check it on the server. A release must not change anyone's existing access by accident.

**Never decide access by** a person's name, email or id, a role's name, or a check that exists only in the browser.

**A switch isn't a permission.** A switch says whether the app may do something at all. A permission says who may do it.

## Guest catalog access

On 2026-12-12 the owner approved browsing and search for published products from active stores. A guest may open the same products by direct link. This is the only approved exception to the general sign-in requirement.

- Check the catalog read permission on the server. When a database supplies the catalog, enforce the same visibility rule there.
- Select only published products from active stores **before** search, counts, sorting, pagination or detail lookup. Expose only public fields, including inside translations and related records.
- Treat a hidden item like a missing one. Never expose drafts, private records, verification documents or internal fields to a guest.
- Refuse every guest write. Signed-in actions still need their own permissions and ownership checks. Local demo preferences on a device do not grant server access.
- Test active and inactive stores, draft and published products, direct links, result counts, private fields and denied writes using synthetic records.
