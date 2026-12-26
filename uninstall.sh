#!/bin/sh
set -eu

PURGE=false
ARG1="${1:-}"
case "$#:$ARG1" in
  0:) ;;
  1:--purge) PURGE=true ;;
  1:--help|1:-h)
    echo "Usage: sh uninstall.sh [--purge]"
    echo "By default, settings and data are kept for reinstallation."
    echo "--purge also deletes saved login credentials, settings, cache, certificates, and logs."
    exit 0
    ;;
  *) echo "Usage: sh uninstall.sh [--purge]" >&2; exit 1 ;;
esac

case "${HOME:-}" in
  /*)
    [ "$HOME" != / ] || { echo "Error: HOME must be an absolute user home directory." >&2; exit 1; }
    case "$HOME" in
      *..*|*/./*|*/.) echo "Error: HOME must not contain relative path segments." >&2; exit 1 ;;
    esac
    ;;
  *) echo "Error: HOME must be an absolute user home directory." >&2; exit 1 ;;
esac

DECKY_DIR="$HOME/homebrew"
INSTALL_DIR="$DECKY_DIR/plugins/Deckify"
CACHE_DIR="$HOME/.cache/deckify"
LIBRESPOT_BIN="$INSTALL_DIR/bin/librespot"

if [ ! -e "$INSTALL_DIR" ] && [ ! -L "$INSTALL_DIR" ] && [ "$PURGE" = false ]; then
  echo "Deckify is not installed."
  echo "Use --purge to remove any remaining settings and data."
  exit 0
fi

# Verify Deckify marker before any destructive removal when the install dir exists.
HAS_INSTALL_DIR=false
if [ -e "$INSTALL_DIR" ] || [ -L "$INSTALL_DIR" ]; then
  if [ -L "$INSTALL_DIR" ] || [ ! -d "$INSTALL_DIR" ]; then
    echo "Error: refusing to remove $INSTALL_DIR (not a regular directory)." >&2
    exit 1
  fi
  MARKER="$INSTALL_DIR/plugin.json"
  if [ -L "$MARKER" ] || [ ! -f "$MARKER" ] || ! grep -Eq '"name"[[:space:]]*:[[:space:]]*"Deckify"' "$MARKER"; then
    echo "Error: refusing to remove $INSTALL_DIR (missing Deckify plugin.json marker)." >&2
    exit 1
  fi
  HAS_INSTALL_DIR=true
fi

if [ "$PURGE" = false ] && [ -t 0 ]; then
  printf "Also remove saved settings, login tokens, and database? [y/N] "
  read -r REPLY || REPLY=""
  case "$REPLY" in
    [yY]|[yY][eE][sS]) PURGE=true ;;
  esac
fi

echo "Stopping Decky plugin loader..."
sudo systemctl stop plugin_loader
trap 'sudo systemctl start plugin_loader' 0
trap 'exit 1' HUP INT TERM

# Stop any orphaned Deckify librespot process before removing files.
LIBRESPOT_RE="^$(printf '%s' "$LIBRESPOT_BIN" | sed 's/[][\\.^$*+?(){}|]/\\&/g')( |$)"
if pgrep -f "$LIBRESPOT_RE" >/dev/null 2>&1; then
  echo "Stopping orphaned Deckify librespot process..."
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

if [ "$HAS_INSTALL_DIR" = true ]; then
  sudo rm -rf -- "$INSTALL_DIR" "$CACHE_DIR"
else
  sudo rm -rf -- "$CACHE_DIR"
fi

if [ "$PURGE" = true ]; then
  sudo rm -rf -- \
    "$DECKY_DIR/settings/Deckify" \
    "$DECKY_DIR/data/Deckify" \
    "$DECKY_DIR/logs/Deckify" \
    "$DECKY_DIR/settings/deckify.json" \
    "$DECKY_DIR/deckify" \
    "$HOME/.config/deckify" \
    "$HOME/.local/share/deckify"
  echo "Deckify settings, login credentials, cache, certificates, and logs removed."
else
  echo "Settings and data kept. Use --purge to remove them as well."
fi

echo "Starting Decky plugin loader..."
sudo systemctl start plugin_loader
trap - 0 HUP INT TERM

echo "Deckify uninstalled successfully."
