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


def canvas_size():
    call("Fixture", "b", False)
    call("SeedClipboard")
    time.sleep(0.3)
    before = files()
    key(PRINT, CONTROL)
    wait_for(lambda: mapped_tool("Collage"))
    key(ord("m"))

    def choose(name):
        click(wait_for(lambda: mapped_tool(name)))

    def enter(axis, value):
        choose("Canvas " + axis)
        key(ord("a"), CONTROL)
        for char in str(value):
            key(ord(char))

    assert not mapped_tool("Canvas size")
    choose("Freeform")
    choose("Canvas size")
    choose("4:3")
    choose("1:1")
    choose("Apply canvas size")
    for start, end in [((300, 120), (460, 200)), ((145, 170), (225, 210))]:
        choose("Capture next")
        drag(start, end)
        key(ENTER)

    choose("Canvas size")
    choose("Automatic canvas")
    choose("16:9")
    enter("width", 320)
    key(ENTER)
    assert not mapped_tool("Canvas width")
    wide = mapped_tool("Preview shot 2")
    choose("Canvas size")
    choose("Swap width and height")
    key(ESCAPE)
    assert mapped_tool("Preview shot 2") == wide
    choose("Canvas size")
    choose("Lock aspect ratio")
    enter("height", 0)
    key(ENTER)
    assert mapped_tool("Canvas width") and files() == before
    enter("height", 217)
    choose("Apply canvas size")
    choose("Horizontal")
    choose("Freeform")
    first = mapped_tool("Preview shot 1")
    drag(mapped_tool("Preview shot 2"), mapped_tool("Collage canvas"))
    assert mapped_tool("Preview shot 1") == first
    assert files() == before and clipboard(TEXT) == b"test clipboard"
    choose("Save collage")
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    assert image.size == (320, 217), image.size
    assert image.getpixel((160, 108)) == PINK
    assert image.getpixel((65, 108)) == BLUE
    print("Canvas size: presets, linked fields, cancel, validation, manual size, movement and export passed.")


def freeform_collage():
    call("Fixture", "b", False)
    call("SeedClipboard")
    time.sleep(0.3)
    before = files()
    key(PRINT, CONTROL)
    wait_for(lambda: mapped_tool("Collage"))
    key(ord("m"))

    def choose(name):
        click(wait_for(lambda: mapped_tool(name)))

    choose("Freeform")
    choose("Collage style")
    choose("None")
    key(ESCAPE)
    for start, end in [((300, 120), (460, 200)), ((145, 170), (225, 210))]:
        choose("Capture next")
        drag(start, end)
        key(ENTER)

    first = mapped_tool("Preview shot 1")
    second = mapped_tool("Preview shot 2")
    x, y = mapped_tool("Collage canvas")
    call("Move", "dd", *second)
    time.sleep(0.08)
    call("Button", "b", True)
    time.sleep(0.08)
    call("Move", "dd", x + 2, y - 2)
    wait_for(lambda: mapped_tool("Vertical guide") and mapped_tool("Horizontal guide"))
    call("Key", "ub", SHIFT, True)
    wait_for(lambda: not mapped_tool("Vertical guide") and not mapped_tool("Horizontal guide"))
    call("Key", "ub", SHIFT, False)
    wait_for(lambda: mapped_tool("Vertical guide") and mapped_tool("Horizontal guide"))
    key(ESCAPE)
    call("Button", "b", False)
    assert not mapped_tool("Vertical guide") and not mapped_tool("Horizontal guide")
    assert mapped_tool("Preview shot 2") == second
    choose("Snap to guides")
    drag(second, (x + 4, y + 4))
    moved = mapped_tool("Preview shot 2")
    assert moved[0] > x + 2 and moved[1] > y + 2, (moved, x, y)
    choose("Reset positions")
    assert mapped_tool("Preview shot 2") == second
    choose("Snap to guides")
    call("Key", "ub", SHIFT, True)
    drag(second, (x + 4, y + 4))
    call("Key", "ub", SHIFT, False)
    moved = mapped_tool("Preview shot 2")
    assert moved[0] > x + 2 and moved[1] > y + 2
    drag(moved, (x - 1, y - 2))
    snapped = mapped_tool("Preview shot 2")
    assert abs(snapped[0] - x) < 1.1 and abs(snapped[1] - y) < 1.1, (snapped, x, y)
    assert mapped_tool("Preview shot 1") == first
    choose("Horizontal")
    choose("Freeform")
    assert mapped_tool("Preview shot 2") == snapped
    choose("Move earlier")
    assert mapped_tool("Preview shot 1") == snapped
    choose("Move later")
    nw = mapped_tool("Resize shot NW")
    se = mapped_tool("Resize shot SE")
    # Keep the shot large enough that the grips still sit on its corners.
    drag(se, tuple((a + b) / 2 for a, b in zip(se, snapped)))
    anchored = mapped_tool("Resize shot NW")
    assert all(abs(a - b) < 1.1 for a, b in zip(nw, anchored)), (nw, anchored)
    choose("Reset shot size")
    choose("Retake")
    drag((145, 170), (225, 210))
    key(ENTER)
    assert wait_for(lambda: mapped_tool("Preview shot 2")) == snapped
    assert files() == before and clipboard(TEXT) == b"test clipboard"
    key(0xFF53)  # Right by 1
    key(0xFF52, SHIFT)  # Up by 10
    choose("Save collage")
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    assert image.size == (284, 156), image.size
    assert image.getpixel((102, 48)) != PINK
    assert image.getpixel((103, 48)) == PINK
    assert image.getpixel((182, 87)) == PINK
    assert image.getpixel((183, 87)) != PINK
    assert image.getpixel((60, 70)) == BLUE
    assert image.getpixel((142, 78)) == PINK, "Guide appeared in export"
    print("Freeform: drag, guides, cancel, snap toggle, Shift bypass, reset, nudge and export passed.")


