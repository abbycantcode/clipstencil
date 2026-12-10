/* SPDX-License-Identifier: GPL-2.0-or-later */
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {isShape, textFont, TEXT_FONTS, TOOLS} from './marks.js';

const PRIMARY = ['select', 'crop', 'redact', 'pen', 'arrow', 'rectangle', 'text'];
const COLORS = [
    ['Red', '#ed333b'], ['Amber', '#f6d32d'], ['Green', '#57e389'],
    ['Blue', '#62a0ea'], ['White', '#ffffff'], ['Black', '#18181b'],
];
const WIDTHS = [['Thin', 2], ['Medium', 4], ['Thick', 7]];
const ICONS = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('icons');
const CENTER = Clutter.ActorAlign.CENTER;

function toolIcon(id) {
    return new Gio.FileIcon({file: ICONS.get_child(`${id}-symbolic.svg`)});
}

function icon(name) {
    return new St.Icon({icon_name: name, icon_size: 16});
}

function box(parent, styleClass, properties = {}) {
    const actor = new St.BoxLayout({style_class: styleClass, ...properties});
    parent.add_child(actor);
    return actor;
}

function divider(parent) {
    parent.add_child(new St.Widget({style_class: 'screenshotter-divider', y_align: CENTER}));
}

function enable(button, enabled) {
    button.reactive = button.can_focus = Boolean(enabled);
}

export class Toolbar {
    constructor(actions, copyKeys) {
        this.actor = new St.BoxLayout({
            vertical: true, reactive: true, style_class: 'screenshotter-toolbar',
        });
        this.hint = new St.Label({visible: false, style_class: 'screenshotter-hint'});
        this.actor.connect('destroy', () => {
            if (this._hintSource)
                GLib.Source.remove(this._hintSource);
        });

        this.prompt = box(this.actor, 'screenshotter-prompt');
        this.prompt.add_child(new St.Icon({gicon: toolIcon('crop'), icon_size: 18}));
        this.prompt.add_child(new St.Label({text: 'Drag to select a region', y_align: CENTER}));
        this._button(this.prompt, icon('window-close-symbolic'), 'Cancel selection', 'Esc', actions.cancel);

        this.dock = box(this.actor, 'screenshotter-dock');
        this.primary = box(this.dock, 'screenshotter-group');
        this.dockDivider = new St.Widget({style_class: 'screenshotter-divider', y_align: CENTER});
        this.dock.add_child(this.dockDivider);
        this.output = box(this.dock, 'screenshotter-group', {x_align: Clutter.ActorAlign.END});

        this.panels = box(this.actor, 'screenshotter-panels', {vertical: true});
        this.moreTools = box(this.panels, 'screenshotter-panel screenshotter-group');
        this.styles = box(this.panels, 'screenshotter-panel screenshotter-styles', {vertical: true});
        this.styleControls = box(this.styles, 'screenshotter-styles');
        this.notice = new St.Label({style_class: 'screenshotter-notice'});
        this.panels.add_child(this.notice);

        this.tools = TOOLS.map(([id, label, key]) => {
            const group = PRIMARY.includes(id) ? this.primary : this.moreTools;
            if (id === 'pen')
                divider(group);
            const glyph = new St.Icon({gicon: toolIcon(id), icon_size: 19});
            return [id, this._button(group, glyph, label, key.toUpperCase(), () => actions.tool(id))];
        });
        this.moreIcon = icon('view-more-symbolic');
        this.more = this._button(this.primary, this.moreIcon, 'More tools', '',
            () => this._togglePanel('tools', actions.layout));
        this.styleSample = new St.Widget({style_class: 'screenshotter-chip'});
        this.styleButton = this._button(this.primary, this.styleSample, 'Style', '',
            () => this._togglePanel('style', actions.layout));

        const swatches = box(this.styleControls, 'screenshotter-group');
        this.colors = COLORS.map(([label, color]) => {
            const chip = new St.Widget({
                style_class: 'screenshotter-chip', style: `background-color: ${color};`,
            });
            return [color, this._button(swatches, chip, label, '', () => actions.style({color}), 'swatch')];
        });
        const strokes = box(this.styleControls, 'screenshotter-group');
        this.widths = WIDTHS.map(([label, width]) => {
            const line = new St.Widget({
                style_class: 'screenshotter-line', style: `height: ${width}px;`,
            });
            return [width, this._button(strokes, line, `${label} stroke`, '', () => actions.style({width}))];
        });
        this.fill = this._button(strokes, new St.Label({text: 'Fill'}), 'Fill shape', 'F',
            actions.fill, 'text-button');
        this.textFonts = box(this.styles, 'screenshotter-fonts');
        this.fonts = TEXT_FONTS.map(({id, label, family}) => {
            const sample = new St.Label({text: label, style: `font-family: ${family};`});
            return [id, this._button(this.textFonts, sample, label, '', () => actions.style({font: id}), 'text-button')];
        });

        this.undo = this._button(this.output, icon('edit-undo-symbolic'), 'Undo', 'Ctrl+Z', actions.undo);
        this.redo = this._button(this.output, icon('edit-redo-symbolic'), 'Redo', 'Ctrl+Shift+Z', actions.redo);
        divider(this.output);
        this.copy = this._button(this.output, icon('edit-copy-symbolic'), 'Copy', copyKeys ? 'Ctrl+C' : '', actions.copy);
        this.save = this._button(this.output, new St.Label({text: 'Save'}), 'Save PNG', 'Enter', actions.save, 'save');
        this.cancel = this._button(this.output, icon('window-close-symbolic'), 'Cancel', 'Esc', actions.cancel);
    }

