#!/usr/bin/env bash
# Builds the application images ON THIS SERVER, for deploys without a registry (repository variable
# BUILD_ON_SERVER=true; .env has REGISTRY=local.invalid and IMAGE_NAMESPACE=dcarjt). For a new commit,
# the deploy workflow uploads its EDEALER_RECORD/ and RTO-Super-Admin/ to $DEPLOY_ROOT/build first:
#
#   $DEPLOY_ROOT/releases/<tag>/scripts/build-images.sh <tag> [--source <dir>] [--force]
#
# The images get exactly the names compose.yaml uses ($REGISTRY/$IMAGE_NAMESPACE/{api,api-migrate,
# frontend}:<tag>); `deploy.sh <tag> --no-pull` then starts them. Only what is missing is built, plus
# the web app when it was built for another API address (API_DOMAIN in .env changed); --force builds
# all three. The web app calls https://$API_DOMAIN/api/v1. Output: $STATE_DIR/builds/<time>-<tag>.log.
LOG_TAG=build
# shellcheck source=deploy/scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

tag="${1:-}"
[[ "$tag" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || die "usage: build-images.sh <tag> [--source <dir>] [--force]"
shift
SOURCE="$DEPLOY_ROOT/build"
FORCE=false
while (($#)); do
  case "$1" in
    --source) SOURCE="${2:?}"; shift ;;
    --force) FORCE=true ;;
    *) die "unknown option $1" ;;
  esac
  shift
done
require_cmd docker

prefix="$(env_require "$SHARED_DIR/.env" REGISTRY)/$(env_require "$SHARED_DIR/.env" IMAGE_NAMESPACE)"
api_url="https://$(env_require "$SHARED_DIR/.env" API_DOMAIN)/api/v1"

if [[ "$FORCE" == true ]]; then
  todo=(api migrate frontend)
else
  missing="$(services_missing_images "$tag" api migrate frontend)"
  todo=()
  for service in api migrate frontend; do
    if grep -qx "$service" <<<"$missing"; then todo+=("$service"); fi
  done
  if [[ " ${todo[*]} " != *" frontend "* ]]; then
    built_for="$(docker image inspect -f '{{index .Config.Labels "dcarjt.api-base-url"}}' "$prefix/frontend:$tag" 2>/dev/null || true)"
    if [[ "$built_for" != "$api_url" ]]; then
      log "the web app of $tag was built for ${built_for:-an unknown API address}; rebuilding it for $api_url"
      todo+=(frontend)
    fi
  fi
  if ((${#todo[@]} == 0)); then
    log "the images for $tag are already on this server; nothing to build"
    exit 0
  fi
fi

[[ -f "$SOURCE/EDEALER_RECORD/Dockerfile" && -f "$SOURCE/RTO-Super-Admin/Dockerfile" ]] ||
  die "$SOURCE does not hold EDEALER_RECORD/ and RTO-Super-Admin/ (the deploy workflow uploads them)"
# The workflow records which commit it uploaded: never build one commit's code under another's tag.
if [[ -f "$SOURCE/REVISION" ]]; then
  revision="$(tr -d '[:space:]' <"$SOURCE/REVISION")"
  [[ "$revision" == "$tag" ]] || die "$SOURCE holds the sources of ${revision:-an unknown commit}, not $tag"
fi

# Build cache unused for two weeks goes first. Then the build must leave room for the live database
# and uploads (same disk): a full disk would take the running site down, not just this build.
docker builder prune -f --filter until=336h >/dev/null 2>&1 || true
docker_root="$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || true)"
for dir in "${docker_root:-/var/lib/docker}" "$DEPLOY_ROOT"; do
  free_kb="$(df -Pk "$dir" | awk 'NR==2 {print $4}')"
  ((free_kb > 6 * 1024 * 1024)) || die "less than 6 GB free on $dir; nothing was built (free space first: docker system df, docker builder prune)"
done

mkdir -p "$STATE_DIR/builds"
find "$STATE_DIR/builds" -name '*.log' -mtime +30 -delete 2>/dev/null || true
build_log="$STATE_DIR/builds/$(date -u +%Y%m%dT%H%M%SZ)-${tag:0:12}.log"
# image context [docker build options…]
build() {
  local image="$1" context="$2"
  shift 2
  log "building $image"
  if ! docker buildx build --load --provenance=false --label "org.opencontainers.image.revision=$tag" \
    -t "$image" "$@" "$context" >>"$build_log" 2>&1; then
    # Compiler and npm output only: the build context holds no secrets (.dockerignore).
    tail -n 40 "$build_log" >&2
    die "building $image failed (full log: $build_log)"
  fi
}
for service in "${todo[@]}"; do
  case "$service" in
    api) build "$prefix/api:$tag" "$SOURCE/EDEALER_RECORD" --target runtime ;;
    migrate) build "$prefix/api-migrate:$tag" "$SOURCE/EDEALER_RECORD" --target migrate ;;
    frontend)
      build "$prefix/frontend:$tag" "$SOURCE/RTO-Super-Admin" \
        --build-arg "VITE_API_BASE_URL=$api_url" --label "dcarjt.api-base-url=$api_url"
      ;;
  esac
done
log "built ${todo[*]} for $tag (log: $build_log)"
