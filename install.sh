#!/bin/sh
# Deckify installer (D-09): defaults to the latest GitHub Release tag and
# verifies the mandatory SHA-256 checksum before installing. Never downloads
# the mutable main branch. Developers may pin a specific release with
#   install.sh --ref <release-tag> [--sha256 <expected-sha256>]
# A --ref without published release assets (e.g. a bare commit) fails closed:
# there is no verified Deckify.tar.gz/SHA256SUMS.txt to install from it.
set -eu

REF=""
EXPECTED_SHA256=""
while [ $# -gt 0 ]; do
  case "$1" in
    --ref)
      [ $# -ge 2 ] || { echo "Error: --ref requires a value" >&2; exit 1; }
      REF="$2"; shift 2 ;;
    --ref=*)
      REF="${1#--ref=}"; shift ;;
    --sha256)
      [ $# -ge 2 ] || { echo "Error: --sha256 requires a value" >&2; exit 1; }
      EXPECTED_SHA256="$2"; shift 2 ;;
    --sha256=*)
      EXPECTED_SHA256="${1#--sha256=}"; shift ;;
    -h|--help)
      echo "Usage: install.sh [--ref <release-tag>] [--sha256 <expected-sha256>]"
      exit 0 ;;
    *)
      echo "Error: unknown argument: $1" >&2; exit 1 ;;
  esac
done
# Ref is interpolated into the GitHub API URL: restrict to a safe charset
# (no leading '-', '/', whitespace or shell/URL metacharacters).
case "$REF" in
  "" ) ;;
  -*|*/*|*..*|*[!A-Za-z0-9._+-]*)
    echo "Error: invalid --ref: '$REF'" >&2; exit 1 ;;
esac
case "$EXPECTED_SHA256" in
  "" ) ;;
  *[!0-9a-f]*)
    echo "Error: --sha256 must be 64 lowercase hex characters" >&2; exit 1 ;;
esac
if [ -n "$EXPECTED_SHA256" ] && [ "${#EXPECTED_SHA256}" -ne 64 ]; then
  echo "Error: --sha256 must be 64 lowercase hex characters" >&2; exit 1
fi

case "${HOME:-}" in
  /*) [ "$HOME" != / ] || { echo "Error: HOME must be a user home directory" >&2; exit 1; } ;;
  *) echo "Error: HOME must be an absolute user home directory" >&2; exit 1 ;;
esac

REPO="Siroopfles/Deckify"
PLUGIN_DIR="$HOME/homebrew/plugins"
INSTALL_DIR="$PLUGIN_DIR/Deckify"

# Check Decky Loader
if [ ! -d "$PLUGIN_DIR" ]; then
  echo "Error: Decky Loader not found ($PLUGIN_DIR does not exist)"
  echo "Install Decky Loader first: https://decky.xyz"
  exit 1
fi

# Resolve the release to install: latest release tag by default, or the
# explicit --ref release tag. No mutable branch is ever fetched (D-09).
if [ -n "$REF" ]; then
  RELEASE_API="https://api.github.com/repos/$REPO/releases/tags/$REF"
  echo "Fetching release $REF..."
else
  RELEASE_API="https://api.github.com/repos/$REPO/releases/latest"
  echo "Fetching latest release..."
fi
DOWNLOAD_URL=$(curl --proto '=https' -fsSL "$RELEASE_API" \
  | grep -o '"browser_download_url":\s*"[^"]*Deckify\.tar\.gz"' \
  | head -1 \
  | sed 's/"browser_download_url":\s*"//;s/"$//')

if [ -z "$DOWNLOAD_URL" ]; then
  echo "Error: could not find Deckify.tar.gz in ${REF:-latest} release (a --ref must be a published release tag)"
  exit 1
fi
# Only accept release assets from this repository over HTTPS.
case "$DOWNLOAD_URL" in
  "https://github.com/$REPO/releases/download/"*/Deckify.tar.gz) ;;
  *)
    echo "Error: unexpected download URL: $DOWNLOAD_URL" >&2
    exit 1 ;;
esac

# Download to temp dir and verify checksums before stopping services or extracting
TMPDIR=$(mktemp -d)
STAGE_DIR=""
PLUGIN_LOADER_STOPPED=0
cleanup() {
  if [ -n "${TMPDIR:-}" ]; then
    rm -rf "$TMPDIR"
  fi
  if [ -n "${STAGE_DIR:-}" ]; then
    sudo rm -rf "$STAGE_DIR" 2>/dev/null || rm -rf "$STAGE_DIR" 2>/dev/null || true
  fi
  if [ "${PLUGIN_LOADER_STOPPED:-0}" -eq 1 ]; then
    echo "Ensuring plugin_loader is running..."
    sudo systemctl restart plugin_loader 2>/dev/null || sudo systemctl start plugin_loader 2>/dev/null || true
  fi
}
trap cleanup EXIT
CHECKSUMS_URL="${DOWNLOAD_URL%/*}/SHA256SUMS.txt"
echo "Downloading $DOWNLOAD_URL ..."
curl --proto '=https' -fSL -o "$TMPDIR/Deckify.tar.gz" "$DOWNLOAD_URL"
echo "Downloading $CHECKSUMS_URL ..."
if ! curl --proto '=https' -fSL -o "$TMPDIR/SHA256SUMS.txt" "$CHECKSUMS_URL"; then
  echo "Error: failed to download SHA256SUMS.txt — aborting installation"
  exit 1
