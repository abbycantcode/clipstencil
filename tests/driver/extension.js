import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const XML = `<node><interface name="local.Screenshotter.Test">
  <method name="Fixture"><arg type="b" direction="in"/></method>
  <method name="Key"><arg type="u" direction="in"/><arg type="b" direction="in"/></method>
  <method name="Move"><arg type="d" direction="in"/><arg type="d" direction="in"/></method>
  <method name="Button"><arg type="b" direction="in"/></method>
  <method name="Cursor"><arg type="s" direction="out"/></method>
  <method name="ToolCenter"><arg type="s" direction="in"/><arg type="d" direction="out"/><arg type="d" direction="out"/></method>
  <method name="WindowTitles"><arg type="as" direction="out"/></method>
  <method name="SeedClipboard"/>
  <method name="Clipboard"><arg type="s" direction="in"/><arg type="s" direction="out"/></method>
</interface></node>`;

export default class TestFixture extends Extension {
    enable() {
        if (GLib.getenv('SCREENSHOTTER_TEST_SESSION') !== 'isolated')
            throw new Error('Test fixture requires the isolated session launcher');

        const seat = Clutter.get_default_backend().get_default_seat();
        this.keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        this.pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        this.headless = GLib.getenv('SCREENSHOTTER_TEST_HEADLESS') === '1';
        this.setCursor = global.display.set_cursor;
        global.display.set_cursor = cursor => {
            this.cursor = cursor;
            this.setCursor.call(global.display, cursor);
        };
        this.background = new St.Widget({
            x: 40, y: 80, width: 500, height: 340,
            style: 'background-color: #20a0e0;',
        });
        this.secret = new St.Widget({
            x: 100, y: 80, width: 110, height: 65,
            style: 'background-color: #e02060;',
        });
        this.background.add_child(this.secret);
        global.window_group.add_child(this.background);
        this.object = Gio.DBusExportedObject.wrapJSObject(XML, this);
        this.object.export(Gio.DBus.session, '/local/Screenshotter/Test');
        this.nameId = Gio.DBus.session.own_name('local.Screenshotter.Test',
            Gio.BusNameOwnerFlags.NONE, null, null);
    }

    Fixture(changed) {
        Main.overview.hide();
        this.background.set_style(changed
            ? 'background-color: #e0d020;' : 'background-color: #20a0e0;');
    }

    Cursor() {
        return Object.keys(Meta.Cursor).find(name => Meta.Cursor[name] === this.cursor) ?? '';
    }

    Key(key, pressed) {
        this.keyboard.notify_keyval(GLib.get_monotonic_time(), key,
            pressed ? Clutter.KeyState.PRESSED : Clutter.KeyState.RELEASED);
    }

    Move(x, y) {
        // The nested backend accepts relative motion. The virtual monitor
        // accepts absolute coordinates, which avoids rounding on repeated moves.
        if (this.headless) {
            this.pointer.notify_absolute_motion(GLib.get_monotonic_time(), x, y);
            return;
        }
        const [currentX, currentY] = global.get_pointer();
        this.pointer.notify_relative_motion(GLib.get_monotonic_time(), x - currentX, y - currentY);
    }

    Button(pressed) {
        this.pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY,
            pressed ? Clutter.ButtonState.PRESSED : Clutter.ButtonState.RELEASED);
    }

    ToolCenter(label) {
        const overlay = Main.layoutManager.uiGroup.get_children()
            .find(actor => actor.name === 'screenshotter-overlay');
        function find(actor) {
            if (actor instanceof St.Widget && actor.accessible_name === label &&
                (actor.has_style_class_name('screenshotter-preview-shot') ||
                 actor.has_style_class_name('screenshotter-resize-grip') ||
                 actor.has_style_class_name('screenshotter-guide') ||
                 actor.has_style_class_name('screenshotter-free-board')))
                return actor;
            if (actor instanceof St.Entry && actor.accessible_name === label)
                return actor;
            if (actor instanceof St.Button && (actor.accessible_name === label || actor.label === label))
                return actor;
            for (const child of actor.get_children()) {
                const match = find(child);
                if (match)
                    return match;
            }
            return null;
        }
        const button = overlay && find(overlay);
        if (!button?.mapped)
            return [-1, -1];
        const [x, y] = button.get_transformed_position();
        const [width, height] = button.get_transformed_size();
        return [x + width / 2, y + height / 2];
    }

    WindowTitles() {
        return global.get_window_actors().map(actor => actor.meta_window.get_title() ?? '');
    }

    SeedClipboard() {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, 'test clipboard');
    }

    ClipboardAsync([mime], invocation) {
        St.Clipboard.get_default().get_content(St.ClipboardType.CLIPBOARD, mime,
            (_clipboard, bytes) => {
                const encoded = bytes ? GLib.base64_encode(bytes.get_data()) : '';
                invocation.return_value(new GLib.Variant('(s)', [encoded]));
            });
    }

    disable() {
        global.display.set_cursor = this.setCursor;
        this.object.unexport();
        Gio.DBus.session.unown_name(this.nameId);
        this.background.destroy();
        this.background = this.secret = this.pointer = this.keyboard = this.object = null;
    }
}
