#!/usr/bin/env bash
# Exercise release packaging without compiling Go or installing the frontend.
set -euo pipefail
cd "$(dirname "$0")/.."
repo="$PWD"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/bin"
cat > "$tmp/bin/go" <<'GO'
#!/usr/bin/env bash
set -euo pipefail
[ "${1:-}" = build ] || exit 90
output=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) output="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[ -n "$output" ] || exit 91
mkdir -p "$(dirname "$output")"
printf '%s\n' '#!/bin/sh' 'exit 0' > "$output"
chmod +x "$output"
GO
chmod +x "$tmp/bin/go"

run_case() (
  label="$1" goos="$2" custom_name="$3"
  fixture="$tmp/$label"
  mkdir -p "$fixture"/{skills,wordlists,server/webui/dist}
  cp "$repo/build.sh" "$repo/start.sh" "$repo/start.bat" "$repo/config.example.json" "$fixture/"
  printf 'fixture\n' > "$fixture/skills/fixture.txt"
  printf 'fixture\n' > "$fixture/wordlists/fixture.txt"
  cd "$fixture"
  export PATH="$tmp/bin:$PATH"
  export ORCUS_SKIP_FRONTEND=1 ORCUS_PACKAGE=1 ORCUS_COMPRESS=off
  export ORCUS_BUILD_VERSION=fixture ORCUS_REVISION=fixture
  export ORCUS_TARGET_OS="$goos" ORCUS_TARGET_ARCH=amd64
  export ORCUS_OUTPUT_DIR="$fixture/dist" ORCUS_PACKAGE_DIR="$fixture/packages"
  unset ORCUS_TARGETS ORCUS_OUTPUT ORCUS_RELEASE
  if [ -n "$custom_name" ]; then export ORCUS_OUTPUT="$fixture/custom output/$custom_name"; fi
  bash build.sh > build.log 2>&1 || { cat build.log >&2; return 1; }

  # The launcher, rather than the caller's output path, defines the package's
  # executable name. Check the ZIP itself, then run the Unix launcher.
  python3 - "$fixture" "$goos" <<'PY'
import pathlib
import sys
import zipfile

fixture = pathlib.Path(sys.argv[1])
goos = sys.argv[2]
name = f"orcus-fixture-{goos}-amd64"
binary = "orcus.exe" if goos == "windows" else "orcus"
launcher = "start.bat" if goos == "windows" else "start.sh"
with zipfile.ZipFile(fixture / "packages" / f"{name}.zip") as archive:
    assert f"{name}/{binary}" in archive.namelist(), f"missing launcher executable: {binary}"
    assert f"{name}/{launcher}" in archive.namelist(), f"missing launcher: {launcher}"
    archive.extractall(fixture / "unpacked")
    # ZipFile.extractall does not apply the Unix permissions stored by zip.
    for entry in archive.infolist():
        mode = (entry.external_attr >> 16) & 0o777
        if mode:
            (fixture / "unpacked" / entry.filename).chmod(mode)
PY
  if [ "$goos" != windows ]; then
    sh "$fixture/unpacked/orcus-fixture-$goos-amd64/start.sh" > launcher.log 2>&1 \
      || { cat launcher.log >&2; return 1; }
    grep -Fq '[orcus] exited normally' launcher.log
  fi
  echo "ok: $label"
)

run_case default-output linux ""
run_case custom-unix-output linux custom-panel
run_case custom-windows-output windows custom-panel.exe
