/* SPDX-License-Identifier: GPL-2.0-or-later */
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {isRegion, isShape, textFont, TEXT_FONTS, TOOLS} from './marks.js';

const PRIMARY = ['select', 'crop', 'redact', 'spotlight', 'pen', 'arrow', 'rectangle', 'text', 'step'];
const COLORS = [
    ['Red', '#ed333b'], ['Amber', '#f6d32d'], ['Green', '#57e389'], ['Blue', '#62a0ea'],
    ['Violet', '#b990ff'], ['Pink', '#ff80ac'], ['White', '#ffffff'], ['Black', '#18181b'],
];
const WIDTHS = [['Thin', 2], ['Medium', 4], ['Thick', 7]];
const ICONS = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('icons');
const CENTER = Clutter.ActorAlign.CENTER;

const TIPS = {
    select: 'Click a mark to move or edit it',
    crop: 'Drag handles to resize · Ctrl+drag to move',
    redact: 'Drag to cover sensitive details in black',
    spotlight: 'Drag to dim the surrounding area',
    pen: 'Drag to draw freehand',
    highlighter: 'Drag over text to highlight it',
    line: 'Hold Shift to snap to 45°',
    arrow: 'Hold Shift to snap to 45°',
    curve: 'Drag the middle handle to bend the line',
    rectangle: 'Shift for a square · F to toggle fill',
    ellipse: 'Shift for a circle · F to toggle fill',
    triangle: 'Press F to toggle fill',
    diamond: 'Press F to toggle fill',
    text: 'Click to type a label',
    step: 'Click to place numbered steps',
};

export function toolIcon(id) {
    return new Gio.FileIcon({file: ICONS.get_child(`${id}-symbolic.svg`)});
}

export function icon(name) {
    return new St.Icon({icon_name: name, icon_size: 16, y_align: CENTER});
}

export function label(text, styleClass = '') {
    return new St.Label({text, style_class: styleClass, y_align: CENTER});
}

export function captioned(glyph, text) {
    const content = new St.BoxLayout({style_class: 'screenshotter-caption'});
    content.add_child(glyph);
    content.add_child(label(text));
    return content;
}

export function box(parent, styleClass, properties = {}) {
    const actor = new St.BoxLayout({style_class: styleClass, ...properties});
    parent.add_child(actor);
    return actor;
}

export function divider(parent) {
    const line = new St.Widget({style_class: 'screenshotter-divider', y_align: CENTER});
    parent.add_child(line);
    return line;
}

export function enable(button, enabled) {
    button.reactive = button.can_focus = Boolean(enabled);
}

// Shared button styling, accessibility, hover and keyboard hints.
export class ToolButtons {
    constructor(actor) {
        this.actor = actor;
        this.hint = new St.Label({visible: false, style_class: 'screenshotter-hint'});
        this.actor.connect('destroy', () => {
            if (this._hintSource)
                GLib.Source.remove(this._hintSource);
        });
    }

    _button(group, child, label, shortcut, action, kind = 'icon-button', tip = label) {
        const button = new St.Button({
            child, accessible_name: label, can_focus: true, track_hover: true,
            style_class: `screenshotter-button screenshotter-${kind}`,
        });
        if (shortcut)
            button.get_accessible().accessible_description = shortcut;
        const hint = {button, text: shortcut ? `${tip}  (${shortcut})` : tip};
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

    positionHint(bounds) {
        this._hintBounds = bounds;
        this._scheduleHint();
    }

    _scheduleHint() {
        if (this._hintSource)
            return;
        this._hintSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._hintSource = 0;
            const target = this._focus?.button.mapped ? this._focus : this._hover;
            this.hint.visible = Boolean(this.actor.mapped && target?.button.mapped && this._hintBounds);
            if (!this.hint.visible)
                return GLib.SOURCE_REMOVE;

            this.hint.text = typeof target.text === 'function' ? target.text() : target.text;
            const anchor = this._hintBounds.byButton ? target.button : this.actor;
            const [, anchorY] = anchor.get_transformed_position();
            const [, anchorHeight] = anchor.get_transformed_size();
            const [buttonX] = target.button.get_transformed_position();
            const [buttonWidth] = target.button.get_transformed_size();
            const [, width] = this.hint.get_preferred_width(-1);
            const [, height] = this.hint.get_preferred_height(width);
            const {left, top, right} = this._hintBounds;
            const center = buttonX + buttonWidth / 2;
            const hintX = Math.max(left, Math.min(center - width / 2, right - width));
            const hintY = anchorY - height - 6;
            this.hint.set_position(Math.round(hintX),
                Math.round(hintY >= top ? hintY : anchorY + anchorHeight + 6));
            return GLib.SOURCE_REMOVE;
        });
    }
}

