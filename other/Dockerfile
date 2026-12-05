# Production image for self-hosting (e.g. on a Raspberry Pi). Build from the
# repository root:
#   docker build -f other/Dockerfile -t breaker-buddy .
# The base image is multi-arch, so this builds natively on arm64 and amd64.
# See docs/self-hosting.md.

# base node image (keep in step with .nvmrc). Alpine keeps the image small;
# better-sqlite3 and sharp ship prebuilt musl binaries for arm64 and amd64.
FROM node:24-alpine AS base

# set for base and all layer that inherit from it
ENV NODE_ENV=production

# sqlite for the database-cli shortcut and backups
RUN apk add --no-cache sqlite

# Install all node_modules, including dev dependencies
FROM base AS deps

WORKDIR /myapp

ADD package.json package-lock.json .npmrc ./
RUN npm ci --include=dev

# Setup production node_modules
FROM base AS production-deps

WORKDIR /myapp

COPY --from=deps /myapp/node_modules /myapp/node_modules
ADD package.json package-lock.json .npmrc ./
# Then drop what the server never loads:
# - Sentry's CLI and bundler plugins only upload source maps at build time
# - glibc builds of sharp's native packages (this image uses musl)
# - Prisma query compilers for databases other than SQLite
RUN npm prune --omit=dev && \
  rm -rf node_modules/sentry node_modules/@sentry/bundler-plugins \
  node_modules/@img/sharp-linux-* node_modules/@img/sharp-libvips-linux-* && \
  find node_modules/@prisma/client/runtime -name 'query_compiler_*' \
  \( -name '*.postgresql.*' -o -name '*.cockroachdb.*' -o -name '*.sqlserver.*' -o -name '*.mysql.*' \) \
  -delete && \
  npm cache clean --force

# Build the app
FROM base AS build

ARG COMMIT_SHA
ENV COMMIT_SHA=$COMMIT_SHA

# Use the following environment variables to configure Sentry
# ENV SENTRY_ORG=
# ENV SENTRY_PROJECT=

WORKDIR /myapp

COPY --from=deps /myapp/node_modules /myapp/node_modules

ADD . .

# Generate the Prisma client (including typed SQL, which needs a migrated
# database to introspect) into app/generated so the build can bundle it
RUN DATABASE_URL="file:/tmp/build.db" npx prisma migrate deploy && \
  DATABASE_URL="file:/tmp/build.db" npx prisma generate --sql && \
  rm -f /tmp/build.db

# The Sentry token is optional: pass it with --secret id=SENTRY_AUTH_TOKEN
RUN --mount=type=secret,id=SENTRY_AUTH_TOKEN,required=false \
  if [ -f /run/secrets/SENTRY_AUTH_TOKEN ]; then \
  export SENTRY_AUTH_TOKEN=$(cat /run/secrets/SENTRY_AUTH_TOKEN); \
  fi && \
  npm run build

# Finally, build the production image with minimal footprint
FROM base

# Everything that must survive a restart lives under /data. Mount a volume
# there (docker-compose.yml does).
ENV DATA_DIR="/data"
ENV DATABASE_PATH="$DATA_DIR/sqlite.db"
ENV DATABASE_URL="file:$DATABASE_PATH"
ENV CACHE_DATABASE_PATH="$DATA_DIR/cache.db"
ENV UPLOADS_DIR="$DATA_DIR/uploads"
ENV PORT="3000"
ENV NODE_ENV="production"

# add shortcut for connecting to database CLI
RUN printf '#!/bin/sh\nset -x\nsqlite3 "$DATABASE_PATH"\n' > /usr/local/bin/database-cli && chmod +x /usr/local/bin/database-cli
# and one for the cache database
RUN printf '#!/bin/sh\nset -x\nsqlite3 "$CACHE_DATABASE_PATH"\n' > /usr/local/bin/cache-database-cli && chmod +x /usr/local/bin/cache-database-cli

WORKDIR /myapp

# Generate random value and save it to .env file which will be loaded by dotenv
RUN INTERNAL_COMMAND_TOKEN=$(node -p "require('crypto').randomBytes(32).toString('hex')") && \
  echo "INTERNAL_COMMAND_TOKEN=$INTERNAL_COMMAND_TOKEN" > .env

COPY --from=production-deps /myapp/node_modules /myapp/node_modules

COPY --from=build /myapp/server-build /myapp/server-build
COPY --from=build /myapp/build /myapp/build
# the image resource route serves files from public/ (e.g. the default avatar)
COPY --from=build /myapp/public /myapp/public
COPY --from=build /myapp/package.json /myapp/package.json
COPY --from=build /myapp/prisma/migrations /myapp/prisma/migrations
COPY --from=build /myapp/app/components/ui/icons /myapp/app/components/ui/icons
COPY --from=build /myapp/index.js /myapp/index.js
COPY other/migrate.ts /myapp/other/migrate.ts
COPY other/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN mkdir -p ${DATA_DIR}
VOLUME ${DATA_DIR}
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/resources/healthcheck').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["npm", "start"]
