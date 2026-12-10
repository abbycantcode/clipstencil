/* SPDX-License-Identifier: GPL-2.0-or-later */
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';

import {isShape, TOOLS} from './marks.js';

const COLORS = [
    ['Red', '#ed333b'], ['Amber', '#f6d32d'], ['Green', '#57e389'],
    ['Blue', '#62a0ea'], ['White', '#ffffff'], ['Black', '#18181b'],
];
const WIDTHS = [['Thin', 2], ['Medium', 4], ['Thick', 7]];
const iconDirectory = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('icons');
const center = Clutter.ActorAlign.CENTER;

function glyph(id) {
    const file = iconDirectory.get_child(`${id}-symbolic.svg`);
    return new St.Icon({gicon: new Gio.FileIcon({file}), icon_size: 20});
}

function systemIcon(name) {
    return new St.Icon({icon_name: name, icon_size: 16});
}

function row(parent, styleClass) {
    const box = new St.BoxLayout({style_class: styleClass});
    parent.add_child(box);
    return box;
}

function divider(parent) {
    const line = new St.Widget({style_class: 'screenshotter-divider', y_align: center});
    parent.add_child(line);
    return line;
}

function keycap(text) {
    return new St.Label({text, style_class: 'screenshotter-keycap', y_align: center});
}

function enable(button, enabled) {
    button.reactive = Boolean(enabled);
    button.can_focus = Boolean(enabled);
}

export class Toolbar {
    constructor(actions, copyKeys) {
        this.actor = new St.BoxLayout({
            vertical: true, track_hover: true, style_class: 'screenshotter-toolbar',
        });
        this.prompt = row(this.actor, 'screenshotter-prompt');
        this.prompt.add_child(glyph('crop'));
        this.prompt.add_child(new St.Label({text: 'Drag to select a region', y_align: center}));
        this._button(this.prompt, keycap('Esc'), 'Cancel selection', 'Esc',
            actions.cancel, 'screenshotter-dismiss');

        this.shelf = row(this.actor, 'screenshotter-shelf');
        const first = row(this.shelf, 'screenshotter-tool-group');
        this.shelfDivider = divider(this.shelf);
        const last = row(this.shelf, 'screenshotter-tool-group');
        this.tools = TOOLS.map(([id, label, key]) => {
            const group = ['rectangle', 'ellipse', 'triangle', 'diamond', 'text', 'step'].includes(id)
                ? last : first;
            if (['pen', 'text'].includes(id))
                divider(group);
            const button = this._button(group, glyph(id), label, key.toUpperCase(),
                () => actions.tool(id), 'screenshotter-icon-button', true);
            return [id, button];
        });

        this.styles = row(this.actor, 'screenshotter-styles');
        const swatches = row(this.styles, 'screenshotter-swatches');
        this.colors = COLORS.map(([label, color]) => {
            const chip = new St.Widget({
                style_class: 'screenshotter-chip', style: `background-color: ${color};`,
            });
            const button = this._button(swatches, chip, label, '', () => actions.style({color}),
                'screenshotter-color', true);
            return [color, button];
        });
        this.styleDivider = divider(this.styles);
        const options = row(this.styles, 'screenshotter-style-options');
        const strokes = row(options, 'screenshotter-strokes');
        this.widths = WIDTHS.map(([label, width]) => {
            const line = new St.Widget({
                style_class: 'screenshotter-line', style: `height: ${width}px;`,
            });
            return [width, this._button(strokes, line, `${label} stroke`, '',
                () => actions.style({width}), 'screenshotter-width', true)];
        });
        const fillLabel = new St.BoxLayout({style_class: 'screenshotter-fill-label'});
        this.fillSample = new St.Widget({style_class: 'screenshotter-fill-sample', y_align: center});
        fillLabel.add_child(this.fillSample);
        fillLabel.add_child(new St.Label({text: 'Fill', y_align: center}));
        this.fill = this._button(options, fillLabel, 'Fill shape', 'F',
            actions.fill, 'screenshotter-fill', true);

        this.footer = row(this.actor, 'screenshotter-footer');
        this.info = new St.BoxLayout({vertical: true, x_expand: true, y_align: center});
        this.title = new St.Label({style_class: 'screenshotter-title'});
        this.detail = new St.Label({style_class: 'screenshotter-detail'});
        this.info.add_child(this.title);
        this.info.add_child(this.detail);
        this.footer.add_child(this.info);

        const output = row(this.footer, 'screenshotter-output');
        this.undo = this._button(output, systemIcon('edit-undo-symbolic'), 'Undo', 'Ctrl+Z', actions.undo);
        this.redo = this._button(output, systemIcon('edit-redo-symbolic'), 'Redo', 'Ctrl+Shift+Z', actions.redo);
        divider(output);
        this.copy = this._button(output, systemIcon('edit-copy-symbolic'), 'Copy', copyKeys ? 'Ctrl+C' : '', actions.copy);
        this.save = this._button(output, new St.Label({text: 'Save PNG'}), 'Save PNG', 'Enter',
            actions.save, 'screenshotter-save');
        this.cancel = this._button(output, systemIcon('window-close-symbolic'), 'Cancel', 'Esc', actions.cancel);
    }

