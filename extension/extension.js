/* SPDX-License-Identifier: GPL-2.0-or-later */
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CaptureSession} from './capture.js';

const TITLE = 'Clipstencil';
const KEYBINDING = 'capture-shortcut';
export default class Clipstencil extends Extension {
    enable() {
        this._settings = this.getSettings();
        Main.wm.addKeybinding(KEYBINDING, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW, () => this._capture());
    }

    disable() {
        Main.wm.removeKeybinding(KEYBINDING);
        this._session?.destroy();
        this._settings = null;
    }

    async _capture() {
        if (this._session && !this._session.paused)
            return;
        const session = this._session ?? new CaptureSession(this._settings, () => {
            this._session = null;
        });
        this._session = session;
        try {
            await session.open();
        } catch (error) {
            if (this._session === session) {
                session.destroy();
                Main.notifyError(TITLE, 'Could not open the screenshot overlay');
                logError(error, 'Clipstencil capture failed');
            }
        }
    }
}
