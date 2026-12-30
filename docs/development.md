# Build and test

Clipstencil is a GNOME Shell extension written in GJS. It uses GNOME's installed libraries. The build compiles the settings schema and packs the extension into a ZIP.

Git ignores build outputs in `dist/` and personal working files in `.local/`. GNOME stores save preferences outside the repository. Use sample data for screenshots included with the source.

On Ubuntu 24.04, install the tools used by the build and tests.

```sh
sudo apt install gnome-shell gjs gir1.2-gdkpixbuf-2.0 gir1.2-rsvg-2.0 libglib2.0-bin \
  dbus-daemon python3-gi python3-pil unzip
```

Run these commands from the repository root.

```sh
gjs -m tests/png.js
gjs -m tests/marks.js
gjs -m tests/collage.js
tools/package.sh
```

The PNG tests cover pixel rounding, clipping, board padding, opaque replacement, and removal of source metadata. The mark tests cover the renderers, overlapping spotlights, crop handles, and coordinate changes. The collage tests check counts, layout geometry, proportional resizing, custom canvas dimensions and aspect ratios, Freeform snapping, overlapping frames and layer order, previews, background opacity, size limits and JPEG encoding. GitHub Actions runs all three suites on Ubuntu 24.04 and verifies the checksums, archive integrity, and packaged JavaScript files for the development, release, and store builds.

## Test in GNOME Shell

The integration test opens a separate Shell with a synthetic desktop, its own session bus and clipboard, and a temporary Pictures folder. It exercises region and full-screen capture, drawing, duplication, history, crop adjustments, toolbar placement, the edit requirement, saving, copying, cancellation, and Preferences. It also checks collage capture across screens, corner resizing and reset, preview drag-and-drop and cancellation, arrow reordering, linked and independent canvas sizing, Freeform alignment guides, Shift bypass, keyboard nudging, exact exported positions, retakes, redaction, clipboard isolation and a six-shot JPEG export.

Run `tests/nested.sh --headless` to use a virtual monitor. In a GNOME 46 Wayland session, run `tests/nested.sh` to watch the test in a window. Leave that window focused while it runs.

To test the exact ZIP that users will install, extract it and give the script the extracted directory.

```sh
test_extension=$(mktemp -d)
unzip -q dist/screenshotter@local.shell-extension.zip -d "$test_extension"
tests/nested.sh --headless "$test_extension"
```

Set `KEEP_SCREENSHOTTER_TEST=1` to keep the test directory and Shell log for debugging.

## Install a local build

```sh
gnome-extensions install dist/screenshotter@local.shell-extension.zip
```

Log out and back in, then run `gnome-extensions enable screenshotter@local`. To upgrade an existing local installation, pass `--force` to the install command before logging out.

## Code layout

| File | Responsibility |
| --- | --- |
| [extension.js](../extension/extension.js) | Registers the capture shortcut and owns the active session. |
| [capture.js](../extension/capture.js) | Freezes the screen, handles editing and history, and exports the result. |
| [crop.js](../extension/crop.js) | Locates crop handles and constrains crop adjustments to the screen. |
| [marks.js](../extension/marks.js) | Defines drawing tools, mark geometry, and renderers. |
| [collage.js](../extension/collage.js) | Computes tile positions and renders boards, previews and finished collages. |
| [collagePanel.js](../extension/collagePanel.js) | Builds the collage chooser, preview and shot controls. |
| [png.js](../extension/png.js) | Maps to output pixels, flattens annotations and redactions, and encodes PNG or JPEG. |
| [toolbar.js](../extension/toolbar.js) | Builds and updates the editor controls. |
| [prefs.js](../extension/prefs.js) | Builds the preferences window and binds the saved settings. |
