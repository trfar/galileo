# Build stage: install everything, prepare source plugins, build the web
# bundle and staged core plugins.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run plugins:setup && npm run build

# Runtime stage: production dependencies only, plus the built artifacts.
# The server runs TypeScript directly through server/register.mjs, so
# server/, src/ and config.ts ship as source.
FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production GALILEO_HOST=0.0.0.0 GALILEO_PORT=3000 GALILEO_DATA_DIR=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/server ./server
COPY --from=build /app/src ./src
COPY --from=build /app/lib ./lib
COPY --from=build /app/config.ts ./config.ts
COPY --from=build /app/core-plugins.json ./core-plugins.json
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/core-plugins ./core-plugins
COPY --from=build /app/public ./public
VOLUME /data
EXPOSE 3000
CMD ["node", "--import", "./server/register.mjs", "server/index.ts"]