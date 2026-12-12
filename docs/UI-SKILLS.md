# Souqak UI skills

Use this guide to choose a skill for the storefront or the Vendor, Supplier, Investor and Factory dashboards. Start with [project facts](../PROJECT.md), [screen approval](SCREEN-APPROVAL.md) and the approved design. Keep the same shared components across all five surfaces. A skill cannot grant permission or settle a design conflict.

## Match the design or show the improvement

The owner set this direction on 2026-12-12 for all five surfaces. Reproduce the approved Souqak frame faithfully by default. Preserve the visual identity, layout, assets, typography, spacing and interactions. Improve a detail when the comparison shows a specific benefit, such as clearer Arabic text, better contrast or a control that stays reachable on a small phone.

1. Compare the implementation and source at the same size, language and state. Keep private references and captures in the approved local workspace.
2. For each intentional change, describe the original problem, show the difference and record the check that demonstrates the improvement. Route a new look or changed workflow through the screen approval process.
3. If a frame or asset is missing, record exactly what could not be checked. Use the closest approved source for local work and leave the fidelity decision open. A passed browser test or an approved concept alone cannot establish a Figma match.

## Find and invoke a skill

Use the exact name in the first column in your agent's skill picker or prompt. For example, “Use `souqak-design-sources` and `accessibility-review` to check the local search field in Arabic and English.” On hosts that support it, select the name with `$` or `/`. Command syntax varies by host.

1. Check the current session's skill catalogue. Open its listed `SKILL.md` or provider resource. Match the declared name, including any plugin prefix shown in the catalogue. Folder names can differ, especially for the two Vercel skills.
2. Resolve supporting files relative to that skill's directory or through its provider. A checkout alone does not supply user-installed skills or connect MCP servers. For local discovery, check the host's configured roots, such as `$CODEX_HOME/skills`, `~/.codex/skills` and `~/.agents/skills`. Never depend on a personal path or plugin cache version.
3. If a skill, resource or entitlement is missing, report the gap and continue independent local checks. Keep dependent work pending. Do not install, sign in, buy access, connect services, upload or publish on the strength of this guide. Follow [approval rules](CODE-APPROVAL.md).

## Choose the source first

| Skill | Use when |
|---|---|
| `souqak-design-sources` | Choosing an approved frame, checking a missing pattern or routing a Souqak UI, accessibility, interaction or marketing task. |

The following resources belong to that skill. Neither is independently callable.

- **Collective Brain** is a topic index at `references/collective-brain.md`. Search it for a subject such as accessibility, then confirm the suggested skill is actually installed and inspect its instructions. A listing gives no license, account access or permission to install.
- **Uiverse/Galaxy** is a local snapshot under `assets/galaxy/`. Only consult it when a shared component cannot cover the gap. Search a category such as `Buttons/` or `Inputs/`, then read matching HTML and CSS as text. Never run third-party snippets directly. Check external requests, dependencies, style isolation, keyboard use, contrast, both directions and reduced motion. Adapt only the needed portion. Retain the source path, contributor attribution and MIT notice from `assets/galaxy/LICENSE` for reused code. Find the snapshot revision in the source skill.

**Evidence.** Check approved local reference screenshots for a missing flow. Report unverified frames, missing states and conflicts to your Frontend or Quality vice head. Only the Head takes decisions to the owner. Never infer approval, business rules, permissions or data from a visual. Keep private links, identifiers, source designs, screenshots, credentials and personal or customer examples out of shared commits. Use local synthetic data.

## Figma via MCP

Figma MCP is the tool connection. Select the skill by the direction of work. Reading a design does not authorize editing it.

| Skill | Use when |
|---|---|
| `figma-design-to-code` | Implementing a Figma frame or component. Load before calling `get_design_context`. |
| `figma-implement-motion` | Translating a Figma animation into application code, including timing, transforms and easing. |
| `figma-code-connect` | Mapping Figma components to real code examples or maintaining those mappings. |
| `figma-use` | Performing a specialized read or authorized edit through `use_figma`. Load before every such call. |
| `figma-generate-design` | Creating or changing visible Figma layers, from one property to a whole page. Pair with `figma-use` before visible writes. |
| `figma-generate-library` | Building or updating Figma variables, component sets and variants from a design system. |
| `figma-add-prototyping` | Wiring or changing native prototype navigation, actions or component states with `figma-use`. |
| `figma-use-motion` | Authoring Figma timeline keyframes, styles or easing with `figma-use`. |
| `figma-spec` | Reading, reviewing, commenting on or authoring a Figma specification. |
| `figma-code-workflows` | Importing code into an explicitly requested Figma destination, syncing linked code or repairing an import preview. |

