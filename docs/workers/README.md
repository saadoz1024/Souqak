# Worker task guide

## Scope and collisions

Before starting, agree on the task's base revision, deliverable, allowed files or shared resources, dependencies, and acceptance checks. Record ownership in the job handoff. Run tasks in parallel only when their write scopes and shared resources are independent. Sequence tasks that depend on another task's output.

If work overlaps or needs a shared file outside the agreed scope, pause the affected work and tell the coordinating lead which paths or resources conflict. Resume once the lead assigns one writer or agrees on the order. Follow the [role boundaries](../../.claude/agents/README.md) when escalating.

## Testing and handoff

- The implementer runs the task checks and records the results. A separate tester verifies the submitted revision against the acceptance checks using synthetic data and isolated test resources.
- Update the job handoff with the revision or patch reference, changed paths, exact checks and outcomes, anything untested, open issues, and the next action. Keep credentials, live data, private links, machine paths, and personal identifiers out of handoffs.
