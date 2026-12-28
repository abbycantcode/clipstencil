import base64
import io
import os
from pathlib import Path
import subprocess
import sys
import time

from gi.repository import Gio, GLib
from PIL import Image, ImageChops

BUS = Gio.bus_get_sync(Gio.BusType.SESSION)
NAME = "local.Screenshotter.Test"
OBJECT = "/local/Screenshotter/Test"
CONTROL, PRINT, ENTER, ESCAPE = 0xFFE3, 0xFF61, 0xFF0D, 0xFF1B
SHIFT = 0xFFE1
BLUE = (32, 160, 224)
PINK = (224, 32, 96)
BLACK = (0, 0, 0)
TEXT = "text/plain;charset=utf-8"
PICTURES = Path(sys.argv[1])
COPY_KEYS = os.environ.get("SCREENSHOTTER_TEST_COPY_KEYS") == "true"


def call(method, signature="", *args):
    result = BUS.call_sync(
        NAME, OBJECT, NAME, method, GLib.Variant(f"({signature})", args),
        None, Gio.DBusCallFlags.NONE, 5000, None,
    )
    values = result.unpack()
    return values[0] if len(values) == 1 else values or None


def key(keyval, modifier=None):
    if modifier:
        call("Key", "ub", modifier, True)
    call("Key", "ub", keyval, True)
    time.sleep(0.04)
    call("Key", "ub", keyval, False)
    if modifier:
        call("Key", "ub", modifier, False)
    time.sleep(0.15)


def drag(start, end):
    call("Move", "dd", *start)
    time.sleep(0.05)
    call("Button", "b", True)
    time.sleep(0.05)
    for step in range(1, 9):
        position = [a + (b - a) * step / 8 for a, b in zip(start, end)]
        call("Move", "dd", *position)
        time.sleep(0.025)
    call("Button", "b", False)
    time.sleep(0.15)


def click(point):
    call("Move", "dd", *point)
    time.sleep(0.05)
    call("Button", "b", True)
    time.sleep(0.04)
    call("Button", "b", False)
    time.sleep(0.15)


def clipboard(mime="image/png"):
    return base64.b64decode(call("Clipboard", "s", mime))


def copy_edited():
    key(ord("c"), CONTROL)
    if not COPY_KEYS:
        assert clipboard(TEXT) == b"test clipboard", "Disabled Ctrl+C changed the clipboard"
        click(call("ToolCenter", "s", "Copy"))


def files():
    return set(PICTURES.rglob("*.png"))


def wait_for(check):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(0.08)
    raise AssertionError("Timed out waiting for the expected state")


def mapped_tool(name):
    point = call("ToolCenter", "s", name)
    return point if min(point) >= 0 else None


def select():
    key(PRINT, CONTROL)
    wait_for(lambda: mapped_tool("Cancel selection"))
    drag((90, 120), (380, 320))
    wait_for(lambda: mapped_tool("Redact"))


def load_png(data):
    return Image.open(io.BytesIO(data)).convert("RGB")


def selected_with_sentinel():
    call("Fixture", "b", False)
    call("SeedClipboard")
    time.sleep(0.3)
    assert clipboard(TEXT) == b"test clipboard", "Clipboard fixture failed"
    select()


def redact():
    drag((135, 155), (255, 230))


def assert_edited(data, board=True):
    image = load_png(data)
    if board:
        assert image.size == (322, 232), image.size
        assert image.getpixel((0, 0)) != image.getpixel((321, 231)), "Missing gradient"
        image = image.crop((16, 16, 306, 216))
    assert image.size == (290, 200), image.size
    expected = Image.new("RGB", image.size, BLUE)
    expected.paste(BLACK, (45, 35, 165, 110))
    difference = ImageChops.difference(image, expected).getbbox()
    assert difference is None, f"Export differs from frozen crop and mask at {difference}"


def assert_changed(diff, name, bounds):
    left, top, right, bottom = bounds
    local = (left - 90, top - 120, right - 90, bottom - 120)
    assert diff.crop(local).getbbox(), f"No visible pixels for {name}"