### Verify a frame when access is authorized

1. Look up the private file reference and page map in the installed `souqak-design-sources` instructions. Use **Website** for storefront browsing, or **Vendor**, **Supplier**, **Investor** or **Factory** for the corresponding dashboard. Locate the exact frame, variant, language, state and viewport. A page match alone is insufficient.
2. Follow the installed Figma skill's session and `skillNames` instructions. Request a screenshot with the first design context call. If absent, use `get_screenshot` before editing. For sparse context, match visible child nodes to the screenshot and retrieve their detailed contexts together. If unavailable, leave fidelity pending.
3. Reuse mapped Code Connect components and existing tokens. Translate the verified layout into responsive, interactive project components. Use screenshots only for comparison. Avoid temporary asset URLs. Check every permitted local asset against its intended layer, call site, proportions and rendered position. Flag unavailable assets instead of inventing substitutes.
4. Compare the rendered result with the approved frame. Record what matched, deviations and gaps by surface, state and viewport. Keep out-of-scope differences separate. Follow the screen checks below before claiming fidelity.

## Design, build and review

| Skill | Use when |
|---|---|
| `frontend-design` | Choosing visual direction, typography and hierarchy for a new UI or approved redesign. |
| `design-system` | Auditing token use, documenting states and variants or extending a shared component. |
| `design-critique` | Reviewing usability, hierarchy and consistency of a mockup or screen. |
| `design-handoff` | Turning an approved design into engineering specs for layout, tokens, states and breakpoints. |
| `impeccable` | Shaping or refining a UI. Use its internal commands such as `audit` for issues, `adapt` for responsive layout, `harden` for localization and failures, or `polish` for finishing. |
| `ux-copy` | Writing labels, calls to action, errors, instructions and empty states. |
| `brand-review` | Comparing wording and messaging against approved brand guidance. |
| `theme-factory` | Styling a requested supporting artifact such as a presentation or sample page. Preserve approved product tokens. |
| `vercel-composition-patterns` | Refactoring React component APIs, shared state and composition as variants multiply. |
| `vercel-react-best-practices` | Writing or reviewing React and Next.js rendering, data fetching and bundle performance. |
| `web-design-guidelines` | Checking UI code against the skill's bundled `references/command.md`. Report file and line. |
| `accessibility-review` | Auditing a design or running page for WCAG 2.1 AA, including contrast, focus, keyboard navigation and labels. |

For a new look, present a picture for owner selection before building. For refinements, preserve approved behavior and identity. Impeccable commands belong to that skill. Consult its current command table and resolve its launcher from its own folder.

## Motion and StageShow

| Skill | Use when |
|---|---|
| `motion` | Starting an animation task without a more specific match. Route through the Motion MCP catalogue. |
| `motion-docs` | Looking up an API, option, example or available Motion UI source. |
| `motion-add-component` | Adding a ready-made animated section or component such as tabs or a carousel. |
| `motion-animate` | Adding or fixing hover, tap, scroll, layout, entry or exit effects. |
| `motion-modal` | Building a dialog or lightbox with focus handling, dismissal, scroll locking and transitions. |
| `motion-css-spring` | Generating a CSS `linear()` spring or bounce curve. |
| `motion-transition-preview` | Comparing and tuning easing curves or spring settings visually. |
| `motion-performance-audit` | Profiling slow animations and identifying rendering costs. |
| `motion-upgrade` | Planning an authorized Motion version upgrade or migration from another animation library. |
| `stageshow` | Illustrating one product action with a synthetic still, staged walkthrough or animated cursor. Label it as a demo. |

The installed Motion entries route to provider resources. On a connected host, follow the selected entry's resource URI or discover it via `motion://skills`. Some hosts expose provider names such as `motion:modal`. Check the catalogue before using an alias. If unavailable, report that limitation. Keep paid or restricted content pending. Preserve keyboard behavior and provide a reduced motion alternative. A StageShow illustration cannot prove a live flow works.

## Related work only when requested

