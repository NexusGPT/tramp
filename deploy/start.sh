#!/bin/sh
# The container's start command. It sets the version /health reports, then replaces itself with node,
# so node is process 1 and receives SIGTERM (main.ts then closes the server and the jobs).
#
# The version: deploy/VERSION when present (deploy.sh writes it into the commit it pushes, so the
# version travels with the image and stays right after a rollback), else TRAMP_VERSION from the
# environment (a local `docker build --build-arg TRAMP_VERSION=<sha>`), else "unset".
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ -s "$HERE/VERSION" ]; then
  TRAMP_VERSION="$(head -n 1 "$HERE/VERSION")"
fi
export TRAMP_VERSION="${TRAMP_VERSION:-unset}"
exec node --import tsx src/main.ts