export class Toolbar extends ToolButtons {
    constructor(actions, copyKeys) {
        super(new St.BoxLayout({
            vertical: true, reactive: true, style_class: 'screenshotter-toolbar',
        }));

        this.prompt = box(this.actor, 'screenshotter-prompt');
        const fullScreen = captioned(icon('view-fullscreen-symbolic'), 'Full screen');
        this.fullKey = label('Ctrl+A', 'screenshotter-key');
        fullScreen.add_child(this.fullKey);
        this._button(this.prompt, fullScreen,
            'Full screen', 'Ctrl+A', actions.fullScreen, 'secondary');
        this.collage = this._button(this.prompt, captioned(icon('view-grid-symbolic'), 'Collage'),
            'Collage', 'M', actions.collage, 'secondary');
        this.review = this._button(this.prompt, label('Review'), 'Review collage', 'Esc', actions.cancel, 'secondary');
        divider(this.prompt);
        this.prompt.add_child(new St.Icon({gicon: toolIcon('crop'), icon_size: 19, y_align: CENTER}));
        this.promptLabel = label('Drag to select a region');
        this.prompt.add_child(this.promptLabel);
        this.closePrompt = this._button(this.prompt, icon('window-close-symbolic'), 'Cancel selection', 'Esc', actions.cancel);

        this.editor = box(this.actor, 'screenshotter-editor', {vertical: true});
        this.dock = box(this.editor, 'screenshotter-dock');
        this.primary = box(this.dock, 'screenshotter-group');
        this.dockDivider = divider(this.dock);
        this.output = box(this.dock, 'screenshotter-group', {x_align: Clutter.ActorAlign.END, x_expand: true});

        this.status = box(this.editor, 'screenshotter-status', {
            reactive: true, accessible_name: 'Drag to move the toolbar',
        });
        this.status.add_child(new St.Icon({gicon: toolIcon('grip'), icon_size: 14, y_align: CENTER}));
        this.toolName = label('', 'screenshotter-name');
        this.status.add_child(this.toolName);
        this.key = label('', 'screenshotter-key');
        this.status.add_child(this.key);
        this.tip = label('', 'screenshotter-tip');
        this.status.add_child(this.tip);
        this.actions = box(this.status, 'screenshotter-group');
        this.edit = this._button(this.actions, captioned(icon('document-edit-symbolic'), 'Edit'),
            'Edit label', 'F2', actions.edit, 'action');
        this.duplicate = this._button(this.actions, captioned(new St.Icon({
            gicon: toolIcon('duplicate'), icon_size: 16, y_align: CENTER,
        }), 'Duplicate'), 'Duplicate', 'Ctrl+D', actions.duplicate, 'action');
        this.remove = this._button(this.actions, captioned(icon('user-trash-symbolic'), 'Delete'),
            'Delete', 'Del', actions.remove, 'action');
        this.status.add_child(new St.Widget({x_expand: true}));
        this.styleSample = new St.Widget({style_class: 'screenshotter-chip', y_align: CENTER});
        this.styleButton = this._button(this.status, captioned(this.styleSample, 'Style'), 'Style', '',
            () => this._togglePanel('style', actions.layout), 'action screenshotter-style-button');
        this.sizeDivider = divider(this.status);
        this.size = label('', 'screenshotter-size');
        this.status.add_child(this.size);

        this.panels = box(this.actor, 'screenshotter-panels', {vertical: true});
        this.moreTools = box(this.panels, 'screenshotter-more', {vertical: true});
        this.styles = box(this.panels, 'screenshotter-styles', {vertical: true, x_align: CENTER});
        this.styleControls = box(this.styles, 'screenshotter-styles', {x_align: CENTER});
        this.notice = new St.Label({style_class: 'screenshotter-notice', x_align: CENTER});
        this.panels.add_child(this.notice);

        let extraRow;
        let extraCount = 0;
        this.tools = TOOLS.map(([id, name, key]) => {
            if (id === 'redact')
                divider(this.primary);
            const glyph = new St.Icon({gicon: toolIcon(id), icon_size: 20, y_align: CENTER});
            const shortcut = key.toUpperCase();
            if (PRIMARY.includes(id))
                return [id, this._button(this.primary, glyph, name, shortcut, () => actions.tool(id))];

            if (extraCount++ % 3 === 0)
                extraRow = box(this.moreTools, 'screenshotter-group');
            const content = captioned(glyph, name);
            content.add_child(new St.Widget({x_expand: true}));
            content.add_child(label(shortcut, 'screenshotter-key'));
            const button = this._button(extraRow, content, name, shortcut, () => actions.tool(id), 'extra');
            button.x_expand = true;
            return [id, button];
        });
        this.more = this._button(this.primary, icon('view-more-symbolic'), 'More tools', '',
            () => this._togglePanel('tools', actions.layout));

        const swatches = box(this.styleControls, 'screenshotter-group', {x_align: CENTER});
        this.colors = COLORS.map(([name, color]) => {
            const chip = new St.Widget({
                style_class: 'screenshotter-chip', style: `background-color: ${color};`,
            });
            return [color, this._button(swatches, chip, name, '', () => actions.style({color}), 'swatch')];
        });
        const strokes = box(this.styleControls, 'screenshotter-group', {x_align: CENTER});
        this.widths = WIDTHS.map(([name, width]) => {
            const line = new St.Widget({style_class: 'screenshotter-line', style: `height: ${width}px;`});
            return [width, this._button(strokes, line, `${name} stroke`, '', () => actions.style({width}))];
        });
        this.sizes = WIDTHS.map(([, width], index) => {
            const sample = label(['S', 'M', 'L'][index]);
            const name = ['Small', 'Medium', 'Large'][index];
            return [width, this._button(strokes, sample, name, '', () => actions.style({width}))];
        });
        this.fill = this._button(strokes, label('Fill'), 'Fill shape', 'F', actions.fill, 'text-button');
        this.textFonts = box(this.styles, 'screenshotter-fonts', {x_align: CENTER});
        this.fonts = TEXT_FONTS.map(({id, label: name, family}) => {
            const sample = new St.Label({text: name, style: `font-family: ${family};`});
            return [id, this._button(this.textFonts, sample, name, '', () => actions.style({font: id}), 'text-button')];
        });

        this.undo = this._button(this.output, icon('edit-undo-symbolic'), 'Undo', 'Ctrl+Z', actions.undo);
        this.redo = this._button(this.output, icon('edit-redo-symbolic'), 'Redo', 'Ctrl+Shift+Z', actions.redo);
        divider(this.output);
        this.combine = this._button(this.output, icon('view-grid-symbolic'),
            'Add to collage', 'M', actions.collage);
        this.add = this._button(this.output, label(''), 'Add shot', 'Enter', actions.save, 'save');
        this.copy = this._button(this.output, captioned(icon('edit-copy-symbolic'), 'Copy'),
            'Copy', copyKeys ? 'Ctrl+C' : '', actions.copy, 'secondary');
        this.save = this._button(this.output, captioned(icon('document-save-symbolic'), 'Save PNG'),
            'Save PNG', 'Enter', actions.save, 'save');
        this.cancel = this._button(this.output, icon('window-close-symbolic'), 'Cancel', 'Esc', actions.cancel);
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

    fit(availableWidth) {
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const compact = availableWidth < 570 * scale;
        if (compact)
            this.actor.add_style_class_name('screenshotter-compact');
        else
            this.actor.remove_style_class_name('screenshotter-compact');
        this.promptLabel.text = this._progress ? `Shot ${this._progress} · Drag a region`
            : compact ? 'Drag a region' : 'Drag to select a region';
        this.promptLabel.visible = availableWidth >= 460 * scale;
        this.collage.child.get_first_child().visible = !compact;
        this.fullKey.visible = !compact;
        if (!this.editor.visible)
            return;
        const [, input] = this.primary.get_preferred_width(-1);
        const [, output] = this.output.get_preferred_width(-1);
        this.dock.vertical = input + output + 40 * scale > availableWidth;
        this.dockDivider.visible = !this.dock.vertical;
        this.styleControls.vertical = this.dock.vertical;
        for (const button of [this.edit, this.duplicate, this.remove, this.styleButton])
            button.child.get_last_child().visible = availableWidth >= 570 * scale;
        for (const [id, button] of this.tools) {
            if (!PRIMARY.includes(id))
                button.child.get_last_child().visible = !compact;
        }
        this.key.visible = !this.actions.visible && !compact;
        this.tip.visible = !this.actions.visible && !this.dock.vertical;
        this.size.visible = !compact || !this.actions.visible;
        this.sizeDivider.visible = this.size.visible && this.styleButton.visible;
    }

    panelHeight(width) {
        if (!this.panels.visible)
            return 0;
        return this.panels.get_preferred_height(width)[1] + this.actor.get_theme_node().get_length('spacing');
    }

    placePanels(above) {
        if (this._above === above)
            return;
        this._above = above;
        if (above)
            this.actor.set_child_below_sibling(this.panels, this.editor);
        else
            this.actor.set_child_above_sibling(this.panels, this.editor);
    }

    update({active, tool, style, target, selected, typing, size, canExport, canUndo, canRedo, busy, message, progress}) {
        this._progress = progress;
        this.closePrompt.visible = this.collage.visible = this.combine.visible = this.save.visible = this.copy.visible = !progress;
        this.review.visible = this.add.visible = Boolean(progress);
        this.add.child.text = `Add shot ${progress}`;
        enable(this.add, !busy);
        enable(this.combine, !busy);
        enable(this.collage, !busy);
        this.actor.reactive = active;
        this.prompt.visible = !active;
        this.editor.visible = active;
        this.styleButton.visible = active && !isRegion(target) && !['crop', 'select'].includes(target);
        if (busy || !active || (!this.styleButton.visible && this._panel === 'style'))
            this.closePanel();
        this.moreTools.visible = this._panel === 'tools';
        this.styles.visible = this._panel === 'style';
        this.notice.visible = Boolean(message);
        this.notice.text = message;
        this.panels.visible = this.moreTools.visible || this.styles.visible || this.notice.visible;

        const [, name, key] = TOOLS.find(([id]) => id === target);
        this.toolName.text = name;
        this.key.text = key.toUpperCase();
        this.tip.text = typing ? 'Enter to confirm · Esc to cancel'
            : !canExport && target === 'redact' ? 'Add a mark or adjust the crop to export' : TIPS[target];
        this.actions.visible = selected;
        this.edit.visible = target === 'text';
        this.size.text = size;
        for (const button of [this.edit, this.duplicate, this.remove])
            enable(button, !busy);

        for (const [id, button] of this.tools) {
            button.checked = id === tool;
            enable(button, !busy);
        }
        this.more.checked = !PRIMARY.includes(tool) || this.moreTools.visible;
        this.styleButton.checked = this.styles.visible;
        this.styleSample.set_style(`background-color: ${style.color};`);
        enable(this.more, !busy);
        enable(this.styleButton, !busy);

        for (const [color, button] of this.colors)
            button.checked = color === style.color;
        const useSizes = target === 'text' || target === 'step';
        for (const [width, button] of this.widths) {
            button.visible = !useSizes;
            button.checked = width === style.width;
        }
        for (const [width, button] of this.sizes) {
            button.visible = useSizes;
            button.checked = width === style.width;
        }
        this.fill.visible = isShape(target);
        this.fill.checked = style.fill;
        this.textFonts.visible = target === 'text';
        const font = textFont(style).id;
        for (const [id, button] of this.fonts)
            button.checked = id === font;

        enable(this.save, canExport && !busy);
        enable(this.copy, canExport && !busy);
        enable(this.undo, canUndo && !busy && !typing);
        enable(this.redo, canRedo && !busy && !typing);
        enable(this.cancel, !busy);
        this._scheduleHint();
    }
}
