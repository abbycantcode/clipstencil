/* SPDX-License-Identifier: GPL-2.0-or-later */
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class ClipstencilPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({title: 'Clipstencil'});
        const group = new Adw.PreferencesGroup({
            title: 'Save screenshots',
            description: 'By default, files go to Pictures/Screenshots and start with “Screenshot”.',
        });
        const folder = new Adw.EntryRow({title: 'Save folder path'});
        settings.bind('save-directory', folder, 'text', Gio.SettingsBindFlags.DEFAULT);
        const browse = new Gtk.Button({
            label: 'Browse…',
            tooltip_text: 'Choose a save folder',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        browse.connect('clicked', () => {
            const currentPath = folder.get_text();
            const startPath = GLib.path_is_absolute(currentPath) ? currentPath :
                GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ?? GLib.get_home_dir();
            const dialog = new Gtk.FileDialog({
                title: 'Choose a Save Folder',
                initial_folder: Gio.File.new_for_path(startPath),
            });
            dialog.select_folder(window, null, (source, result) => {
                try {
                    const path = source.select_folder_finish(result).get_path();
                    if (path)
                        folder.set_text(path);
                    else
                        window.add_toast(new Adw.Toast({title: 'Choose a local folder'}));
                } catch (error) {
                    if (!error.matches(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                        window.add_toast(new Adw.Toast({title: 'Could not open the folder chooser'}));
                }
            });
        });
        folder.add_suffix(browse);
        group.add(folder);

        const prefix = new Adw.EntryRow({title: 'Filename prefix'});
        settings.bind('filename-prefix', prefix, 'text', Gio.SettingsBindFlags.DEFAULT);
        group.add(prefix);
        page.add(group);

        const editing = new Adw.PreferencesGroup({
            title: 'Capture and export',
            description: 'Press Ctrl+Print, then drag a region, press Ctrl+A for full screen or M for a collage.',
        });
        const board = new Adw.SwitchRow({
            title: 'Background board',
            subtitle: 'Frame saved and copied screenshots with a blue-gray background and a soft shadow.',
        });
        settings.bind('background-board', board, 'active', Gio.SettingsBindFlags.DEFAULT);
        editing.add(board);
        const requireEdit = new Adw.SwitchRow({
            title: 'Require an edit before export',
            subtitle: 'Add a mark, adjust the crop or combine at least two screenshots in a collage.',
        });
        settings.bind('require-edit', requireEdit, 'active', Gio.SettingsBindFlags.DEFAULT);
        editing.add(requireEdit);
        const copy = new Adw.SwitchRow({
            title: 'Clipboard shortcuts',
            subtitle: 'Ctrl+C copies the PNG. Shift+Enter saves and copies it.',
        });
        settings.bind('clipboard-shortcuts', copy, 'active', Gio.SettingsBindFlags.DEFAULT);
        editing.add(copy);
        page.add(editing);
        window.add(page);
    }
}
