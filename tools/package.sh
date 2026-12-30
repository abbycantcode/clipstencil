#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
output=${1:-"$root/dist"}
mkdir -p -- "$output"
output=$(cd -- "$output" && pwd)
staging=$(mktemp -d)
trap 'rm -rf -- "$staging"' EXIT

cp -- "$root"/extension/{metadata.json,extension.js,capture.js,collage.js,collagePanel.js,crop.js,marks.js,png.js,toolbar.js,prefs.js,stylesheet.css} "$staging/"
cp -- "$root/LICENSE" "$staging/"
cp -R -- "$root/extension/icons" "$staging/"
mkdir -p "$staging/schemas"
cp -- "$root"/extension/schemas/*.gschema.xml "$staging/schemas/"

uuid=$(python3 - "$staging/metadata.json" <<'PY'
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET

path = Path(sys.argv[1])
metadata = json.loads(path.read_text())
uuid = os.environ.get("SCREENSHOTTER_RELEASE_UUID", metadata["uuid"])
if not re.fullmatch(r"[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+", uuid):
    raise SystemExit("Invalid extension UUID")
metadata["uuid"] = uuid
source = os.environ.get("SCREENSHOTTER_SOURCE_URL")
store = os.environ.get("SCREENSHOTTER_EGO") == "1"
if store and (not source or uuid == "screenshotter@local"):
    raise SystemExit("Set SCREENSHOTTER_SOURCE_URL and a public SCREENSHOTTER_RELEASE_UUID for a GNOME Extensions submission")
if source:
    url = urlsplit(source)
    if url.scheme != "https" or not url.hostname or not url.path.strip("/") or url.username or url.password:
        raise SystemExit("Set SCREENSHOTTER_SOURCE_URL to the public HTTPS repository URL")
    metadata["url"] = source
if store:
    metadata.pop("version", None)
    schema, = (path.parent / "schemas").glob("*.gschema.xml")
    tree = ET.parse(schema)
    tree.find(".//key[@name='clipboard-shortcuts']/default").text = "false"
    tree.write(schema, encoding="UTF-8", xml_declaration=True)
path.write_text(json.dumps(metadata, indent=2) + "\n")
print(uuid)
PY
)
glib-compile-schemas --strict --dry-run "$staging/schemas"

# Keep the local ZIP named after its UUID. GitHub can rename release assets
# containing special characters, so use a plain filename for public downloads.
archive="$uuid.shell-extension.zip"
if [[ -n ${SCREENSHOTTER_SOURCE_URL:-} && ${SCREENSHOTTER_EGO:-0} != 1 && "$uuid" != screenshotter@local ]]; then
    archive=clipstencil.shell-extension.zip
fi

mkdir -- "$staging/build"
gnome-extensions pack --out-dir="$staging/build" \
    --extra-source=capture.js --extra-source=collage.js --extra-source=collagePanel.js --extra-source=crop.js --extra-source=marks.js --extra-source=png.js \
    --extra-source=toolbar.js --extra-source=icons --extra-source=LICENSE "$staging"
mv -- "$staging/build/$uuid.shell-extension.zip" "$output/$archive"
(
    cd -- "$output"
    sha256sum "$archive" > "$archive.sha256"
)
echo "Built $output/$archive"
