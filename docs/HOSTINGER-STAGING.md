# Protected Hostinger staging

Use the fixture-backed app with synthetic data. The Compose service `souqak-preview-app` publishes container port 3180 on host `127.0.0.1:3180`. The host's existing Caddy serves HTTPS. The app uses no database or persistent volume. If the commerce pilot later needs a database, approve that separately and give Souqak its own PostgreSQL 17 instance and data volume.

## Before deployment

1. Follow [the release rules](DEPLOYMENT.md) and get the exact main revision reviewed and approved for Hostinger. Confirm port 3180 is free and the host can build and run Linux containers with Docker Engine 28 or later. Earlier engines can expose loopback-published ports to peers on the same network segment. Keep the current CRM containers, ports, routes and data outside this change. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)
2. Use only an owner-approved existing hostname. Confirm it already points to this VPS and check the full Caddy routing configuration for exact, wildcard and catch-all matches. Confirm the name supports a publicly trusted certificate on this host. If ownership, routing overlap or HTTPS is unclear, validate on loopback and keep the public route disabled. This rollout calls for no DNS changes.
3. Put the runtime env file outside the repository and build context, with mode 0600 and access limited to the deployment operator. Set `SOUQAK_PREVIEW_ORIGIN` to the approved exact lowercase HTTPS origin with no trailing slash, path or port. Set `SOUQAK_PREVIEW_PASSWORD` to 32 fresh random bytes encoded as 43 unpadded base64url characters. The user is `owner`. Enter the password through the approved secret manager or private editor. Keep it out of command arguments, shell history, logs and handoffs. Docker administrators can inspect runtime environment variables. Use `docker compose config --quiet` to validate without printing them.

## Build and start on loopback

Run from a clean checkout of the approved revision. Confirm that `souqak-preview` is unused as a Compose project name before the first deployment. Set `SOUQAK_RUNTIME_ENV` to the absolute path of the private runtime env file in the deployment shell. Set `SOUQAK_DEMO_ART` to the absolute path of the demo's picture folder on the host. These pictures are private: keep the folder outside the repository, readable by the deployment operator only, with every picture that the demo uses and nothing else. Keep the deployment copy of this Compose definition and the Caddy site file with the release record. Before replacing an active release, record its full revision, image reference, image ID and any configuration needed to restore it. Retain its tested local image.

```sh
SOUQAK_REVISION="$(git rev-parse HEAD)"
docker pull node:24-bookworm-slim
NODE_IMAGE="$(docker image inspect node:24-bookworm-slim --format '{{index .RepoDigests 0}}')"
SOUQAK_IMAGE_ID="$(docker build --quiet --file deploy/hostinger/Dockerfile \
  --build-context art="$SOUQAK_DEMO_ART" \
  --build-arg NODE_IMAGE="$NODE_IMAGE" --build-arg REVISION="$SOUQAK_REVISION" .)"
export SOUQAK_IMAGE="souqak-preview:$SOUQAK_REVISION-${SOUQAK_IMAGE_ID#sha256:}"
docker image tag "$SOUQAK_IMAGE_ID" "$SOUQAK_IMAGE"
test "$(docker image inspect --format '{{.Id}}' "$SOUQAK_IMAGE")" = "$SOUQAK_IMAGE_ID"
test "$(docker run --rm --network none --entrypoint sh "$SOUQAK_IMAGE" -c 'cd public/demo-app/_art && ls | wc -l')" = "$(ls "$SOUQAK_DEMO_ART" | wc -l)"
docker compose -f deploy/hostinger/compose.yaml config --quiet
docker compose -f deploy/hostinger/compose.yaml up -d --no-build
```

Stop on any failed command, including the image ID and picture count comparisons. A build without the picture folder gives no error, but the demo then shows grey boxes. The build uses the lockfile and a recorded Node image digest. The tag includes the image ID so a later rebuild of the same revision preserves the earlier image reference. Record the image reference, ID and `org.opencontainers.image.revision` label. Check the running container uses that image and lists only the loopback binding. From outside the VPS, verify port 3180 is unreachable on its public IP addresses. Check the logs for startup errors without printing runtime environment variables.

