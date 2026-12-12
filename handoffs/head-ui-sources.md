# Souqak UI sources on the Head workstation

Private reference, verified on Windows on 2026-12-12. Keep this file, machine paths, design identifiers and private links on the Head branch. Share the [portable guide](../docs/UI-SKILLS.md) in Frontend and Quality briefs. Officers and task sessions report to the appropriate vice head. Only the Head raises questions with the owner.

## Source order and evidence

1. Start with `C:/Users/saado/.codex/skills/souqak-design-sources/SKILL.md`, the Project Rules Kit, [screen approval](../docs/SCREEN-APPROVAL.md) and [screen checks](../docs/SCREEN-CHECKS.md). Confirm the approved frame with Figma MCP. Treat page IDs as starting points. Record the specific frame used and any limit on access.
2. Use the [current Souqak Figma file](https://www.figma.com/design/fQWX6usHZmhGYvP3jGedz6/Souqak-Platform-Full-Access?node-id=1-15). Website UI starts at `1:15`, Vendor at `1:34833`, Supplier at `1:80226`, Investor at `1:91640` and Factory at `1:96501`. The [earlier file](https://www.figma.com/design/WcSs7GogKLU2rJp58DHl20/Souqak-Platform?node-id=1-13) is historical. Keep the owner's [Figma guidance](https://help.figma.com/hc/en-us/articles/45488977986455-Figma-Design-in-ChatGPT) for reference.
3. Reuse shared controls. Consult the five local PNGs in `C:/Users/saado/Desktop/Souqak` for missing flows. Keep these and the Postman collection out of Git. Show a picture for new screens before implementation.
4. Check real fonts, assets, Arabic RTL and English LTR on desktop and phone. Verify focus, keyboard, contrast, reduced motion and screen states. Distinguish confirmed frames from inferred translations, responsive adaptations and unverified differences.

## Inventory

Verified 58 nonempty skill files across two roots and the project-local board skill. Each skill directory contains `SKILL.md`. Check availability separately on any other device before routing work there. Use relevant skills for the task. Availability grants no authority to install software, change accounts, modify Figma, contact people or publish.

Under `C:/Users/saado/.codex/skills/` unless specified below:

- Souqak and Figma MCP. `souqak-design-sources`, `figma-use`, `figma-spec`, `figma-design-to-code`, `figma-code-workflows`, `figma-code-connect`, `figma-add-prototyping`, `figma-generate-design`, `figma-generate-library`, `figma-implement-motion`, `figma-use-motion`.
- UI design, copy, research and review. [Impeccable](https://impeccable.style/), `impeccable`, `frontend-design`, `design-system`, `design-handoff`, `design-critique`, `accessibility-review`, `theme-factory`, `ux-copy`, `user-research`, `research-synthesis`, `web-design-guidelines`, `react-best-practices`, `composition-patterns`. The last two directories expose `vercel-react-best-practices` and `vercel-composition-patterns`. Hosting is independent.
- Motion AI. Under `C:/Users/saado/.agents/skills/` use `motion`, `motion-add-component`, `motion-animate`, `motion-css-spring`, `motion-docs`, `motion-modal`, `motion-performance-audit`, `motion-transition-preview`, `motion-upgrade`. Consult Motion MCP when needed. The owner's setup reference is `npm install motion && npx motion-ai`. No installation was needed.
- Demonstrations. [StageShow](https://benji.org/stageshow) uses `stageshow`.
- [Collective Brain](https://collectivebrain.de/en/skills/) is indexed at `souqak-design-sources/references/collective-brain.md`. Search by subject and verify each result before use. Supporting skills include `brand-review`, `campaign-plan`, `competitive-brief`, `content-creation`, `email-sequence`, `performance-report`, `seo-audit`.
- [Uiverse](https://uiverse.io/) has a local MIT [Galaxy snapshot](https://github.com/uiverse-io/galaxy/tree/adbd2adde0a299a3956ea288fb444ec01891ca41) at `souqak-design-sources/assets/galaxy/`. Checked LICENSE and Buttons, Cards, Checkboxes, Forms, Inputs, loaders, Notifications, Patterns, Radio-buttons, Toggle-switches and Tooltips. Inspect source as text only for patterns missing from approved components. Keep the source path, contributor attribution and MIT license. Check accessibility, isolated CSS, compatibility and network behavior.
- [Superpowers](https://github.com/obra/superpowers). `using-superpowers`, `brainstorming`, `writing-plans`, `executing-plans`, `using-git-worktrees`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `requesting-code-review`, `receiving-code-review`, `finishing-a-development-branch`, `dispatching-parallel-agents`, `subagent-driven-development`, `diagnosing-superpowers`, `writing-skills`.
- Supporting skills when applicable. `supabase-postgres-best-practices` and `C:/Users/saado/.agents/skills/agent-reach/SKILL.md`. No hosted database is required.
- Progress tracking. Use only [this project's skill](../.claude/skills/track-board/SKILL.md) for Souqak. The personal board copy belongs to Wassel.
