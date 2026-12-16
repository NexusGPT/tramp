# tramp service: one container, runs anywhere a container runs (our platform, or any host).
# It boots with no bank, mailbox, reader or platform account: GET /health then answers
# "degraded" and names each missing connector, and dataMode says "photos_and_files_only".
# Keys are never baked in: every setting comes from the runtime environment (server/src/ports/env.ts).
#
# Build:  docker build -t tramp .            (or: deploy/build-local.sh, which builds from a commit)
# Run:    docker run --rm -p 3000:3000 tramp
# Check:  deploy/smoke.sh http://127.0.0.1:3000
#
# deploy/replay-dockerfile.sh replays the RUN and CMD lines below outside a container.
# A change here is a change there: keep the two in step.

FROM node:24.18.0-bookworm-slim@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d

WORKDIR /app

# 1. Dependencies first, from the lockfile only (cached while no manifest changes).
#    tsx runs the TypeScript sources: server/src/app.ts loads routes/*.ts by name, so there is no
#    compiled copy to run instead. That is why the dev dependencies stay installed.
COPY package.json package-lock.json ./
COPY contracts/package.json contracts/package.json
COPY server/package.json server/package.json
RUN npm ci --no-audit --no-fund \
 && npm cache clean --force

# 2. Sources. Named folders only, so a developer checkout's node_modules link never enters the image.
COPY contracts/tsconfig.json contracts/openapi.json contracts/
COPY contracts/src contracts/src
COPY server/tsconfig.json server/
COPY server/src server/src
COPY server/migrations server/migrations
COPY server/seed server/seed
COPY deploy deploy

# 3. Runtime settings that are not keys. HOST must be 0.0.0.0 in a container (the code default is
#    127.0.0.1). The platform reads the port from EXPOSE; a host that sets PORT itself wins.
ARG TRAMP_VERSION=unset
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    TRAMP_VERSION=${TRAMP_VERSION} \
    TRAMP_FILES_DIR=/data/files

RUN mkdir -p /data/files && chown -R node:node /data
USER node
WORKDIR /app/server
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

# deploy/start.sh sets the version /health reports (deploy/VERSION, written by deploy.sh into the
# commit it pushes, else the build argument), then execs node: node is process 1 and gets SIGTERM.
CMD ["/app/deploy/start.sh"]