| Skill | Use when |
|---|---|
| `user-research` | Planning usability tasks, interview questions or a survey. |
| `research-synthesis` | Grouping permitted research notes into findings and recommendations. |
| `competitive-brief` | Comparing positioning or identifying content gaps from authorized material. |
| `content-creation` | Drafting landing page or campaign content beyond interface labels. |
| `campaign-plan` | Planning campaign audiences, channels, timing and goals. |
| `email-sequence` | Drafting a sequence and its branching rules. Sending needs separate approval. |
| `seo-audit` | Reviewing storefront discoverability, page structure or search content. |
| `performance-report` | Summarizing marketing metrics and campaign results. Use the Motion audit for animation issues. |

These additional host tools may vary between sessions. Keep the application in its assigned worktree.

| Skill | Use when |
|---|---|
| `imagegen` | A separately authorized task needs a generated or edited raster illustration or mockup. |
| `video-tool:video-understanding` | A permitted walkthrough clip needs visual or audio analysis. |
| `visualize:visualize` | Explaining a flow or comparison with a conversational visualization. |
| `sites:sites` | The requested destination is explicitly a ChatGPT Site. |
| `sites:sites-remix` | A specific existing ChatGPT Site is the authorized starting point for a remix. |

## Superpowers for UI work

Select the step that applies. Follow the [session rules](SESSIONS-AND-OFFICERS.md) and assigned scope. Each session works in its own worktree and reports through the assigned vice head.

| Skill | Use when |
|---|---|
| `using-superpowers` | Starting a session and identifying applicable process and specialist skills. |
| `brainstorming` | Clarifying goals, constraints and alternatives before creative work or behavior changes. |
| `writing-plans` | Turning agreed requirements into ordered implementation and verification steps. |
| `using-git-worktrees` | Checking isolation before implementation. Recognize an existing assigned worktree first. |
| `executing-plans` | Carrying out an agreed plan in the current session. |
| `subagent-driven-development` | An explicitly authorized plan calls for independent implementation tasks with review. |
| `dispatching-parallel-agents` | Explicitly authorized investigations are independent and share no mutable state. |
| `test-driven-development` | Before feature, fix or refactor code, observe the expected failing test, make it pass and refactor with tests green. |
| `systematic-debugging` | A test fails or behavior surprises you. Reproduce and isolate the cause before proposing a fix. |
| `requesting-code-review` | Preparing a scoped independent review of completed work before integration. |
| `receiving-code-review` | Checking feedback against requirements and evidence before editing. |
| `verification-before-completion` | Running fresh checks on the exact result before committing or reporting success. |
| `finishing-a-development-branch` | Checks pass and an authorized integration or handoff decision is needed. |
| `diagnosing-superpowers` | Investigating why a session repeated work, missed instructions or failed to load a skill. |
| `writing-skills` | Creating, editing or testing the behavior of a skill itself. |

For related work, `supabase-postgres-best-practices` can inform local PostgreSQL review. Check the scope and access rules before using `agent-reach` for research. Neither requires adding a hosted service to Souqak.

## Project-only tracker

| Skill | Use when |
|---|---|
| `track-board` | A project plan, roadmap, verification tracker or board update is assigned. Use only the [repository copy](../.claude/skills/track-board/SKILL.md). |

Open `.claude/skills/track-board/SKILL.md` from the repository root even if a global copy exists. Keep output local. Only mark a step verified with direct proof of what was seen, where and when. Otherwise record how to check it. A handoff alone is insufficient. A specific upload requires explicit owner approval through Head.

## Check the result

For a storefront search change, for example, start with the Website search frame, reuse the shared field, and test a long synthetic query and zero results. Apply [screen checks](SCREEN-CHECKS.md) to every changed screen.

- Check Arabic RTL and English LTR at **390 × 844** and **1366 × 900**. Verify loaded fonts, assets, contrast, reading order, mixed-direction prices, long labels, overflow, visible focus, keyboard operation, 44 px phone buttons and reduced motion.
- Exercise empty, loading, failed, no access and saved states. Verify permission enforcement, retained input, filters and Back behavior. Check the console and keep comparison screenshots private.
- Exercise a consuming screen for a changed shared component and one screen per area for frame or menu changes. Record live observations, code-only checks and untested cases separately. Design, functional and code reviews still apply.
