# Souqak synthetic preview

Use synthetic data only. The local app and the hosted preview have different launchers. Do not start the hosted preview until the reviewed gate and its tests are present.

## Local review

Use Node 24.10 or newer in the 24.x line, npm and an unused loopback port. In PowerShell, choose a free port for this process. The example uses 3150. Leave any existing listener alone.

```powershell
$env:SOUQAK_DASHBOARD_ORIGIN = 'http://127.0.0.1:3150'
npm.cmd ci --include=dev
npm.cmd run build
npm.cmd start -- --port 3150
```

Use that exact origin in the browser and in the browser test shell. Leave hosted preview variables unset. In a separate shell with the same origin, run `npm.cmd run test:browser` with Chrome installed. Check the same revision with `npm.cmd run typecheck`, `npm.cmd test` and `node --test .claude/skills/track-board/scripts/build.test.js`. Stop only your own process with Ctrl+C.

## Render Free web service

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

[Free limits](https://render.com/docs/free) include idle sleep after 15 minutes, cold starts, ephemeral storage and shared usage quotas. Sessions can disappear on restart. Keep billing and paid add-ons off. If access fails open, suspend the preview immediately. In Events, [roll back manually](https://render.com/docs/rollbacks) only to a verified gated deploy. Free retains up to two previous deploys. Recheck the origin, credential validity, gate and SHA. Leave auto-deploy off. If no safe deploy is available, keep the service suspended.
