# The product: the app, and with another command the worker and the database runner.
#   docker build --file deploy/production/Dockerfile .
# It carries no demo: Dockerfile.dockerignore keeps public/review-gallery and tools/demo out, and the build
# calls Next itself, because `npm run build` would first build the demo.
FROM node:24.10.0-bookworm-slim@sha256:b8d2197aff9129d16c801a3e3e1b2a873c4946480f5a310f38056df2268c38d9 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./

FROM base AS build
RUN npm ci --include=dev --no-audit --no-fund
# next.config.ts, and proxy.ts and instrumentation.ts while they exist.
COPY *.ts tsconfig.json ./
COPY app ./app
COPY components ./components
COPY lib ./lib
COPY public ./public
RUN node node_modules/next/dist/bin/next build --webpack && rm -rf .next/cache

# Some of these programs are still being written. COPY would fail on a missing file.
FROM base AS programs
COPY tools ./tools
RUN mkdir product companies \
  && for name in worker migrate make-staff; do \
    if [ -f "tools/$name.mjs" ]; then cp "tools/$name.mjs" product/; fi; done \
  && for name in test-payment-company test-sign-in-company; do \
    if [ -f "tools/$name.mjs" ]; then cp "tools/$name.mjs" companies/; fi; done

FROM base AS runtime
ENV NODE_ENV=production PORT=3000
RUN npm ci --omit=dev --no-audit --no-fund && chown node:node /app
COPY next.config.ts tsconfig.json ./
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build /app/public ./public
# The worker and the database runner read these as they are. Node runs TypeScript files itself.
COPY lib ./lib
COPY db ./db
COPY --from=programs /app/product ./tools
COPY deploy/production/stop.mjs ./
# A builder that does not know Dockerfile.dockerignore copies these too.
RUN for name in public/review-gallery public/demo-app db/pilot/2026-*; do if [ -e "$name" ]; then \
    echo "$name must not be in the product image. Build with a builder that reads Dockerfile.dockerignore." >&2; exit 1; fi; done
USER node
# Without npm in between, so that SIGTERM reaches Next: it takes no new request, finishes the open ones and ends
# with code 143. stop.mjs limits how long that may take. Next reads PORT itself. The hostname is named because
# Docker sets HOSTNAME to the container's id.
CMD ["node", "--import", "./stop.mjs", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]

# Only for the system on one's own computer, never released: the invented companies.
FROM runtime AS test-companies
COPY --from=programs /app/companies ./tools

# Last, so that a build without --target makes the product.
FROM runtime AS product
ARG REVISION
LABEL org.opencontainers.image.revision=${REVISION}