def resize_collage():
    call("Fixture", "b", False)
    call("SeedClipboard")
    time.sleep(0.3)
    before = files()
    key(PRINT, CONTROL)
    wait_for(lambda: mapped_tool("Collage"))
    key(ord("m"))
    for start, end in [((90, 120), (290, 220)), ((320, 130), (460, 210))]:
        click(wait_for(lambda: mapped_tool("Capture next")))
        drag(start, end)
        key(ENTER)
    click(wait_for(lambda: mapped_tool("Collage style")))
    click(mapped_tool("None"))
    click(mapped_tool("Preview shot 1"))

    def grip(corner):
        return wait_for(lambda: mapped_tool("Resize shot " + corner))

    def bounds():
        left, top = grip("NW")
        right, bottom = grip("SE")
        return right - left, bottom - top

    width, height = bounds()
    for corner in ("NE", "SW", "NW", "SE"):
        start = grip(corner)
        call("Move", "dd", *start)
        wait_for(lambda: call("Cursor") == corner + "_RESIZE")
        drag(start, mapped_tool("Preview shot 1"))
        w, h = bounds()
        assert abs(w - width / 2) < 3 and abs(h - height / 2) < 3, (corner, w, h)
        if corner != "SE":
            click(mapped_tool("Reset shot size"))
            assert bounds() == (width, height)

    # Drag out from a reduced size, then cancel without changing its scale.
    start = grip("NW")
    call("Move", "dd", *start)
    time.sleep(0.05)
    call("Button", "b", True)
    time.sleep(0.05)
    call("Move", "dd", start[0] - 60, start[1] - 20)
    time.sleep(0.1)
    assert bounds()[0] > w
    key(ESCAPE)
    call("Button", "b", False)
    assert bounds() == (w, h) and mapped_tool("None")
    click(mapped_tool("Preview shot 2"))
    assert not mapped_tool("Reset shot size")
    start = grip("NE")
    drag(start, (start[0] + 28, start[1] - 16))
    assert bounds()[0] > width * 0.8
    click(mapped_tool("Reset shot size"))
    drag(mapped_tool("Preview shot 1"), mapped_tool("Preview shot 2"))
    assert mapped_tool("Reset shot size")
    assert files() == before and clipboard(TEXT) == b"test clipboard"
    click(mapped_tool("Save collage"))
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    assert abs(image.width - 240) <= 2 and image.height == 80, image.size
    assert image.getpixel((139, 45)) == BLUE
    assert image.getpixel((190, 48)) == PINK
    assert image.getpixel((185, 1)) != BLUE
    print("Collage resizing: all corners, proportional scaling, reset, cancel, swap and saved pixels passed.")