fi
# Exact entry for Deckify.tar.gz (not a substring/prefix match elsewhere).
CHECKSUM=$(awk '$2 == "Deckify.tar.gz" { print $1; exit }' "$TMPDIR/SHA256SUMS.txt")
case "$CHECKSUM" in
  ""|*[!0-9a-f]*)
    echo "Error: SHA256SUMS.txt has no valid SHA-256 entry for Deckify.tar.gz — aborting"
    exit 1 ;;
esac
if [ "${#CHECKSUM}" -ne 64 ]; then
  echo "Error: SHA256SUMS.txt has no valid SHA-256 entry for Deckify.tar.gz — aborting"
  exit 1
fi
if [ -n "$EXPECTED_SHA256" ] && [ "$EXPECTED_SHA256" != "$CHECKSUM" ]; then
  echo "Error: --sha256 does not match the release SHA256SUMS.txt entry — aborting"
  exit 1
fi
echo "Verifying SHA-256 checksum..."
if ! (cd "$TMPDIR" && printf '%s  %s\n' "$CHECKSUM" "Deckify.tar.gz" | sha256sum -c -); then
  echo "Error: SHA-256 checksum verification failed — aborting before modifying installation"
  exit 1
fi
# Reject absolute, parent-traversing, symlink, hardlink, and special archive entries before extraction.
TAR_LIST=$(tar -tzf "$TMPDIR/Deckify.tar.gz")
if printf '%s\n' "$TAR_LIST" | grep -Eq '^/|(^|/)\.\.(/|$)'; then
  echo "Error: archive contains unsafe paths — aborting" >&2
  exit 1
fi
TAR_VERBOSE=$(tar -tvzf "$TMPDIR/Deckify.tar.gz")
if printf '%s\n' "$TAR_VERBOSE" | grep -Eq '^[lhbcps]'; then
  echo "Error: archive contains unsafe link or special entries — aborting" >&2
  exit 1
fi

# Stage extraction into a temporary sibling directory and re-check payload (mitigates TOCTOU
# between listing check and extraction) before replacing $INSTALL_DIR.
STAGE_DIR=$(mktemp -d "$PLUGIN_DIR/.Deckify-stage.XXXXXX")
echo "Staging archive extraction..."
sudo tar -xzf "$TMPDIR/Deckify.tar.gz" -C "$STAGE_DIR"
if [ -L "$STAGE_DIR/Deckify" ] || [ ! -d "$STAGE_DIR/Deckify" ] || [ -L "$STAGE_DIR/Deckify/plugin.json" ] || [ ! -f "$STAGE_DIR/Deckify/plugin.json" ]; then
  echo "Error: staged archive does not contain expected Deckify payload — aborting before modifying installation" >&2
  exit 1
fi
if [ -n "$(sudo find "$STAGE_DIR" \( -type l -o -type b -o -type c -o -type p \) 2>/dev/null | head -n 1)" ]; then
  echo "Error: staged archive contains unsafe link or special file — aborting before modifying installation" >&2
  exit 1
fi
if [ -n "$(sudo find "$STAGE_DIR" -type f -links +1 2>/dev/null | head -n 1)" ]; then
  echo "Error: staged archive contains hardlink — aborting before modifying installation" >&2
  exit 1
fi
sudo chown -R root:root "$STAGE_DIR/Deckify"
if [ -f "$STAGE_DIR/Deckify/bin/librespot" ]; then
  sudo chmod +x "$STAGE_DIR/Deckify/bin/librespot"
fi

# Stop services and Deckify's own librespot process before swapping directories
echo "Stopping plugin_loader and Deckify librespot..."
PLUGIN_LOADER_STOPPED=1
sudo systemctl stop plugin_loader 2>/dev/null || true
LIBRESPOT_RE="^$(printf '%s' "$INSTALL_DIR/bin/librespot" | sed 's/[][\\.^$*+?(){}|]/\\&/g')( |$)"
if pgrep -f "$LIBRESPOT_RE" >/dev/null 2>&1; then
  sudo pkill -TERM -f "$LIBRESPOT_RE" 2>/dev/null || true
  i=0
  while [ "$i" -lt 10 ] && pgrep -f "$LIBRESPOT_RE" >/dev/null 2>&1; do
    sleep 0.2
    i=$((i + 1))
  done
  if pgrep -f "$LIBRESPOT_RE" >/dev/null 2>&1; then
    sudo pkill -KILL -f "$LIBRESPOT_RE" 2>/dev/null || true
  fi
fi

# Atomic swap (preserve user data in ~/.config/deckify, ~/homebrew/settings/Deckify, ~/homebrew/data/Deckify)
BACKUP_DIR=""
if [ -d "$INSTALL_DIR" ]; then
  BACKUP_DIR="$PLUGIN_DIR/.Deckify-backup.$$"
  sudo mv "$INSTALL_DIR" "$BACKUP_DIR"
fi
if ! sudo mv "$STAGE_DIR/Deckify" "$INSTALL_DIR"; then
  echo "Error: failed to move staged Deckify directory into place"
  if [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ]; then
    sudo mv "$BACKUP_DIR" "$INSTALL_DIR"
  fi
  exit 1
fi
if [ -n "$BACKUP_DIR" ] && [ -d "$BACKUP_DIR" ]; then
  sudo rm -rf "$BACKUP_DIR"
fi

# Start plugin loader
echo "Restarting Decky plugin loader..."
sudo systemctl restart plugin_loader 2>/dev/null || sudo systemctl start plugin_loader 2>/dev/null || true
PLUGIN_LOADER_STOPPED=0

echo "Deckify installed successfully!"
