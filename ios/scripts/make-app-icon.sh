#!/bin/bash
# Lane ios-release. Draws the tramp app icon from the tramp logo and writes an asset catalog.
#
#   bash ios/scripts/make-app-icon.sh [<catalog folder>]
#   default catalog folder: ios/Tramp/Resources/Assets.xcassets
#
# The icon follows docs/design/brand-tramp.md: a flat electric-cyan field (#6AE6F9), the mark alone
# (the line above the name; the word "tramp" is not drawn), no gradient, no shadow. The mark's path is
# copied verbatim from docs/design/tramp-logo.svg and runs edge to edge, its flat ends leaving the icon
# at both sides. A dark-appearance variant swaps the colours (near-black #08090C field, cyan mark).
#
# Needs: rsvg-convert (Homebrew librsvg) and python3 with Pillow (drops the alpha channel: App Store
# icons must be opaque). Exit 0 = catalog written and checked (1024 x 1024, RGB, no alpha).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
LOGO="$REPO/docs/design/tramp-logo.svg"
CATALOG="${1:-$REPO/ios/Tramp/Resources/Assets.xcassets}"
SET="$CATALOG/AppIcon.appiconset"

# The mark's box below was measured on this exact logo file (rendered at 10x, alpha bounding box:
# x 4.8 to 507.6, y 98.6 to 255.1 in the logo's 512 units). A changed logo needs a new measure.
LOGO_SHA256="e3e04befd81050c946f4883aaab0afc058a75639f9614c434ddbb06ecf0767ec"
MARK_X0=4.8; MARK_X1=507.6; MARK_Y0=98.6; MARK_Y1=255.1

command -v rsvg-convert >/dev/null 2>&1 || { echo "make-app-icon: rsvg-convert is missing (brew install librsvg)" >&2; exit 1; }
python3 -c "import PIL" >/dev/null 2>&1 || { echo "make-app-icon: python3 Pillow is missing (pip install pillow)" >&2; exit 1; }
[ -f "$LOGO" ] || { echo "make-app-icon: logo not found at $LOGO" >&2; exit 1; }
got="$(shasum -a 256 "$LOGO" | awk '{print $1}')"
[ "$got" = "$LOGO_SHA256" ] || { echo "make-app-icon: the logo changed (sha256 $got); re-measure the mark box in this script" >&2; exit 1; }

WORK="$(mktemp -d "${TMPDIR:-/tmp}/tramp-icon.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$SET"

python3 - "$LOGO" "$WORK" "$SET" "$MARK_X0" "$MARK_X1" "$MARK_Y0" "$MARK_Y1" <<'PY'
import json, re, subprocess, sys
from PIL import Image

logo, work, out = sys.argv[1], sys.argv[2], sys.argv[3]
x0, x1, y0, y1 = map(float, sys.argv[4:8])
svg = open(logo, encoding="utf-8").read()
paths = re.findall(r'<path d="([^"]+)"', svg)
if not paths:
    sys.exit("make-app-icon: no path in the logo")
mark = paths[0]  # the first path of the logo is the mark (the line); the others are the letters

SIZE = 1024
scale = SIZE / (x1 - x0)                       # flat ends meet both sides of the icon
ty = SIZE / 2 - (y0 + y1) / 2 * scale          # mark box centred vertically
tx = -x0 * scale

def draw(name, field, ink):
    src = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{SIZE}" height="{SIZE}" viewBox="0 0 {SIZE} {SIZE}">
  <rect width="{SIZE}" height="{SIZE}" fill="{field}"/>
  <g transform="translate({tx:.3f} {ty:.3f}) scale({scale:.6f})"><path d="{mark}" fill="{ink}"/></g>
</svg>'''
    s = f"{work}/{name}.svg"; p = f"{work}/{name}.rgba.png"
    open(s, "w", encoding="utf-8").write(src)
    subprocess.run(["rsvg-convert", "-w", str(SIZE), "-h", str(SIZE), s, "-o", p], check=True)
    im = Image.open(p).convert("RGB")
    im.save(f"{out}/{name}.png", optimize=True)
    check = Image.open(f"{out}/{name}.png")
    if check.size != (SIZE, SIZE) or check.mode != "RGB":
        sys.exit(f"make-app-icon: {name}.png is {check.size} {check.mode}, expected 1024x1024 RGB")
    print(f"make-app-icon: wrote {out}/{name}.png ({check.size[0]}x{check.size[1]}, {check.mode})")

draw("AppIcon-1024", "#6AE6F9", "#08090C")
draw("AppIcon-1024-dark", "#08090C", "#6AE6F9")

contents = {
    "images": [
        {"filename": "AppIcon-1024.png", "idiom": "universal", "platform": "ios", "size": "1024x1024"},
        {"appearances": [{"appearance": "luminosity", "value": "dark"}],
         "filename": "AppIcon-1024-dark.png", "idiom": "universal", "platform": "ios", "size": "1024x1024"},
    ],
    "info": {"author": "xcode", "version": 1},
}
json.dump(contents, open(f"{out}/Contents.json", "w"), indent=2)
PY

# Only AppIcon.appiconset/ is written: the catalog's other contents belong to other lanes.
echo "make-app-icon: icon set ready at $SET"
