ARG NODE_IMAGE=node:24-bookworm-slim
FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./

FROM base AS build
RUN npm ci --include=dev --no-audit --no-fund
COPY next.config.ts tsconfig.json ./
COPY app ./app
COPY components ./components
COPY lib ./lib
COPY public ./public
# Only this stage needs it: npm run build turns public/review-gallery into public/demo-app.
COPY tools/demo ./tools/demo
RUN npm run build && rm -rf .next/cache

FROM base AS runtime
ARG REVISION
LABEL org.opencontainers.image.revision=${REVISION}
ENV NODE_ENV=production
RUN npm ci --omit=dev --no-audit --no-fund && chown node:node /app
COPY next.config.ts tsconfig.json ./
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build /app/public ./public
COPY tools/hostinger-preview.mjs tools/render-preview.mjs ./tools/
USER node
CMD ["node", "tools/hostinger-preview.mjs"]