def annotation_toolbar():
    selected_with_sentinel()
    before = files()
    pen_location = call("ToolCenter", "s", "Pen")
    assert min(pen_location) >= 0, "Pen button is unavailable"
    click(pen_location)
    drag((105, 135), (125, 140))
    for shortcut, start, end in [
        ("h", (160, 135), (220, 135)), ("l", (240, 138), (275, 138)),
        ("a", (295, 138), (335, 138)), ("c", (100, 180), (135, 190)),
    ]:
        key(ord(shortcut))
        drag(start, end)
    drag((115, 195), (121, 212))
    for shortcut, start, end in [
        ("b", (268, 160), (299, 190)), ("e", (312, 160), (352, 190)),
        ("g", (266, 205), (300, 237)), ("d", (319, 205), (353, 242)),
    ]:
        key(ord(shortcut))
        drag(start, end)

    key(ord("v"))
    click((269, 173))
    key(ord("f"))
    drag((287, 173), (283, 178))
    drag((295, 195), (305, 196))
    key(ord("z"), CONTROL)
    key(ord("y"), CONTROL)

    key(ord("t"))
    click((103, 252))
    for letter in "Evidence":
        key(ord(letter))
    key(ENTER)
    assert files() == before and clipboard(TEXT) == b"test clipboard", "Text confirmation exported the capture"
    key(ord("v"))
    click((110, 263))
    key(0xFFBF)  # F2
    key(ord("2"))
    key(ENTER)
    assert files() == before, "Editing a label exported the capture"

    key(ord("n"))
    click((325, 275))
    click((355, 275))
    key(ENTER)
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    baseline = Image.new("RGB", (290, 200), BLUE)
    baseline.paste(PINK, (50, 40, 160, 105))
    diff = ImageChops.difference(image, baseline)
    for label, bounds in [
        ("pen", (101, 130, 130, 144)), ("highlighter", (156, 128, 225, 143)),
        ("line", (238, 135, 277, 143)), ("arrow", (292, 132, 338, 147)),
        ("adjusted curve", (103, 194, 131, 207)), ("moved and resized filled rectangle", (298, 169, 304, 188)),
        ("ellipse", (310, 157, 355, 193)),
        ("triangle", (264, 202, 304, 241)), ("diamond", (317, 201, 355, 245)),
        ("label", (101, 252, 210, 280)), ("first step", (311, 265, 338, 288)),
        ("second step", (343, 265, 369, 288)),
    ]:
        assert_changed(diff, label, bounds)
    assert image.getpixel((100, 180)) == BLUE, "Toolbar or selection chrome reached the export"
    assert clipboard(TEXT) == b"test clipboard", "Save changed the clipboard"
    print("Drawing: toolbar click, all requested tools, curve control, move, resize, history and inline label editing passed.")


def toolbar_controls():
    key(PRINT, CONTROL)
    cancel_x, cancel_y = wait_for(lambda: mapped_tool("Cancel selection"))
    drag((cancel_x - 70, cancel_y), (cancel_x - 180, cancel_y - 150))
    wait_for(lambda: mapped_tool("Redact"))
    key(ESCAPE)

    selected_with_sentinel()
    before = files()
    cursor_over = call("ToolCenter", "s", "Redact")
    call("Move", "dd", *cursor_over)
    wait_for(lambda: call("Cursor") == "DEFAULT")
    call("Move", "dd", 135, 155)
    wait_for(lambda: call("Cursor") == "CROSSHAIR")
    key(ord("t"))
    wait_for(lambda: call("Cursor") == "IBEAM")
    key(ord("v"))
    wait_for(lambda: call("Cursor") == "DEFAULT")
    key(0xFFC1)  # F4
    assert call("ToolCenter", "s", "Rectangle") == (-1, -1), "Hidden toolbar still receives input"
    key(0xFFC1)
    assert call("ToolCenter", "s", "Ellipse") == (-1, -1), "Secondary tools should start hidden"
    click(call("ToolCenter", "s", "More tools"))
    assert min(call("ToolCenter", "s", "Ellipse")) >= 0, "Tool menu did not open"
    click(call("ToolCenter", "s", "Ellipse"))
    assert call("ToolCenter", "s", "Ellipse") == (-1, -1), "Tool menu should close after choosing a tool"
    click(call("ToolCenter", "s", "Rectangle"))
    assert call("ToolCenter", "s", "Blue") == (-1, -1), "Style controls should start hidden"
    for name in ("Style", "Blue", "Thick stroke", "Fill shape"):
        point = call("ToolCenter", "s", name)
        assert min(point) >= 0, f"Missing toolbar control: {name}"
        click(point)
    drag((110, 140), (175, 190))
    click(call("ToolCenter", "s", "Undo"))
    click(call("ToolCenter", "s", "Redo"))
    click(call("ToolCenter", "s", "Save PNG"))
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    assert image.getpixel((40, 40)) == (98, 160, 234), "Fill or swatch click did not apply"
    assert clipboard(TEXT) == b"test clipboard"
    print("Toolbar: cursor changes, hide, reveal, tool menu, style panel, undo, redo and Save PNG passed.")


