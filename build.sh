#!/usr/bin/env bash
# ORCUS cross-platform release builder.
#
# The default mode builds one target and embeds the already-exported frontend.
# `./build.sh --release` builds and packages all supported desktop/server targets.
#
# Environment variables:
#   ORCUS_TARGET_OS=linux             One target OS in single-target mode.
#   ORCUS_TARGET_ARCH=amd64           One target arch in single-target mode.
#   ORCUS_TARGETS=linux/amd64,...     Comma-separated targets for multi-target mode.
#   ORCUS_BUILD_VERSION=vX.Y.Z        Version embedded in the binary and archive name.
#   ORCUS_OUTPUT=/path/to/orcus       Explicit binary path in single-target mode.
#   ORCUS_OUTPUT_DIR=dist             Directory for default binary paths.
#   ORCUS_PACKAGE=1                   Create a zip archive for each target.
#   ORCUS_PACKAGE_DIR=dist            Directory for release archives.
#   ORCUS_COMPRESS=off                UPX mode: off, auto, or required.
#   ORCUS_UPX_ARGS="--best --lzma"    Arguments passed to UPX.
#   ORCUS_SKIP_FRONTEND=1             Reuse server/webui/dist (for CI artifact builds).
#   ORCUS_SKIP_NPM_CI=1               Skip npm ci while rebuilding the frontend.
#   ORCUS_GOSUMDB=sum.golang.org      Go checksum database.
set -euo pipefail

cd "$(cd "$(dirname "$0")" && pwd)"

info() { printf '\033[36m[*]\033[0m %s\n' "$*"; }
ok() { printf '\033[32m[+]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[!]\033[0m %s\n' "$*" >&2; }
die() { printf '\033[31m[x]\033[0m %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage:
  ./build.sh                         Build for the current OS and architecture
  ./build.sh --target linux/amd64   Build one specific target
  ./build.sh --release               Build and package all supported targets

Options:
  --release              Build the amd64/arm64 targets for Linux, macOS, and Windows, and generate zips
  --target OS/ARCH       Set a single target, e.g. windows/amd64
  --upx                  Force UPX compression of the binary (may affect compatibility on some Linux environments)
  --no-compress          No UPX; use only Go linker trimming and zip compression
  --help                 Show this help

The multi-target list can be overridden via ORCUS_TARGETS, e.g.:
  ORCUS_TARGETS=linux/amd64,windows/amd64 ./build.sh --release
EOF
}

RELEASE_TARGETS_DEFAULT="linux/amd64,linux/arm64,darwin/amd64,darwin/arm64,windows/amd64"
ORCUS_RELEASE="${ORCUS_RELEASE:-0}"
ORCUS_COMPRESS="${ORCUS_COMPRESS:-off}"
ORCUS_PACKAGE="${ORCUS_PACKAGE:-0}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --release)
      ORCUS_RELEASE=1
      ORCUS_PACKAGE=1
      shift
      ;;
    --target)
      [ "$#" -ge 2 ] || die "--target requires an OS/ARCH argument"
      target_arg="$2"
      case "$target_arg" in
        */*)
          ORCUS_TARGET_OS="${target_arg%%/*}"
          ORCUS_TARGET_ARCH="${target_arg##*/}"
          ORCUS_TARGETS="$target_arg"
          ;;
        *) die "target must be OS/ARCH, e.g. linux/amd64" ;;
      esac
      shift 2
      ;;
    --no-compress)
      ORCUS_COMPRESS=0
      shift
      ;;
    --upx)
      ORCUS_COMPRESS=required
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *) die "unknown argument: $1 (use --help for usage)" ;;
  esac
done

command -v go >/dev/null 2>&1 || die "Go not detected (the project requires Go 1.26 or newer)"

ORCUS_GOSUMDB="${ORCUS_GOSUMDB:-sum.golang.org}"
if [ -z "${ORCUS_BUILD_VERSION:-}" ]; then
  if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    ORCUS_BUILD_VERSION="$(git describe --tags --always --dirty)"
  else
    ORCUS_BUILD_VERSION="dev"
  fi
fi
# Release tags are commonly passed with a v prefix; keep the binary version consistent.
ORCUS_BUILD_VERSION="${ORCUS_BUILD_VERSION#v}"
# Source revision, shown by /health and the UI next to the version. Docker builds
# pass it explicitly because the build context has no .git; a local build derives
# it from the checkout.
ORCUS_REVISION="${ORCUS_REVISION:-}"
if [ -z "$ORCUS_REVISION" ] && command -v git >/dev/null 2>&1 \
   && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  ORCUS_REVISION="$(git rev-parse HEAD 2>/dev/null || true)"