def collage():
    call("Fixture", "b", False)
    call("SeedClipboard")
    time.sleep(0.3)
    before = files()
    key(PRINT, CONTROL)

    def choose(name):
        point = wait_for(lambda: mapped_tool(name))
        click(point)

    choose("Collage")
    choose("Capture next")
    drag((90, 120), (380, 320))
    redact()
    choose("Add shot")
    assert mapped_tool("Preview shot 1") and not mapped_tool("Preview shot 2")
    assert files() == before and clipboard(TEXT) == b"test clipboard"
    choose("Switch apps")
    call("Fixture", "b", True)
    time.sleep(0.3)
    key(PRINT, CONTROL)
    wait_for(lambda: mapped_tool("Review collage"))
    drag((90, 120), (380, 320))
    key(ENTER)
    choose("Collage style")
    choose("None")
    first, second = mapped_tool("Preview shot 1"), mapped_tool("Preview shot 2")
    call("Move", "dd", *first)
    wait_for(lambda: call("Cursor") == "MOVE_OR_RESIZE_WINDOW")
    call("Button", "b", True)
    time.sleep(0.1)
    call("Move", "dd", *second)
    time.sleep(0.1)
    key(ESCAPE)
    call("Button", "b", False)
    assert mapped_tool("None"), "Escape closed Style during a drag"
    drag(first, mapped_tool("Save collage"))
    assert files() == before and clipboard(TEXT) == b"test clipboard"
    drag(first, second)
    choose("Save collage")
    output, = wait_for(lambda: files() - before)
    image = load_png(output.read_bytes())
    assert image.size == (580, 200), image.size
    assert image.getpixel((0, 0)) == (224, 208, 32)
    assert image.getpixel((100, 65)) == PINK
    assert image.getpixel((290, 0)) == BLUE
    assert image.getpixel((390, 65)) == BLACK
    assert clipboard(TEXT) == b"test clipboard"

    selected_with_sentinel()
    before = files()
    choose("Add to collage")
    choose("3 screenshots")
    choose("Left")
    style = mapped_tool("Collage style")
    assert not mapped_tool("Dusk")
    click(style)
    assert mapped_tool("Collage style") == style, "Style toggle moved while opening"
    choose("Dusk")
    key(ESCAPE)
    assert not mapped_tool("Dusk")
    choose("Capture next")
    drag((140, 160), (250, 225))
    key(ENTER)
    key(ENTER)
    drag((90, 120), (200, 155))
    key(ENTER)
    choose("Move earlier")
    drag(mapped_tool("Preview shot 1"), mapped_tool("Preview shot 3"))
    choose("Copy PNG")
    image = load_png(wait_for(clipboard))
    assert image.size == (448, 283), image.size
    assert image.getpixel((50, 140)) == PINK
    assert image.getpixel((240, 30)) == BLUE
    assert image.getpixel((141, 66)) == BLUE
    assert image.getpixel((240, 130)) == PINK
    assert files() == before
    selected_with_sentinel()
    key(ord("m"))
    choose("6 screenshots")
    choose("3 columns")
    for i in range(5):
        choose("Capture next")
        if i == 0:
            drag((140, 160), (240, 185))
        else:
            drag((100, 130), (200, 155))
        key(ENTER)
    click(mapped_tool("Preview shot 1"))
    choose("Retake")
    drag((100, 130), (200, 155))
    key(ENTER)
    choose("Collage style")
    choose("None")
    drag(mapped_tool("Preview shot 2"), mapped_tool("Preview shot 6"))
    choose("JPEG")
    photos = set(PICTURES.rglob("*.jpg"))
    key(ENTER, SHIFT)
    photo, = wait_for(lambda: set(PICTURES.rglob("*.jpg")) - photos)
    with Image.open(photo) as jpeg:
        assert jpeg.format == "JPEG" and jpeg.size == (300, 50)
        for point, expected in [((150, 12), BLUE), ((250, 37), PINK)]:
            assert all(abs(a - b) <= 4 for a, b in zip(jpeg.getpixel(point), expected))
    if COPY_KEYS:
        assert load_png(wait_for(clipboard)).size == (300, 50)
    else:
        assert clipboard(TEXT) == b"test clipboard"
    assert files() == before

    selected_with_sentinel()
    key(ord("m"))
    choose("Remove")
    choose("Capture next")
    key(ESCAPE)
    key(ESCAPE)
    key(ESCAPE)
    assert files() == before and clipboard(TEXT) == b"test clipboard"
    assert not mapped_tool("Cancel selection")
    print("Collage: horizontal default, redaction, switching apps, preview drag and cancel, copy, six-shot JPEG grid, retake and cancel passed.")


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
    canvas_size()
    freeform_collage()
    resize_collage()
    collage()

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
