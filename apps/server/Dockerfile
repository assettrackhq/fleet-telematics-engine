# Build from the repository root: docker build -f apps/server/Dockerfile -t fleet-telematics-engine .
FROM node:26-slim AS build
RUN npm install --global pnpm@9.15.0
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile \
 && pnpm build \
 && pnpm --filter fleet-telematics-engine deploy --prod /out

FROM node:26-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out .
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
