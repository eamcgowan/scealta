#!/bin/sh
# Scealta installer for Mac and Linux.
#   curl -fsSL https://github.com/REPO/releases/latest/download/install.sh | sh
#   … | sh -s -- --service     (also start Scealta automatically when the computer starts — Linux)
set -e
REPO="${SCEALTA_REPO:-YOUR-GITHUB-NAME/scealta}"   # ← set this to where Scealta is published
DEST="${SCEALTA_HOME:-$HOME/Scealta}"

say() { printf '\033[1;32m==>\033[0m %s\n' "$1"; }
die() { printf '\033[1;31mOops:\033[0m %s\n' "$1" >&2; exit 1; }

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=macos ;;
  *) die "This installer is for Mac and Linux. On Windows use install.ps1, or just download the Windows zip." ;;
esac
case "$(uname -m)" in
  x86_64|amd64) arch=x64 ;;
  arm64|aarch64) arch=arm64 ;;
  *) die "Your computer type ($(uname -m)) isn't supported by the ready-made program. Try the Docker option in the README." ;;
esac

command -v curl >/dev/null || die "Please install curl first."
command -v unzip >/dev/null || die "Please install unzip first (e.g. sudo apt install unzip)."

say "Downloading Scealta for $os ($arch)…"
tmp="$(mktemp -d)"
curl -fL --progress-bar "https://github.com/$REPO/releases/latest/download/scealta-$os-$arch.zip" -o "$tmp/scealta.zip" \
  || die "Download failed. Check your internet, or download it by hand from https://github.com/$REPO/releases"
unzip -qo "$tmp/scealta.zip" -d "$tmp"
mkdir -p "$DEST"
cp "$tmp"/Scealta/* "$DEST"/
mv "$DEST/scealta-$os-$arch" "$DEST/scealta"
chmod +x "$DEST/scealta"
rm -rf "$tmp"
[ "$os" = macos ] && xattr -d com.apple.quarantine "$DEST/scealta" 2>/dev/null || true

mkdir -p "$HOME/.local/bin"
ln -sf "$DEST/scealta" "$HOME/.local/bin/scealta"

if [ "$os" = linux ]; then
  mkdir -p "$HOME/.local/share/applications"
  cat > "$HOME/.local/share/applications/scealta.desktop" <<DESK
[Desktop Entry]
Name=Scealta
Comment=Your book club
Exec=$DEST/scealta
Terminal=true
Type=Application
Categories=Office;Education;
DESK
  if [ "$1" = "--service" ] && command -v systemctl >/dev/null; then
    mkdir -p "$HOME/.config/systemd/user"
    cat > "$HOME/.config/systemd/user/scealta.service" <<UNIT
[Unit]
Description=Scealta book club
After=network-online.target

[Service]
ExecStart=$DEST/scealta --no-open
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
    systemctl --user daemon-reload
    systemctl --user enable --now scealta
    loginctl enable-linger "$(id -un)" 2>/dev/null || true
    say "Scealta now starts by itself. Open http://localhost:8080"
    exit 0
  fi
fi

say "Installed to $DEST"
say "Starting Scealta — your browser will open in a moment. (Next time, just type: scealta)"
exec "$DEST/scealta"