On the VPS, send requests to `http://127.0.0.1:3180` with the approved hostname in `Host` and `X-Forwarded-Proto: https`. This exercises the app from the proxy side. Use `curl --user owner` for authenticated checks so curl prompts for the password. Any POST that should succeed must carry the exact configured HTTPS origin in `Origin`.

| Check | Expected |
| --- | --- |
| Anonymous or wrong-password GET to `/`, `/api/catalog`, `/design/cup.webp` and a compiled `/_next/static/` asset | 401, Basic challenge, empty body and no application cookie |
| Authenticated GET to the same paths | 200 and `Cache-Control: private, no-store` |
| Authenticated POST to `/api/dashboard/session` with missing, HTTP or unrelated origin | 403 |
| Authenticated POST to `/api/dashboard/session` with the exact HTTPS origin | 204 and a Secure, HttpOnly, SameSite=Strict session cookie |
| Authenticated request with an incorrect Host or forwarded protocol | 403 |

## Enable the HTTPS route

After the loopback checks and separate site approval, replace `staging.example.invalid` in [the Caddy template](../deploy/hostinger/Caddyfile.example) with the approved hostname. Add that single site through the existing host's configuration mechanism. Keep the existing host and upstream routes as configured. Validate the complete Caddy configuration with its existing file and adapter before using the host's normal reload procedure.

Repeat the page, API, asset and origin checks at the approved HTTPS URL with TLS verification enabled. Let Caddy supply the forwarded headers and `X-Souqak-Address`, the caller's address. `compose.yaml` tells the app that name. `tests/web-edge.mjs` shows with a real Caddy that a caller cannot send it. Check unauthenticated HTTP redirects to HTTPS without returning app content. Verify the running container revision and use the approved review profile to open the authenticated preview. Record the checks and observed revision before sharing access.

### Before the first release that signs people in

The limits on sign-in tries count by `X-Souqak-Address`. `compose.yaml` travels with each release, the live Caddy file does not. With an old Caddy file a caller's own `X-Souqak-Address` reaches the app, and a new made-up address each time gets around those limits. So keep this order:

1. Add the `X-Souqak-Address` line of the template to the live Caddy file, validate and reload.
2. Read what Caddy really runs, on the server. The app never shows which address it saw, so a request from outside with a forged header cannot tell.

   ```sh
   curl -s http://127.0.0.1:2019/config/ | grep -oE '"(add|set)":\{("X-[A-Za-z-]+":\["[^"]*"\],?)+'
   ```

   Souqak's line must hold `"X-Souqak-Address":["{http.request.remote.host}"]` and start with `"set"`. With `"add"`, or without that name, stop. If Caddy's admin address is switched off or another one, find out how that host shows its running configuration before going on.
3. Make sure that no other proxy or CDN stands in front of Caddy. Everybody would have its address.
4. Only then release the version with sign-in.

## Roll back

If a build fails before `compose up`, leave the current container running. If a replacement fails its checks, export `SOUQAK_IMAGE` as the last verified image reference. Compare `docker image inspect --format '{{.Id}}' "$SOUQAK_IMAGE"` with that release's recorded image ID. Proceed only if they match. Rerun `docker compose -f deploy/hostinger/compose.yaml up -d --no-build` using the verified Compose definition and current approved credentials. Confirm the running image ID, binding, HTTPS origin and gate checks again. Fixture sessions reset on restart.

On the first rollout, if no verified image exists, or if access fails open, disable only the new Caddy site and reload the validated configuration. Stop only `souqak-preview-app` with `docker compose -f deploy/hostinger/compose.yaml stop souqak-preview-app`. If a gate failure occurred, keep the site disabled until a verified rollback passes the loopback checks. Preserve the release record, retained images and existing host services.