fi
ORCUS_OUTPUT_DIR="${ORCUS_OUTPUT_DIR:-dist}"
ORCUS_PACKAGE_DIR="${ORCUS_PACKAGE_DIR:-$ORCUS_OUTPUT_DIR}"
ORCUS_UPX_ARGS="${ORCUS_UPX_ARGS:---best --lzma}"

if [ "${ORCUS_RELEASE}" = "1" ]; then
  ORCUS_TARGETS="${ORCUS_TARGETS:-$RELEASE_TARGETS_DEFAULT}"
else
  ORCUS_TARGET_OS="${ORCUS_TARGET_OS:-$(GOSUMDB="$ORCUS_GOSUMDB" go env GOOS)}"
  ORCUS_TARGET_ARCH="${ORCUS_TARGET_ARCH:-$(GOSUMDB="$ORCUS_GOSUMDB" go env GOARCH)}"
  ORCUS_TARGETS="${ORCUS_TARGETS:-${ORCUS_TARGET_OS}/${ORCUS_TARGET_ARCH}}"
fi

if [ "${ORCUS_SKIP_FRONTEND:-0}" = "1" ]; then
  [ -d server/webui/dist ] || die "ORCUS_SKIP_FRONTEND=1 but server/webui/dist does not exist"
else
  command -v npm >/dev/null 2>&1 || die "npm not detected (building the frontend static assets requires Node.js/npm)"
  # Next.js 16 requires Node >= 20.9; CI and the Dockerfile use Node 22.
  node_ver="$(node --version 2>/dev/null | sed 's/^v//')"
  node_major="${node_ver%%.*}"; node_rest="${node_ver#*.}"; node_minor="${node_rest%%.*}"
  if [ -z "$node_major" ] || [ "$node_major" -lt 20 ] || { [ "$node_major" -eq 20 ] && [ "${node_minor:-0}" -lt 9 ]; }; then
    die "Node.js >= 20.9 is required to build the frontend (found ${node_ver:-none}); Node 22 LTS recommended. Install via nvm/fnm/NodeSource, or set ORCUS_SKIP_FRONTEND=1 to reuse server/webui/dist."
  fi
  command -v rsync >/dev/null 2>&1 || die "rsync not detected"
  info "Building frontend static assets"
  if [ "${ORCUS_SKIP_NPM_CI:-0}" != "1" ]; then
    (cd web && npm ci --ignore-scripts)
  fi
  (cd web && npm run build:static)
  info "Syncing frontend assets to server/webui/dist"
  mkdir -p server/webui/dist
  rsync -a --delete web/out/ server/webui/dist/
fi

compress_binary() {
  binary="$1"
  goos="$2"
  case "$ORCUS_COMPRESS" in
    0|off|false|none)
      info "Skipping UPX: $binary"
      return 0
      ;;
    auto|required|true|1) ;;
    *) die "ORCUS_COMPRESS must be off, auto, or required" ;;
  esac

  if ! command -v upx >/dev/null 2>&1; then
    if [ "$ORCUS_COMPRESS" = "required" ]; then
      die "ORCUS_COMPRESS=required but upx was not detected"
    fi
    warn "upx not detected; keeping the linker-compressed result: $binary"
    return 0
  fi

  before=$(wc -c < "$binary" | tr -d ' ')
  upx_args="$ORCUS_UPX_ARGS"
  [ "$goos" = "darwin" ] && upx_args="$upx_args --force-macos"
  # shellcheck disable=SC2086
  if ! upx $upx_args -- "$binary"; then
    if [ "$ORCUS_COMPRESS" = "required" ]; then
      die "UPX compression failed: $binary"
    fi
    warn "UPX does not support this target format; keeping the uncompressed binary: $binary"
    return 0
  fi
  after=$(wc -c < "$binary" | tr -d ' ')
  ok "UPX compression done: $binary (${before} -> ${after} bytes)"
}

