# Souqak synthetic preview

Use synthetic data only. The local app and the hosted preview have different launchers. Do not start the hosted preview until the reviewed gate and its tests are present.

## Local review

Use Node 24.10 or newer in the 24.x line, npm and Chrome. Run commands from the repository root in PowerShell. Stop if a command fails.

### Build once and check the revision

Use a separate clean shell with `SOUQAK_DASHBOARD_ORIGIN`, `RENDER` and all hosted preview variables unset. Keep this shell separate from the browser runs. The guarded smoke test uses the production build and creates its own temporary loopback listener.

```powershell
npm.cmd ci --include=dev
npm.cmd run typecheck
node --test tests/*.test.ts tests/*.test.mjs
node --test .claude/skills/track-board/scripts/build.test.js
npm.cmd run build
node tests/render-production.mjs
node tests/render-production.mjs hostinger
```

### Run desktop, then phone

Reuse the same build with **one fresh app process per Playwright project**. Sharing a process across both runs can exhaust the 256 demo sessions and cause HTTP 503 on new sessions. Leave the cap unchanged. Use free ports and leave existing listeners alone. If a port is busy, change it in both shells for that project. Leave hosted preview variables unset.

**Desktop** — Start the app in shell A.

```powershell
$env:SOUQAK_DASHBOARD_ORIGIN = 'http://127.0.0.1:3160'
npm.cmd start -- --port 3160
```

Once the app is ready, run desktop in shell B with the same origin.

```powershell
$env:SOUQAK_DASHBOARD_ORIGIN = 'http://127.0.0.1:3160'
npm.cmd run test:browser -- --project=desktop --workers=1 --output=test-results/desktop
```

When desktop finishes, press Ctrl+C in shell A to stop only the app process you started. Wait for it to exit.

**Phone** — Start a fresh process in shell A without rebuilding.

```powershell
$env:SOUQAK_DASHBOARD_ORIGIN = 'http://127.0.0.1:3161'
npm.cmd start -- --port 3161
```

Once the app is ready, run phone in shell B with the same origin.

```powershell
$env:SOUQAK_DASHBOARD_ORIGIN = 'http://127.0.0.1:3161'
npm.cmd run test:browser -- --project=phone --workers=1 --output=test-results/phone
```

When phone finishes, stop only your own app process with Ctrl+C in shell A. Keep both result folders for review.

## Render Free web service

For the separate self-hosted environment, see [protected Hostinger staging](HOSTINGER-STAGING.md).

The original initial setup below used manual deployments. On 15 December the owner approved automated updates on the dedicated staging branch. For the existing service, promote only screened, tested and approved changes from main. Keep automatic PR previews disabled.

The [Hobby workspace owner](https://render.com/docs/team-members) needs a [Git provider connection](https://render.com/docs/git-provider) limited to this private repository. Use only the intended project. Select one Free Node web service, repository root and the reviewed branch. Set [Auto-Deploy to Off](https://render.com/docs/deploys) and disable automatic PR previews before creation. The first build can start on creation, so verify the exact gated branch tip and settings first. Never use a public repository or a paid fallback.

| Setting | Required value |
|---|---|
| Node | `NODE_VERSION=24.10.0` or the reviewed 24.x patch |
| [Automatic dependency install](https://render.com/docs/environment-variables) | `SKIP_INSTALL_DEPS=true` |
| Build | `unset SOUQAK_PREVIEW_PASSWORD && npm ci --include=dev && npm run build` |
| Start | `node tools/render-preview.mjs` |
| Health check | Default [TCP probe](https://render.com/docs/health-checks). Leave the HTTP path empty. |
| Mode and origin | `SOUQAK_PREVIEW_MODE=render-free`, `SOUQAK_PREVIEW_ORIGIN=render-external` |
| Runtime | Production. Omit `SOUQAK_DASHBOARD_ORIGIN`. Use Render's own `PORT`, `RENDER=true`, `RENDER_SERVICE_TYPE=web`, `RENDER_EXTERNAL_HOSTNAME` and matching HTTPS `RENDER_EXTERNAL_URL`. |

Use the assigned HTTPS origin only, without a path or trailing slash. The gate listens on `0.0.0.0` at the assigned port. Never substitute the local start command or expose an unguarded Next.js listener.

Use Basic authentication with username `owner`. The operator supplies `SOUQAK_PREVIEW_PASSWORD` securely from 32 fresh random bytes encoded as 43 unpadded base64url characters. Keep it out of builds, source, public variables, command arguments, logs and URLs. The build command removes the runtime credential from the build shell before any dependency scripts run. Confirm the launcher refuses missing configuration.

## Verify and roll back

Manually deploy the checked SHA and verify the running revision. Before sharing, check anonymous and wrong-password requests to pages, APIs, framework paths and assets. Require a challenge and no application content on the assigned HTTPS host. Verify authenticated pages, rejected cross-origin writes and deliberate session re-entry without replaying writes.

[Free limits](https://render.com/docs/free) include idle sleep after 15 minutes, cold starts, ephemeral storage and shared usage quotas. Sessions can disappear on restart. Keep billing and paid add-ons off. If access fails open, suspend the preview immediately. In Events, [roll back manually](https://render.com/docs/rollbacks) only to a verified gated deploy. Free retains up to two previous deploys. Recheck the origin, credential validity, gate and SHA. Keep auto-deploy off during initial setup and incident response. If no safe deploy is available, keep the service suspended.
