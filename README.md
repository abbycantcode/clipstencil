# Clipstencil

Capture a region or a full screen, hide private details, and annotate the result in GNOME Shell. Press **Ctrl+Print** to start, then **M** to combine two to six screenshots into one image.

[Download the extension](https://github.com/abbycantcode/clipstencil/releases/latest/download/clipstencil.shell-extension.zip) · [Demo video (MP4, 57 seconds)][video] · [Install](#install) · [Make a collage](#make-a-collage) · [Keyboard shortcuts](#keyboard-shortcuts)

![A Clipstencil export showing the Python code for a pace calculation beside the terminal command and a chart of five kilometre splits.](docs/images/collage.png)

Three screenshots, one PNG. This example uses the **Left** layout and **Dusk** background.

## Install

Requires **GNOME Shell 46 on Wayland**. Tested on Ubuntu 24.04.

1. Download [`clipstencil.shell-extension.zip`](https://github.com/abbycantcode/clipstencil/releases/latest/download/clipstencil.shell-extension.zip) and its [SHA-256 checksum](https://github.com/abbycantcode/clipstencil/releases/latest/download/clipstencil.shell-extension.zip.sha256) from the [latest release](https://github.com/abbycantcode/clipstencil/releases/latest).
2. In the download folder, verify and install the ZIP.

   ```sh
   sha256sum -c clipstencil.shell-extension.zip.sha256 &&
     gnome-extensions install clipstencil.shell-extension.zip
   ```

3. Log out and back in, then enable Clipstencil.

   ```sh
   gnome-extensions enable screenshotter@abbycantcode.github.io
   ```

**Upgrading?** Use `gnome-extensions install --force clipstencil.shell-extension.zip` and log out and back in. Clipstencil keeps the original Screenshotter extension ID and settings.

## Capture and edit

1. Press **Ctrl+Print**. Drag a rectangle or press **Ctrl+A** to capture the monitor under the pointer.
2. Drag over sensitive information with **Redact**, the default tool. Use **A** to draw an arrow or **S** to spotlight a detail.
3. Choose **Save PNG** or **Copy**. By default, you need to add a visible mark or adjust the crop before exporting a single shot.

![The editor with an email address redacted, an arrow pointing to the average pace, and a spotlight on the chart.](docs/images/editor.png)

**Use Redact for private information.** Clipstencil replaces the covered pixels with opaque black before export. Spotlight only dims the surrounding area. You can see the difference in the [saved PNG](docs/images/redacted.png).

Drag the dotted grip to move the toolbar. Hover over an icon or focus it with **Tab** to see its name and shortcut. Press **Space** to activate it. **More tools** opens the full set.

## Make a collage

To recreate the example at the top, capture the code first, then the terminal and chart.

1. Press **Ctrl+Print** and select the code. Press **M** to add that selection as the first shot. You can also press **M** before selecting anything to start with two empty slots side by side.
2. Choose **3** and the [layout with one large tile on the left](docs/images/collage-panel.png).
3. Press **Enter** to start the next capture. Select the terminal, finish any redactions or annotations, then press **Enter** to add it. Repeat for the chart.
4. Open [Style](docs/images/collage-style.png), select **Dusk**, and adjust the spacing, border, and shadow.
5. Save the finished collage as **PNG** or **JPEG**. **Copy** always puts a PNG on the clipboard. Choose the checkerboard swatch for a transparent PNG. Switching to JPEG replaces transparency with white.

**Capturing another app?** Choose **Switch apps** in the preview, bring the next window forward, and press **Ctrl+Print** to resume. Clipstencil keeps the shots in memory until you export the finished image. Canceling the collage or locking the screen discards the session.

[![A looping preview of swapping shots, changing the background, resizing the code, and aligning the chart on a Freeform canvas.](docs/images/demo.gif)][video]

[Download the captioned walkthrough (MP4)][video] · [View the finished 1280 × 720 image](docs/images/freeform-export.png)

### Arrange and resize

- **Automatic layouts** include rows, columns, grids, and two layouts that feature the first shot on the left or top. [Drag one shot onto another](docs/images/collage-drag.png) to swap them. Release over a gap or press **Esc** to cancel.
- **Resize a shot** by dragging a [mint corner handle](docs/images/collage-resize.png). The aspect ratio stays locked as you scale from 10% to 400%, within the canvas bounds. Click the percentage in the header to restore the original scale.
- **Replace or remove** a shot by selecting its thumbnail and using the circular arrow or trash icon. Retake a shot if you need to change a redaction after adding it.

### Freeform canvas

Select the **overlapping rectangles** at the end of the layout row. Drag a shot anywhere on the canvas, including over another shot. The arrows beside the thumbnails move the selected shot backward or forward in the stack.

| Align shots | Set the output size |
| --- | --- |
| ![Pink guides align the chart with the terminal.](docs/images/collage-freeform.png) | ![Width and height linked at 1280 × 720 with the 16:9 preset selected.](docs/images/collage-canvas.png) |
| Snap to edges, centers, and the gap set in **Style**. Hold **Shift** to move freely or turn off the magnet. Guides stay out of the export. | Click the dimensions in the header. Choose **16:9**, **4:3**, or **1:1**. Unlock the chain to set width and height independently, or swap them with the double arrow. |

For a widescreen image, select **16:9** and type **1280** in the width field. The height updates to **720**. Press **Enter** to apply or **Esc** to cancel. A larger canvas adds space around the shots. A smaller one scales the composition proportionally to fit.

**Reset positions** restores the starting arrangement and keeps individual shot sizes. Switching layouts preserves Freeform placements. **Automatic canvas** resets positions edited on a fixed canvas.

Fixed dimensions must be whole pixels, up to 16,384 per side and 32 megapixels total. Oversized automatic layouts scale down and show **Scaled** beside the final dimensions.

## Keyboard shortcuts

| Action | Keys |
| --- | --- |
| Start capture, select the full monitor, start a collage | **Ctrl+Print**, **Ctrl+A**, **M** |
| Select a mark, adjust the crop | **V**, **X** |
| Redact, spotlight | **R**, **S** |
| Pen, highlighter | **P**, **H** |
| Line, arrow, curve | **L**, **A**, **C** |
| Rectangle, ellipse, triangle, diamond | **B**, **E**, **G**, **D** |
| Text, numbered step, edit selected text | **T**, **N**, **F2** |
| Duplicate or delete a selected mark | **Ctrl+D**, **Delete** |
| Nudge a crop, mark, or Freeform shot | **Arrow keys** for 1 px, **Shift+Arrow** for 10 px |
| Undo or redo an annotation | **Ctrl+Z**, **Ctrl+Shift+Z** |
| Toggle shape fill, hide or show the toolbar | **F**, **F4** |
| Confirm text or canvas size, add a shot, or save a finished image | **Enter** |
| Copy, save and copy | **Ctrl+C**, **Shift+Enter** when clipboard shortcuts are enabled |
| Cancel a drag or edit, dismiss a panel, or exit | **Esc** |

Hold **Shift** while drawing for circles, squares, or 45° lines and arrows. In crop mode, drag a handle to resize, **Ctrl+drag** inside to move the crop, or draw a new crop. Marks stay anchored to the screen.

Use **Style** to change colors, stroke width, fill, and label size. Text supports General Sans, Serif, and Monospace. The system sans-serif is used if [General Sans](https://www.fontshare.com/fonts/general-sans) is unavailable.

## Preferences and troubleshooting

Open **Extensions → Clipstencil → Preferences** to change the save folder, filename prefix, or clipboard shortcuts. Screenshots go to **Pictures/Screenshots** by default.

- **Need the exact crop size?** Turn off **Background board** to remove the padding, white border, and shadow. New collages will start with a transparent background and no frame.
- **Want to save an unmarked screenshot?** Turn off **Require an edit before export**. Combining shots already counts as an edit.
- **Shortcut unavailable?** Check `gnome-shell --version`, confirm the extension is enabled, and check for another tool using **Ctrl+Print**.
- **Save failed?** Copy the image from the open editor, then check that the destination folder is writable.

## Contribute

[Build and test locally](docs/development.md) · [Report a bug or propose a change](CONTRIBUTING.md) · [Report a privacy issue](SECURITY.md) · [GPL-2.0-or-later](LICENSE)

[video]: https://raw.githubusercontent.com/abbycantcode/clipstencil/main/docs/images/demo.mp4
