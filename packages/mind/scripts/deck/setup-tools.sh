#!/bin/sh
# Installs what `attest.ts` needs, outside the repository. Needs npm, uv, curl.
set -eu

tools="${MIND_TOOLS:-$HOME/.cache/mind-tools}"
omorfi_version=0.9.12
omorfi_sha256=3125fbc1ba996a645ab64338aa935d400bc25acd5c1a926fd4fe5ee4ef0b1ecf

# Voikko twice: the dictionary build we rely on, and libvoikko itself to
# check that the port reads it the same way.
mkdir -p "$tools/voikko-npm"
npm install --prefix "$tools/voikko-npm" --ignore-scripts --no-audit --no-fund \
	@yongsk0066/voikko@0.4.0 voikko@1.0.1

mkdir -p "$tools/omorfi/dl" "$tools/omorfi/models"
archive="$tools/omorfi/dl/omorfi-hfst-models-$omorfi_version.tar.xz"
[ -f "$archive" ] || curl -fL -o "$archive" \
	"https://github.com/flammie/omorfi/releases/download/v$omorfi_version/omorfi-hfst-models-$omorfi_version.tar.xz"
echo "$omorfi_sha256  $archive" | shasum -a 256 -c -
tar xJf "$archive" -C "$tools/omorfi/models"
[ -d "$tools/omorfi/venv" ] || uv venv --python 3.13 "$tools/omorfi/venv"
uv pip install --python "$tools/omorfi/venv/bin/python" pyhfst==1.4.1