package_binary() {
  binary="$1"
  goos="$2"
  goarch="$3"
  package_name="orcus-${ORCUS_BUILD_VERSION}-${goos}-${goarch}"
  package_root="${ORCUS_PACKAGE_DIR}/${package_name}"
  archive="${ORCUS_PACKAGE_DIR}/${package_name}.zip"

  command -v zip >/dev/null 2>&1 || die "packaging requires zip"
  rm -rf "$package_root" "$archive"
  mkdir -p "$package_root"
  # ORCUS_OUTPUT controls the build path, but the launchers use a fixed name.
  local packaged_binary=orcus
  if [ "$goos" = windows ]; then packaged_binary=orcus.exe; fi
  cp "$binary" "$package_root/$packaged_binary"
  # The guardian start script is the official entry point: the page's one-click
  # update relies on it to relaunch the process after it exits; running the orcus
  # binary directly means it never comes back up after an update. Ship only the one
  # matching the target OS.
  if [ "$goos" = "windows" ]; then
    cp start.bat "$package_root/"
  else
    cp start.sh "$package_root/"
    chmod +x "$package_root/start.sh"
  fi
  cp -R skills "$package_root/"
  cp -R wordlists "$package_root/"
  rm -rf "$package_root/wordlists/seclists" "$package_root/wordlists/upstream" "$package_root/wordlists/.cache"
  cp config.example.json "$package_root/"
  if [ -f README.md ]; then cp README.md "$package_root/"; fi
  (cd "$ORCUS_PACKAGE_DIR" && zip -q -r -9 "$(basename "$archive")" "$(basename "$package_root")")
  rm -rf "$package_root"
  ok "Release archive: $archive"
}

build_target() {
  target="$1"
  case "$target" in
    */*) ;;
    *) die "invalid target: $target (must be OS/ARCH)" ;;
  esac
  goos="${target%%/*}"
  goarch="${target##*/}"
  case "$goos" in
    linux|darwin|windows) ;;
    *) die "unsupported OS: $goos (supported: linux, darwin, windows)" ;;
  esac

  binary_name="orcus"
  [ "$goos" = "windows" ] && binary_name="orcus.exe"
  if [ -n "${ORCUS_OUTPUT:-}" ] && [ "$ORCUS_RELEASE" != "1" ]; then
    output="$ORCUS_OUTPUT"
  else
    output="${ORCUS_OUTPUT_DIR}/orcus-${goos}-${goarch}/${binary_name}"
  fi
  mkdir -p "$(dirname "$output")"

  info "Compiling ${goos}/${goarch}, version ${ORCUS_BUILD_VERSION}${ORCUS_REVISION:+ (${ORCUS_REVISION:0:12})}"
  LDFLAGS="-s -w -buildid= -X main.version=${ORCUS_BUILD_VERSION}"
  [ -n "${ORCUS_REVISION:-}" ] && LDFLAGS="${LDFLAGS} -X main.revision=${ORCUS_REVISION}"
  GOSUMDB="$ORCUS_GOSUMDB" \
  CGO_ENABLED=0 \
  GOOS="$goos" \
  GOARCH="$goarch" \
  go build \
    -tags embedui \
    -trimpath \
    -ldflags "${LDFLAGS}" \
    -o "$output" \
    ./cmd/orcus

  compress_binary "$output" "$goos"
  if command -v file >/dev/null 2>&1; then file "$output"; fi
  if [ "$ORCUS_PACKAGE" = "1" ]; then package_binary "$output" "$goos" "$goarch"; fi
  ok "Build complete: $output"
}

write_checksums() {
  [ "$ORCUS_PACKAGE" = "1" ] || return 0
  checksum_file="$ORCUS_PACKAGE_DIR/SHA256SUMS"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$ORCUS_PACKAGE_DIR" && for archive in *.zip; do sha256sum "$archive"; done > "$(basename "$checksum_file")")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "$ORCUS_PACKAGE_DIR" && for archive in *.zip; do shasum -a 256 "$archive"; done > "$(basename "$checksum_file")")
  else
    warn "Neither sha256sum nor shasum detected; skipping SHA256SUMS"
    return 0
  fi
  ok "Checksum file: $checksum_file"
}

mkdir -p "$ORCUS_OUTPUT_DIR"
if [ "$ORCUS_PACKAGE" = "1" ]; then mkdir -p "$ORCUS_PACKAGE_DIR"; fi

old_ifs="$IFS"
IFS=','
read -r -a targets <<< "$ORCUS_TARGETS"
IFS="$old_ifs"
[ "${#targets[@]}" -gt 0 ] || die "ORCUS_TARGETS must not be empty"
for target in "${targets[@]}"; do
  target="${target//[[:space:]]/}"
  [ -n "$target" ] || continue
  build_target "$target"
done

if [ "$ORCUS_PACKAGE" = "1" ]; then
  write_checksums
  info "Release packages generated in: $ORCUS_PACKAGE_DIR"
fi
