# Clipstencil

Capture a region or a full screen, redact sensitive details, and add annotations before saving a PNG. Clipstencil runs inside GNOME Shell and works for bug reports, support tickets, and documentation.

![Clipstencil on a sample settings screen. Redactions cover a URL and email address, and a spotlight and arrow point to Save changes.](docs/images/editor.png)

[Watch the earlier toolbar demo with redaction and label editing](docs/images/demo.gif)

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

1. Press **Ctrl+Print**. Drag to select a region, or press **Ctrl+A** for the full monitor under the pointer.
2. **Redact** is selected by default. Drag over anything you want to cover, or pick another tool to mark up the image.
3. Click **Save PNG** or **Copy**. By default, export becomes available after you add a visible mark or adjust the crop.

The editor holds the original capture in memory. On export it replaces redacted pixels with opaque black and produces a single flattened PNG. **Use Redact for private information.** Spotlight dims the surroundings for emphasis and leaves details readable.

Saved and copied PNGs include a blue-gray background, a thin white border, and a soft shadow. The board adds space around the screenshot and preserves every pixel of the crop. The pixel readout includes this extra space. Turn off **Background board** in Preferences to export at the exact crop size.

Press **X** to adjust the crop. Drag a corner or edge handle to resize, **Ctrl+drag** inside to move, or drag elsewhere to draw a fresh crop. Marks stay anchored to the screen. The arrow keys move the crop by 1 px, or 10 px with **Shift**.

Drag the dotted grip on the toolbar to move it out of the way. Hover over an icon or focus it with **Tab** to see its name and shortcut. Press **Space** to activate the focused button. Open **More tools** for the full set.

Press **Enter** after typing a label, then drag it into place. Shapes, lines, arrows, curves, and spotlights are also selected after you draw them. Use **V** to select an existing mark. **Ctrl+D** duplicates it and selects the copy. Duplicating a numbered step assigns the next number. Arrow keys nudge the selected mark by 1 px, or 10 px with **Shift**.

Open **Style** to change colors, stroke width, or shape fill. Labels and numbered steps have **S**, **M**, and **L** size controls. Text also supports **General Sans**, **Serif**, and **Monospace**. General Sans is the default and uses the system sans-serif when the font is unavailable. You can install General Sans from [Fontshare](https://www.fontshare.com/fonts/general-sans).

| Key | Tool | What it does |
| --- | --- | --- |
| V | Select | Move a mark, drag its handles, or delete it with Delete. Press F2 to edit a selected label. |
| X | Crop | Resize, move, or redraw the crop on the frozen screen. |
| R | Redact | Replace the selected pixels with black, including any marks over them. |
| S | Spotlight | Drag around a detail to keep it bright. Add more spotlights to emphasize multiple areas. |
| P / H | Pen / Highlight | Draw a freehand stroke or highlight part of the image. |
| L / A / C | Line / Arrow / Curve | Drag between endpoints. Adjust a curve with its handles. |
| B / E | Rectangle / Ellipse | Draw an outline or filled shape. |
| G / D | Triangle / Diamond | Draw an outline or filled shape. |
| T / N | Text / Numbered step | Add a label or a numbered callout. |

Press **F** to toggle shape fill. Hold **Shift** for circles, squares, or 45° lines and arrows. Use **Ctrl+Z** and **Ctrl+Shift+Z** to undo and redo. Press **F4** to hide or show the toolbar.

**Enter** confirms a label while typing and saves the PNG otherwise. **Ctrl+C** copies the PNG and **Shift+Enter** saves and copies it when clipboard shortcuts are enabled. **Esc** cancels a drag or label edit, dismisses an open panel, or closes the editor.

## Preferences and troubleshooting

Open **Clipstencil → Preferences** in the Extensions app to choose a save folder, set a filename prefix, or toggle clipboard shortcuts. The default destination is the `Screenshots` folder inside Pictures.

For quick screenshots without annotations, turn off **Require an edit before export**. You still choose when to save or copy the image.

- If Clipstencil is missing after installation, log out and back in and check `gnome-shell --version`.
- If **Ctrl+Print** does nothing, check that Clipstencil is enabled and that another screenshot tool has not registered the same shortcut.
- If saving fails, check that the folder in Preferences is writable. You can still copy the edited image from the open editor.
- If reporting a problem, include your distro, GNOME Shell version, display session, and the steps that trigger it. Use sample data in screenshots.

## Build and contribute

See [contributing](CONTRIBUTING.md) for help reporting a bug or proposing a change. The [development guide](docs/development.md) covers local builds and tests.

Clipstencil is licensed under [GPL-2.0-or-later](LICENSE).