    _button(group, child, label, shortcut, action, kind = 'icon-button') {
        const button = new St.Button({
            child, accessible_name: label, can_focus: true, track_hover: true,
            style_class: `screenshotter-button screenshotter-${kind}`,
        });
        if (shortcut)
            button.get_accessible().accessible_description = shortcut;
        const hint = {button, text: shortcut ? `${label}  (${shortcut})` : label};
        button.connect('notify::hover', () => {
            if (button.hover)
                this._hover = hint;
            else if (this._hover === hint)
                this._hover = null;
            this._scheduleHint();
        });
        button.connect('key-focus-in', () => {
            this._focus = hint;
            this._scheduleHint();
        });
        button.connect('key-focus-out', () => {
            this._focus = null;
            this._scheduleHint();
        });
        button.connect('clicked', action);
        group.add_child(button);
        return button;
    }

    _togglePanel(panel, layout) {
        this._panel = this._panel === panel ? null : panel;
        layout();
    }

    closePanel() {
        if (!this._panel)
            return false;
        this._panel = null;
        return true;
    }

    positionHint(bounds) {
        this._hintBounds = bounds;
        this._scheduleHint();
    }

    _scheduleHint() {
        if (this._hintSource)
            return;
        this._hintSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._hintSource = 0;
            const target = this._hover?.button.mapped ? this._hover : this._focus;
            this.hint.visible = Boolean(this.actor.mapped && target?.button.mapped && this._hintBounds);
            if (!this.hint.visible)
                return GLib.SOURCE_REMOVE;

            this.hint.text = target.text;
            const [, toolbarY] = this.actor.get_transformed_position();
            const [buttonX] = target.button.get_transformed_position();
            const [buttonWidth] = target.button.get_transformed_size();
            const [, width] = this.hint.get_preferred_width(-1);
            const [, height] = this.hint.get_preferred_height(width);
            const {left, top, right} = this._hintBounds;
            const center = buttonX + buttonWidth / 2;
            const hintX = Math.max(left, Math.min(center - width / 2, right - width));
            const hintY = toolbarY - height - 6;
            this.hint.set_position(Math.round(hintX),
                Math.round(hintY >= top ? hintY : toolbarY + this.actor.height + 6));
            return GLib.SOURCE_REMOVE;
        });
    }

    fit(availableWidth) {
        if (!this.dock.visible)
            return;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const [, input] = this.primary.get_preferred_width(-1);
        const [, output] = this.output.get_preferred_width(-1);
        const narrow = input + output + 34 * scale > availableWidth;
        this.dock.vertical = narrow;
        this.dockDivider.visible = !narrow;
        if (availableWidth < 340 * scale)
            this.actor.add_style_class_name('screenshotter-compact');
        else
            this.actor.remove_style_class_name('screenshotter-compact');
        if (this.styles.visible)
            this.styleControls.vertical = availableWidth < 355 * scale;
    }

    placePanels(above) {
        if (above)
            this.actor.set_child_below_sibling(this.panels, this.dock);
        else
            this.actor.set_child_above_sibling(this.panels, this.dock);
    }

    update({active, tool, style, target, canExport, canUndo, canRedo, busy, message}) {
        this.actor.reactive = active;
        this.prompt.visible = !active;
        this.dock.visible = active;
        this.styleButton.visible = active && !['crop', 'redact', 'select'].includes(target);
        if (busy || !active || (!this.styleButton.visible && this._panel === 'style'))
            this.closePanel();
        this.moreTools.visible = this._panel === 'tools';
        this.styles.visible = this._panel === 'style';
        this.notice.visible = Boolean(message);
        this.notice.text = message;
        this.panels.visible = this.moreTools.visible || this.styles.visible || this.notice.visible;

        for (const [id, button] of this.tools) {
            button.checked = id === tool;
            enable(button, !busy);
        }
        const moreActive = !PRIMARY.includes(tool);
        if (moreActive)
            this.moreIcon.gicon = toolIcon(tool);
        else
            this.moreIcon.icon_name = 'view-more-symbolic';
        this.more.checked = moreActive || this.moreTools.visible;
        this.styleButton.checked = this.styles.visible;
        this.styleSample.set_style(`background-color: ${style.color};`);
        enable(this.more, !busy);
        enable(this.styleButton, !busy);

        for (const [color, button] of this.colors)
            button.checked = color === style.color;
        for (const [width, button] of this.widths)
            button.checked = width === style.width;
        this.fill.visible = isShape(target);
        this.fill.checked = style.fill;
        this.textFonts.visible = target === 'text';
        const font = textFont(style).id;
        for (const [id, button] of this.fonts)
            button.checked = id === font;

        enable(this.save, canExport && !busy);
        enable(this.copy, canExport && !busy);
        enable(this.undo, canUndo && !busy);
        enable(this.redo, canRedo && !busy);
        enable(this.cancel, !busy);
        this._scheduleHint();
    }
}
