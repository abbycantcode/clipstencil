# Clipstencil

Capture a region, redact sensitive details, and add annotations before saving a PNG. Clipstencil runs inside GNOME Shell and works for bug reports, support tickets, and documentation.

![Clipstencil demo on a sample settings screen. Select a region, redact an email address, move a label, change its font, and save the PNG.](docs/images/demo.gif)

[View a still screenshot](docs/images/editor.png)

Requires GNOME Shell 46 on Wayland. Tested on Ubuntu 24.04.

## Install

Download `clipstencil.shell-extension.zip` from the [latest GitHub release](https://github.com/abbycantcode/clipstencil/releases/latest). Run the install command from your downloads folder.

```sh
gnome-extensions install clipstencil.shell-extension.zip
```

Log out and back in, then enable the extension.

```sh
gnome-extensions enable screenshotter@abbycantcode.github.io
```

To verify the download, put the release's `.sha256` file beside the ZIP and run `sha256sum -c clipstencil.shell-extension.zip.sha256`. When upgrading, add `--force` to the install command and log out and back in to load the new code.

Clipstencil was previously called Screenshotter. It uses the same extension ID and settings for upgrades.

## Capture and edit

1. Press **Ctrl+Print** and drag to select a region.
2. **Redact** is selected by default. Drag over anything you want to cover, or pick another tool to mark up the image.
3. Click **Save PNG** or **Copy**. Export becomes available after you add a visible mark or adjust the crop.

The editor holds the original capture in memory. On export it replaces redacted pixels with opaque black and produces a single flattened PNG.

Hover over an icon or focus it with **Tab** to see its name and shortcut.
Open **More tools** for the full set. The color chip opens **Style** when the active tool or selected mark supports it.

Press **Enter** after typing a label, then drag it into place. Shapes, lines, arrows, and curves are also selected after you draw them. Use **V** to move any existing mark. Arrow keys nudge the selected mark by 1 px, or 10 px with **Shift**.

Choose **General Sans**, **Serif**, or **Monospace** under **Style** for text. General Sans is the default and uses the system sans-serif when the font is unavailable. You can install General Sans from [Fontshare](https://www.fontshare.com/fonts/general-sans).

| Key | Tool | What it does |
| --- | --- | --- |
| V | Select | Move a mark, drag its handles, or delete it with Delete. Press F2 to edit a selected label. |
| X | Crop | Drag a new crop on the frozen screen. |
| R | Redact | Replace the selected pixels with black, including any marks over them. |
| P / H | Pen / Highlight | Draw a freehand stroke or highlight part of the image. |
| L / A / C | Line / Arrow / Curve | Drag between endpoints. Adjust a curve with its handles. |
| B / E | Rectangle / Ellipse | Draw an outline or filled shape. |
| G / D | Triangle / Diamond | Draw an outline or filled shape. |
| T / N | Text / Numbered step | Add a label or a numbered callout. |

Press **F** to toggle shape fill. Hold **Shift** for circles, squares, or 45° lines and arrows. Use **Ctrl+Z** and **Ctrl+Shift+Z** to undo and redo. Press **F4** to hide or show the toolbar.

**Enter** confirms a label while typing and saves the PNG otherwise. **Ctrl+C** copies the PNG and **Shift+Enter** saves and copies it when clipboard shortcuts are enabled. **Esc** cancels a label edit or closes the editor.

## Preferences and troubleshooting

Open **Clipstencil → Preferences** in the Extensions app to choose a save folder, set a filename prefix, or toggle clipboard shortcuts. The default destination is the `Screenshots` folder inside Pictures.

- If Clipstencil is missing after installation, log out and back in and check `gnome-shell --version`.
- If **Ctrl+Print** does nothing, check that Clipstencil is enabled and that another screenshot tool has not registered the same shortcut.
- If saving fails, check that the folder in Preferences is writable. You can still copy the edited image from the open editor.
- If reporting a problem, include your distro, GNOME Shell version, display session, and the steps that trigger it. Use sample data in screenshots.

## Build and contribute

See [contributing](CONTRIBUTING.md) for help reporting a bug or proposing a change. The [development guide](docs/development.md) covers local builds and tests.

Clipstencil is licensed under [GPL-2.0-or-later](LICENSE).
