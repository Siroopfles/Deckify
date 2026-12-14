#!/bin/sh
set -e

REPO="Siroopfles/Deckify"
CURRENT_USER="${USER:-$(id -u -n 2>/dev/null || whoami)}"
CURRENT_GROUP="$(id -g -n 2>/dev/null || echo "$CURRENT_USER")"
PLUGIN_DIR="$HOME/homebrew/plugins"
INSTALL_DIR="$PLUGIN_DIR/Deckify"

# Check Decky Loader
if [ ! -d "$PLUGIN_DIR" ]; then
  echo "Error: Decky Loader not found ($PLUGIN_DIR does not exist)"
  echo "Install Decky Loader first: https://decky.xyz"
  exit 1
fi

# Get latest release download URL
echo "Fetching latest release..."
DOWNLOAD_URL=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" \
  | grep -o '"browser_download_url":\s*"[^"]*Deckify\.tar\.gz"' \
  | head -1 \
  | sed 's/"browser_download_url":\s*"//;s/"$//')

if [ -z "$DOWNLOAD_URL" ]; then
  echo "Error: could not find Deckify.tar.gz in latest release"
  exit 1
fi

# Download to temp dir and verify checksums before stopping services or extracting
TMPDIR=$(mktemp -d)
STAGE_DIR=""
PLUGIN_LOADER_STOPPED=0
cleanup() {
  rm -rf "$TMPDIR"
  if [ -n "$STAGE_DIR" ]; then
    sudo rm -rf "$STAGE_DIR" 2>/dev/null || rm -rf "$STAGE_DIR" 2>/dev/null || true
  fi
  if [ "$PLUGIN_LOADER_STOPPED" -eq 1 ]; then
    echo "Ensuring plugin_loader is running..."
    sudo systemctl restart plugin_loader 2>/dev/null || sudo systemctl start plugin_loader 2>/dev/null || true
  fi
}
trap cleanup EXIT
CHECKSUMS_URL="${DOWNLOAD_URL%/*}/SHA256SUMS.txt"
echo "Downloading $DOWNLOAD_URL ..."
curl -fSL -o "$TMPDIR/Deckify.tar.gz" "$DOWNLOAD_URL"
echo "Downloading $CHECKSUMS_URL ..."
if ! curl -fSL -o "$TMPDIR/SHA256SUMS.txt" "$CHECKSUMS_URL"; then
  echo "Error: failed to download SHA256SUMS.txt — aborting installation"
  exit 1
fi
if ! grep -q "Deckify\.tar\.gz" "$TMPDIR/SHA256SUMS.txt"; then
  echo "Error: SHA256SUMS.txt does not contain an entry for Deckify.tar.gz — aborting"
  exit 1
fi
echo "Verifying SHA-256 checksum..."
if ! (cd "$TMPDIR" && sha256sum -c --ignore-missing SHA256SUMS.txt); then
  echo "Error: SHA-256 checksum verification failed — aborting before modifying installation"
  exit 1
fi

# Stage extraction into a temporary sibling directory and validate payload before replacing $INSTALL_DIR
STAGE_DIR=$(mktemp -d "$PLUGIN_DIR/.Deckify-stage.XXXXXX")
echo "Staging archive extraction..."
sudo tar -xzf "$TMPDIR/Deckify.tar.gz" -C "$STAGE_DIR"
if [ ! -d "$STAGE_DIR/Deckify" ] || [ ! -f "$STAGE_DIR/Deckify/plugin.json" ]; then
  echo "Error: staged archive does not contain expected Deckify payload — aborting before modifying installation"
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
if pgrep -f "$INSTALL_DIR/bin/librespot" >/dev/null 2>&1; then
  sudo pkill -TERM -f "$INSTALL_DIR/bin/librespot" 2>/dev/null || true
  i=0
  while [ "$i" -lt 10 ] && pgrep -f "$INSTALL_DIR/bin/librespot" >/dev/null 2>&1; do
    sleep 0.2
    i=$((i + 1))
  done
  if pgrep -f "$INSTALL_DIR/bin/librespot" >/dev/null 2>&1; then
    sudo pkill -KILL -f "$INSTALL_DIR/bin/librespot" 2>/dev/null || true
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
