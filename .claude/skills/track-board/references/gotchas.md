# Track board gotchas

Faults already met while building boards, and their fixes. Add a line whenever a new one turns up.

| What happened | Why | Fix |
|---|---|---|
| The page check failed with `drawing not_empty` on the phase nodes | An element with `data-draw` must start empty, because only its draw function may write inside it | Leave every `data-draw` element empty in the HTML. The template already does. |
| Filter chips need to hide steps without a script changing the page | A click handler that sets classes is a script write outside a drawing | Filters are pure CSS: radio inputs plus `.gt:has(#id:checked) .gt-step:not([data-kind=…])`. |
| "Last change" showed the wrong step | A session wrote local time marked as `Z` in `updated` | Take the time from `date -u +%Y-%m-%dT%H:%M:%SZ`. |
| No check result appeared after writing | Nobody had the page open, or it was open under a different claude.ai account | Open the page in a signed-in browser. If there is still no result, look at the page yourself, note it, and move on. |
| A batch write failed on a version clash and wrote nothing | A batch is all or nothing, and a session had updated one of the rows | Re-read the rows, then resend with their current versions. |
| The browser tool can't find the board's buttons | The page runs inside an iframe | Click by position from a screenshot. |