def reposition_marks_and_style_text():
    selected_with_sentinel()
    before = files()
    key(ord("t"))
    click((103, 248))
    for letter in "Move me":
        key(ord(letter))
    click(mapped_tool("Style"))
    assert mapped_tool("General Sans") and mapped_tool("Serif") and mapped_tool("Monospace")
    click(mapped_tool("Monospace"))
    key(ord("2"))
    key(ENTER)
    assert files() == before, "Confirming a label exported the screenshot"
    drag((111, 260), (221, 271))
    key(0xFF53, SHIFT)  # Shift+Right

    key(ord("t"))
    click((110, 318))
    for letter in "Edge":
        key(ord(letter))
    key(ENTER)
    click((360, 315))
    drag((110, 318), (260, 293))

    key(ord("b"))
    drag((104, 132), (138, 159))
    drag((121, 145), (224, 145))  # Drag from inside the selected outline.
    key(ENTER)
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    baseline = Image.new("RGB", image.size, BLUE)
    baseline.paste(PINK, (50, 40, 160, 105))
    diff = ImageChops.difference(image, baseline)
    assert_changed(diff, "moved and nudged label", (225, 259, 347, 291))
    assert_changed(diff, "moved outline", (204, 129, 246, 159))
    assert_changed(diff, "label moved from the crop edge", (253, 293, 340, 318))
    assert not diff.crop((8, 125, 118, 152)).getbbox(), "Label pixels remained at the original position"
    assert not diff.crop((10, 9, 52, 40)).getbbox(), "Outline pixels remained at the original position"
    print("Positioning: label font controls, immediate dragging, nudging and outline interior dragging passed.")


def crop_and_prefix():
    selected_with_sentinel()
    before = files()
    key(ord("x"))
    drag((95, 125), (195, 155))
    key(ENTER)
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    assert image.size == (100, 30) and image.getcolors() == [(3000, BLUE)]
    assert output.name.startswith("Test case "), output.name
    print("Evidence organization: a crop-only edit exported the new bounds with the configured filename prefix.")


def adjust_crop():
    selected_with_sentinel()
    before = files()
    key(ord("x"))
    drag((380, 320), (350, 300))
    drag((220, 120), (220, 130))
    key(ord("z"), CONTROL)
    key(ord("y"), CONTROL)
    call("Key", "ub", CONTROL, True)
    drag((210, 220), (220, 230))
    call("Key", "ub", CONTROL, False)
    key(0xFF53, SHIFT)  # Move right another 10 px.
    key(ENTER)
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    expected = Image.new("RGB", (260, 170), BLUE)
    expected.paste(PINK, (30, 20, 140, 85))
    assert image.size == expected.size, image.size
    assert not ImageChops.difference(image, expected).getbbox(), "Crop adjustments selected the wrong pixels"
    print("Crop: corner and edge resizing, history, movement and keyboard nudging passed.")


def focus_and_duplicate():
    selected_with_sentinel()
    before = files()
    click(mapped_tool("Spotlight"))
    drag((110, 130), (285, 245))
    click(mapped_tool("Duplicate"))
    click(mapped_tool("Delete"))
    assert not mapped_tool("Duplicate"), "Selection actions remained after deletion"
    key(ord("r"))
    redact()
    key(ord("v"))
    click((200, 200))
    key(ord("d"), CONTROL)
    drag((200, 200), (280, 244))
    key(ord("z"), CONTROL)
    key(ord("y"), CONTROL)
    key(ENTER)
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    assert image.getpixel((40, 25)) == BLUE, "Clear area was dimmed"
    assert image.getpixel((202, 76)) != BLUE, "Deleted duplicate still visible"
    assert image.getpixel((250, 30))[2] < BLUE[2], "Background was not dimmed"
    assert image.getpixel((115, 80)) == BLACK, "Spotlight exposed the redaction"
    assert image.getpixel((235, 155)) == BLACK, "Duplicate redaction did not move"
    assert clipboard(TEXT) == b"test clipboard"
    print("Spotlight: dimming, duplicate, delete, undo, redo and opaque redactions passed.")


def set_preference(name, enabled):
    schema_dir = Path(os.environ["XDG_DATA_HOME"]) / "gnome-shell" / "extensions" / sys.argv[2] / "schemas"
    subprocess.run(["gsettings", "--schemadir", str(schema_dir), "set", "org.gnome.shell.extensions.screenshotter",
                    name, "true" if enabled else "false"], check=True)


