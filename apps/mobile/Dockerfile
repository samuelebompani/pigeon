# Builds the Expo web app and serves it with Caddy together with the API reverse proxy.
FROM node:22-alpine AS build
WORKDIR /repo

ARG EXPO_PUBLIC_API_URL
ENV EXPO_PUBLIC_API_URL=$EXPO_PUBLIC_API_URL
ENV CI=1
ENV EXPO_NO_TELEMETRY=1

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/mobile/package.json apps/mobile/
RUN npm ci --workspace @pigeon/mobile --workspace @pigeon/shared

COPY packages/shared packages/shared
COPY apps/mobile apps/mobile
RUN npm run export:web -w @pigeon/mobile

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/mobile/dist /srv
EXPOSE 80 443
