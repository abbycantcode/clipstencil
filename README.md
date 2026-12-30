# Clipstencil

Capture a region or a full screen, redact sensitive details, and add annotations. Combine two to six shots into a single PNG or JPEG. Clipstencil runs inside GNOME Shell and works for bug reports, support tickets, and documentation.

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

## Make a collage

![A three-shot collage with code on the left and the command and test result stacked on the right.](docs/images/collage.png)

1. Press **Ctrl+Print** and choose **Collage** or press **M**. If you already selected a region, **M** adds it as the first shot.
2. Pick a count from **2–6** and a layout diagram. The default is two shots side by side. For the example above, choose **3**, the diagram with one shot on the left, and the **Dusk** swatch under **Style**.
3. Choose **Capture shot** or press **Enter**. Drag a region or use **Ctrl+A**, then crop, annotate or redact it. Press **Enter** to add it to the preview.
4. Repeat on the same frozen screen, or choose **Switch apps** to return to your desktop. Set up the next screen and press **Ctrl+Print** to resume. Press **Esc** during capture to return to the preview.
5. **Resize a shot** by selecting it in the preview or thumbnail strip and dragging any [mint corner handle](docs/images/collage-resize.png). The aspect ratio stays locked. The header shows the scale and pixel dimensions as you drag. Release to apply the size, or press **Esc** to cancel. Click the percentage in the header to restore the original size.
6. In an automatic layout, **drag a shot onto another shot** to swap their positions. The [drop target](docs/images/collage-drag.png) lights up in mint. Press **Esc** or release over a gap to cancel the drag. In **Freeform**, drag to place the shot anywhere on the canvas.
7. Use the arrows to move it one position, the circular arrow to retake it or the trash icon to remove it. **Save** writes one file. **Copy** copies the whole collage as PNG.

[See the collage toolbar](docs/images/collage-panel.png) or [open the Style tray preview](docs/images/collage-style.png). Hover over a control or press **Tab** to see its name. **Space** activates the focused control. **Esc** closes the Style tray.

**Horizontal** and **Vertical** make a single row or column. The grids fill left to right. **Left** stacks the remaining shots beside the first one. **Top** places them in a row below it. Each shot starts at 100% and can be resized independently from 10% to 400%. Its size follows it when you change layouts or swap shots. If the canvas exceeds 16,384 pixels on an edge or 32 megapixels, the whole collage scales down and the preview shows **Scaled** with the final dimensions.

Open **Style** to choose a background swatch, set the gap between shots or toggle the border and shadow. The checkerboard swatch selects a transparent PNG. Choosing **JPEG** with transparency switches the background to white. **No spacing** removes the frame and sets the automatic gap to zero. Turning off **Background board** in Preferences starts collages with transparency and no frame.

Combining shots counts as an edit. Finish any redactions before adding each shot. Clipstencil flattens each shot in memory and publishes only the finished collage. Canceling the collage or locking the screen discards the session.

### Freeform layout

Select the **overlapping rectangles** at the end of the layout row. Drag a shot inside the canvas, even on top of another shot. The header shows its top-left coordinates. Press **Esc** during a drag to undo that move.

![Freeform preview with pink guides centering a test result over code and a terminal.](docs/images/collage-freeform.png)

- **Align** to the edges or centers of the canvas and other shots. Pink guides appear when a shot snaps and stay out of the export. The gap chosen in **Style** also acts as a snap distance between shots.
- **Fine-tune** by holding **Shift** while dragging or toggling the magnet off. Arrow keys move the selected shot by one canvas pixel, or ten with **Shift**.
- **Stack** shots using the arrows beside the thumbnails. Later shots appear on top. Click a thumbnail to select a covered shot.
- **Reset positions** in the header restores the starting arrangement and keeps your shot sizes. You can switch layouts and return to Freeform without losing your placement.

#### Resize the canvas

Click the **dimensions** in the Freeform header. Choose **16:9**, **4:3** or **1:1** to fit that shape around your collage. The chain locks the ratio, so typing **1920** into the width field with **16:9** selected sets the height to **1080**. Click the chain to enter independent pixel dimensions, or use the double arrow to swap width and height.

![Freeform size controls with the 16:9 preset and locked dimensions.](docs/images/collage-canvas.png)

The preview updates as you type. **Automatic canvas** restores automatic sizing and resets positions edited on a fixed canvas. Press **Enter** or click the checkmark to apply, or press **Esc** to cancel. A larger canvas adds space around the shots. A smaller canvas scales the composition proportionally to fit. Fixed dimensions must be whole pixels, up to 16,384 per side and 32 megapixels total.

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
