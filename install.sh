#!/bin/sh
# Installs the kova mod into Herdr and puts kova-preview (short name: kp) on the PATH.
# Run it again after every change here: Herdr reloads the mod when its files change.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
app_home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
[ -d "$app_home" ] || { echo "install: no Herdr folder at $app_home" >&2; exit 1; }

# The mods are copied, not linked: Herdr's image() doesn't follow symlinks.
# kova is the pane; kova-slots holds its picture files. Herdr's own files in the
# folders (type definitions, the caches, the pictures on show) are left alone.
for m in kova kova-slots; do
  mkdir -p "$app_home/mods/$m"
  rsync -a --delete --exclude .cache --exclude .ack --exclude '*.d.ts' --exclude jsconfig.json --exclude 's[0-9]*.png' \
    "$here/mods/$m/" "$app_home/mods/$m/"
done
echo "installed the kova and kova-slots mods in $app_home/mods"

mkdir -p "$HOME/.local/bin"
for c in kova-preview kp; do
  ln -sfn "$here/bin/kova-preview" "$HOME/.local/bin/$c"
  echo "linked $c"
done

command -v kova >/dev/null 2>&1 || [ -x /Applications/Kova.app/Contents/MacOS/kova ] ||
  echo "note: Kova itself isn't installed; the pane needs its kova command (https://github.com/KovaMD/Kova)"
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "note: $HOME/.local/bin isn't on your PATH" ;; esac