def full_screen():
    call("Fixture", "b", False)
    call("SeedClipboard")
    before = files()
    key(PRINT, CONTROL)
    wait_for(lambda: mapped_tool("Full screen"))
    key(ord("a"), CONTROL)
    wait_for(lambda: mapped_tool("Redact"))
    key(ENTER)
    assert files() == before and clipboard(TEXT) == b"test clipboard", "Full screen bypassed the edit requirement"
    key(ESCAPE)

    key(PRINT, CONTROL)
    wait_for(lambda: mapped_tool("Full screen"))
    key(0xFF09)  # Tab to Full screen.
    key(0x20)  # Activate the focused control.
    wait_for(lambda: mapped_tool("Redact"))
    key(ESCAPE)

    set_preference("require-edit", False)
    try:
        key(PRINT, CONTROL)
        click(wait_for(lambda: mapped_tool("Full screen")))
        x, y = wait_for(lambda: mapped_tool("Select"))
        drag((x, y + 40), (x + 45, y - 160))
        assert mapped_tool("Select")[1] < y - 100, "Toolbar did not move"
        more = mapped_tool("More tools")
        click(more)
        assert mapped_tool("More tools") == more, "Opening a panel moved the toolbar"
        key(ESCAPE)
        click(mapped_tool("Copy"))
        image = load_png(wait_for(clipboard))
        if os.environ.get("SCREENSHOTTER_TEST_HEADLESS"):
            assert image.size == (1280, 800), image.size
        assert image.getpixel((160, 190)) == PINK and image.getpixel((80, 200)) == BLUE
        assert files() == before
    finally:
        set_preference("require-edit", True)
    print("Full screen: shortcut, default edit requirement, toolbar drag and opt-in unedited copy passed.")


def clipstencil():
    selected_with_sentinel()
    assert not files() and clipboard(TEXT) == b"test clipboard", "Capture published the original"
    key(ENTER)
    assert not files(), "Untouched selection was saved"
    redact()
    key(ord("z"), CONTROL)
    key(ENTER)
    assert not files(), "Selection after undo was saved"
    redact()
    key(ord("a"))
    drag((150, 175), (235, 210))
    call("Fixture", "b", True)
    assert not files() and not clipboard(), "Editing published a PNG before confirmation"
    key(ENTER)
    output, = wait_for(files)
    assert_edited(output.read_bytes())
    assert output.stat().st_mode & 0o077 == 0, "PNG is readable by other local users"
    assert clipboard(TEXT) == b"test clipboard", "Save changed the clipboard"
    print("Save: original stayed unpublished, undo respected, exported PNG matched the frozen redacted pixels.")

    selected_with_sentinel()
    redact()
    copy_edited()
    assert_edited(wait_for(clipboard))
    assert files() == {output}, "Copy created a file"
    print("Copy: clipboard PNG matched the redacted crop and no file was created.")

    selected_with_sentinel()
    redact()
    key(ESCAPE)
    assert clipboard(TEXT) == b"test clipboard" and files() == {output}, "Cancel published an image"
    print("Cancel: disk and clipboard were unchanged.")

    selected_with_sentinel()
    redact()
    key(ENTER, SHIFT)
    output_both, = wait_for(lambda: files() - {output})
    assert_edited(output_both.read_bytes())
    if COPY_KEYS:
        assert output_both.read_bytes() == wait_for(clipboard), "Combined export produced different PNGs"
        print("Save and copy: disk and clipboard received the same edited PNG bytes.")
    else:
        assert clipboard(TEXT) == b"test clipboard", "Disabled Shift+Enter changed the clipboard"
        print("Store build: clipboard shortcuts are disabled, and the explicit Copy button works.")

    # Exercise exact-size exports with the board disabled.
    set_preference("background-board", False)
    annotation_toolbar()
    toolbar_controls()
    reposition_marks_and_style_text()
    crop_and_prefix()
    adjust_crop()
    focus_and_duplicate()
    full_screen()

    folder = output.parent
    folder.rename(folder.with_name("saved-backup"))
    folder.write_text("blocked destination")
    selected_with_sentinel()
    redact()
    key(ENTER)
    assert clipboard(TEXT) == b"test clipboard", "Failed save published to clipboard"
    copy_edited()
    assert_edited(wait_for(clipboard), board=False)
    print("Failed save: the editing session stayed open and allowed an explicit copy.")

    subprocess.run(["gnome-extensions", "prefs", sys.argv[2]], check=True, timeout=10)
    wait_for(lambda: any("Clipstencil" in title for title in call("WindowTitles")))
    print("Preferences: the GNOME preferences window opened in the test session.")


if __name__ == "__main__":
    clipstencil()
