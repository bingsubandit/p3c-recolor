#!/usr/bin/env bash
# Idempotent: install Bambu Studio (Flathub build) and a headless wrapper. Needs root.
# Usage: tools/install_bambu_studio.sh   then   bambu-studio-cli --slice 0 --outputdir OUT FILE.3mf
# Why direct bwrap: `flatpak run` fails in this container ("error: Could not connect: No such
# file or directory", no D-Bus session helper), so the app tree and runtime are bound by hand.
set -euo pipefail
APP=com.bambulab.BambuStudio
WRAP=/usr/local/bin/bambu-studio-cli

if ! command -v flatpak >/dev/null; then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq flatpak xvfb bubblewrap
fi
flatpak remote-add --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak info "$APP" >/dev/null 2>&1 || flatpak install -y --noninteractive flathub "$APP"

F=/var/lib/flatpak
A=$F/app/$APP/x86_64/stable/active/files
RT=$(flatpak info "$APP" | sed -n 's/^ *Runtime: *org.gnome.Platform\/x86_64\///p')
R=$F/runtime/org.gnome.Platform/x86_64/$RT/active/files
[ -d "$A" ] && [ -d "$R" ] || {
  echo "app or runtime tree not found: $A $R" >&2
  exit 1
}

cat >"$WRAP" <<WRAPEOF
#!/bin/bash
# Headless Bambu Studio: runs the CLI under Xvfb inside a bwrap of the Flathub app + GNOME runtime.
# Settings dir defaults to a throwaway one; pass your own --datadir to override.
D=\${BAMBU_DATADIR:-/tmp/bambu-datadir}; mkdir -p "\$D"
exec xvfb-run -a bwrap --ro-bind $R /usr --symlink usr/lib /lib --symlink usr/lib64 /lib64 \\
  --symlink usr/bin /bin --symlink usr/sbin /sbin --ro-bind $R/etc /etc --ro-bind $A /app \\
  --dev-bind /dev /dev --proc /proc --bind /tmp /tmp --bind /root /root \\
  --ro-bind /tmp/.X11-unix /tmp/.X11-unix --setenv LC_ALL C.UTF-8 --setenv LD_LIBRARY_PATH /app/lib \\
  --chdir "\$PWD" /app/bin/bambu-studio --datadir "\$D" "\$@"
WRAPEOF
chmod +x "$WRAP"
bambu-studio-cli --help 2>&1 | head -1
