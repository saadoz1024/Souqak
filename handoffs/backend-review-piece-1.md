# Review of piece 1, the database connection

- Reviewed commit: `8d603045`. The Backend Vice Head also read the correction up to `25661f75` in full.
- Method: two independent readers, one for the database part and one for the server part, then one sceptic.
- State on 23 December 2026, 00:50: both readers are finished. **The sceptic's verdict was still outstanding.** If it exists, it is the third line of type `result` (line 7) in `journal.jsonl` in the folder `subagents/workflows/wf_e311394b-4b6` of session `d7e5b0d4-701a-4a83-995d-5b46d489d049`, under the Claude project folder of this worktree. If the line is missing, the restart stopped the sceptic. Do not repeat this review: the corrected version gets its own, with a sceptic, before its pull request.
- Nothing was run on PostgreSQL for this review.

## Result

No way was found for one person to see or change another person's data. The readers confirmed what the app login can reach, the seven rewritten checks, and that no person stays behind on a connection.

## Findings and decisions

Sent to the builder of piece 1 on 23 December at 00:41, after I checked them in the code and in the source of the driver.

| # | Finding | Weight | Decision |
|---|---|---|---|
| 1 | `COMMIT`, `ROLLBACK` and `DISCARD ALL` had no time limit | High | Fixed in `3c365555`, read and accepted |
| 2 | A connection lost during `COMMIT` looked like "not saved" | Medium | Fixed in `3c365555`: `isCommitUnknown(error)` |
| 3 | `request_user()` reads all identities on every call, because its `CASE` cannot use an index | Medium | Ordered, with proof on 50,000 identities |
| 4 | The login check accepts a login that also belongs to a role which bypasses the rules | Medium | Ordered: an allow-list of five roles |
| 5 | A new connection has no error listener for a moment. A shutdown message then stops the process | Medium | Ordered |
| 6 | A query that is started but not awaited stops the process when it fails | Medium | Ordered |
| 7 | Without `sslmode` the connection is not encrypted | Medium | Ordered: encrypted by default |
| 8 | Parameters in the address silently replace the safe limits | Low | Ordered: such an address is refused |
| 9 | A creator of the role `sq_app` counts as the app | Low | Ordered: `USAGE` instead of `MEMBER` |
| 10 | A statement that starts with a comment can end the transaction unnoticed | Low | Ordered: ask the driver for the state before `COMMIT` |
| 11 | An invalid address throws outside the safe path, and failures leave no trace for the operator | Low | Ordered: same answer, log the error code only |
| 12 | No test publishes a person's own draft or reads the real limits | Low | Ordered |
| 13 | Two comments say the wrong thing | Low | Ordered |
| 14 | A login that is unbound during a write can finish that write | Low | Accepted as a risk. Such logins are fixed test logins |
| 15 | A cancelled statement can run on for up to 5 seconds | Low | Accepted. The setting against it is refused by PostgreSQL on Windows |
| 16 | The new migration was missing in the pilot list | High | Done in `backend/base` |

## Points for later pieces

- `aftercare_private.cancel_order` and `request_return` trust the store and buyer they are given. Never grant them to `sq_app` as they are (piece 15).
- `access_draft` and `publish_draft` for the store look check the person's right in the store they are given, not whether it is the active store. This is older behaviour.
- The database no longer says who may be a shopper, because the app login holds `sq_shopper`. That is why `souqak.shopper_allowed` exists.
