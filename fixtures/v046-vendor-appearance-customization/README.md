# V046 Vendor appearance customization: synthetic review

Stand-alone preview of the Arabic Vendor appearance design (1440 x 900). It is not part of the
application: no shared mount change, route, permission, data or service. Theme actions and the store
button keep the designed state and have no handler. Destinations are plain text. All art is inline
Lucide icons and CSS; theme names and labels are examples.

## Run

From the repository root:

    npm ci
    F=fixtures/v046-vendor-appearance-customization
    npx next build $F --webpack
    npx next start $F --hostname 127.0.0.1 --port 3147
    node $F/check.mjs <folder outside Git> http://127.0.0.1:3147

Open `http://127.0.0.1:3147/ar` or `/en`. The check needs Google Chrome. For development use
`npx next dev $F --webpack`.

## The existing `/vendor/appearance` is a different screen (read-only investigation)

The design is a **theme picker**: current theme, four free themes, Preview and Activate. The mounted
page is a **store editor**: theme select, bilingual headings, section order and visibility, product
choice, draft preview, Save, Publish and Restore. Replacing one with the other would lose features,
so which screen lives where needs an owner decision.

Gate and reads at this base:

- `localAppearanceEnabled()` (`lib/dashboard-server.ts`): `SOUQAK_LOCAL_APPEARANCE=1`, a trusted
  loopback origin, not the gated preview and not database mode. Otherwise the page is not found.
- `readAppearance()` (`lib/server/appearance.ts`): a server-issued dashboard session, then a
  per-store `read` grant and owner match. Refusal renders the denied view. The store list is filtered
  by the same check. Grants and state are synthetic and held in memory (`living`: read, save,
  publish, restore; `market`: read, save).
- The separate database draft and publish routes (`lib/server/merchant-appearance.ts`) know
  `appearance.read`, `appearance.save` and a publish entitlement. The screen does not read them.

Outstanding before this design could be mounted:

- Owner decision: replace the editor, sit in front of it, or a separate settings tab.
- Theme catalogue: the code has `signature`, `linen`, `grove`; the design has default, blue, green,
  yellow. No stored names, swatches, preview images or prices ("free") exist.
- Permissions: none for listing or activating a theme. Activate changes the live shop, so it needs
  its own grant and a decision on how it relates to draft, review and publish.
- Data: the current theme per store, an activate command with revision check, and its undo.
- Preview of a theme not yet active, and the empty, loading, failed, no-access and saved states.
- The settings side menu has no application routes to link to.

## Differences from the approved design

- Type: Souqak's Alexandria. The original Arabic face is unidentified and lighter.
- Brand mark, language flag, avatar and header icons are generic Lucide and CSS stand-ins.
- Colours are sampled or estimated.
- "مجاني", the sign-out text and the count badges are darker than drawn so small text passes contrast.
- Unavailable actions are slightly dimmed, with a written reason (repository screen rule). The reason
  line is not in the design.
- Phone actions are 44 px high; the designed 32 px size is kept on desktop.

## Gaps with no authored source

- English, phone and 1366 layouts, hover and focus styles are proposals.
- No prototype behaviour is defined, so no action does anything.
- Below 1200 px the themes use two columns, and below 560 px one.

## Source wording, copied as drawn

"الثيم" and "القالب" both name a theme, "اكواد" lacks its hamza, and the current theme is
"الافتراضي" while its card says "افتراضي".