    _button(parent, child, label, shortcut, action, kind = 'screenshotter-icon-button', toggle = false) {
        const button = new St.Button({
            child, accessible_name: label,
            can_focus: true, track_hover: true, toggle_mode: toggle,
            style_class: `screenshotter-button ${kind}`,
        });
        if (shortcut)
            button.get_accessible().accessible_description = shortcut;
        const hint = {label, shortcut};
        button.connect('notify::hover', () => {
            if (button.hover)
                this._hover = hint;
            else if (this._hover === hint)
                this._hover = null;
            this._showStatus();
        });
        button.connect('key-focus-in', () => {
            this._focus = hint;
            this._showStatus();
        });
        button.connect('key-focus-out', () => {
            this._focus = null;
            this._showStatus();
        });
        button.connect('clicked', action);
        parent.add_child(button);
        return button;
    }

    _showStatus() {
        if (!this._status)
            return;
        const {title, detail, message} = this._status;
        const hint = this._focus ?? this._hover;
        this.title.text = message || hint?.label || title;
        this.detail.text = hint?.shortcut && !message ? hint.shortcut : detail;
    }

    fit(availableWidth) {
        if (!this.shelf.visible)
            return;
        // Measure the groups in stage units so the strip also folds at large UI scales.
        const [first, , last] = this.shelf.get_children();
        const [, left] = first.get_preferred_width(-1);
        const [, right] = last.get_preferred_width(-1);
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const narrow = left + right + 36 * scale > availableWidth;
        this.shelf.vertical = narrow;
        this.shelfDivider.visible = !narrow;
        if (this.styles.visible) {
            const [swatches, , options] = this.styles.get_children();
            const [, colorWidth] = swatches.get_preferred_width(-1);
            const [, optionWidth] = options.get_preferred_width(-1);
            this.styles.vertical = colorWidth + optionWidth + 45 * scale > availableWidth;
            this.styleDivider.visible = !this.styles.vertical;
        }
        this.footer.vertical = narrow;
        this.info.x_align = narrow ? Clutter.ActorAlign.START : Clutter.ActorAlign.FILL;
        if (narrow)
            this.actor.add_style_class_name('screenshotter-narrow');
        else
            this.actor.remove_style_class_name('screenshotter-narrow');
    }

    update({active, tool, style, target, canExport, canUndo, canRedo, busy, title, detail, message}) {
        this.actor.reactive = active;
        this.prompt.visible = !active;
        this.shelf.visible = this.footer.visible = active;
        this._status = {title, detail, message};
        this._showStatus();
        for (const [id, button] of this.tools) {
            button.checked = id === tool;
            enable(button, !busy);
        }
        this.styles.visible = active && !['crop', 'redact', 'select'].includes(target);
        for (const [color, button] of this.colors) {
            button.checked = color === style.color;
            enable(button, !busy);
        }
        for (const [width, button] of this.widths) {
            button.checked = width === style.width;
            enable(button, !busy);
        }
        this.fill.visible = isShape(target);
        this.fill.checked = style.fill;
        this.fillSample.set_style(style.fill ? 'background-color: #e1e0e6;' : null);
        enable(this.fill, !busy);
        enable(this.save, canExport && !busy);
        enable(this.copy, canExport && !busy);
        enable(this.undo, canUndo && !busy);
        enable(this.redo, canRedo && !busy);
        enable(this.cancel, !busy);
    }
}
