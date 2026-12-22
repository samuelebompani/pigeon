FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
# The root workspace package is only needed for the workspaces install.
RUN npm ci --workspace @pigeon/server --workspace @pigeon/shared
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN npm run build -w @pigeon/server

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /repo/apps/server/dist/server.cjs ./server.cjs
COPY --from=build /repo/apps/server/package.json ./package.json
# server.cjs bundles everything except `pg`, so only production node_modules are copied.
COPY --from=build /repo/node_modules ./node_modules
EXPOSE 4000
CMD ["node", "server.cjs"]
