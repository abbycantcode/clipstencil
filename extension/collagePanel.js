/* SPDX-License-Identifier: GPL-2.0-or-later */
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import St from 'gi://St';

import {BACKGROUNDS, canvasError, collagePlan, exportPlan, layouts, moveShot, placeShot, presetSize,
    renderPreview, resizeScale, shotSize} from './collage.js';
import {box, captioned, divider, enable, icon, label, toolIcon, ToolButtons} from './toolbar.js';

const CENTER = Clutter.ActorAlign.CENTER;
const SPACING = {None: 0, Small: 3, Medium: 6, Large: 10};

function imageContent(image) {
    const content = new Clutter.Image();
    const format = image.get_has_alpha() ? Cogl.PixelFormat.RGBA_8888 : Cogl.PixelFormat.RGB_888;
    content.set_bytes(image.read_pixel_bytes(), format, image.width, image.height, image.rowstride);
    return content;
}

function scaledShot(shot, maxWidth, maxHeight) {
    const scale = Math.min(maxWidth / shot.width, maxHeight / shot.height);
    const width = Math.max(1, Math.round(shot.width * scale));
    const height = Math.max(1, Math.round(shot.height * scale));
    const thumb = shot.scale_simple(width, height, GdkPixbuf.InterpType.BILINEAR);
    return {width, height, content: imageContent(thumb)};
}

function swatch(name) {
    const colors = BACKGROUNDS[name];
    const chip = new St.Widget({style_class: 'screenshotter-chip', y_align: CENTER});
    if (name === 'Clear') {
        return new St.Icon({gicon: toolIcon('transparent'), icon_size: 16,
            style_class: 'screenshotter-clear', y_align: CENTER});
    } else if (colors.length === 1) {
        chip.set_style(`background-color: ${colors[0]};`);
    } else {
        chip.set_style(`background-gradient-direction: horizontal;
            background-gradient-start: ${colors[0]}; background-gradient-end: ${colors[2]};`);
    }
    return chip;
}

// Small diagrams reflect the current shot count, including partial grid rows.
function diagram(layout, count, scale) {
    if (layout === 'Freeform')
        return new St.Icon({gicon: toolIcon('freeform'), icon_size: 22});
    const width = 26;
    const height = 18;
    const glyph = new St.Widget({
        width: width * scale, height: height * scale, layout_manager: new Clutter.FixedLayout(),
    });
    function tile(x, y, w, h) {
        glyph.add_child(new St.Widget({
            x: Math.round(x * scale), y: Math.round(y * scale),
            width: Math.round((x + w) * scale) - Math.round(x * scale),
            height: Math.round((y + h) * scale) - Math.round(y * scale),
            style_class: 'screenshotter-tile',
        }));
    }
    function grid(n, cols, x, y, w, h, gap = 2) {
        const rows = Math.ceil(n / cols);
        const dx = (w + gap) / cols;
        const dy = (h + gap) / rows;
        for (let i = 0; i < n; i++) {
            const row = Math.floor(i / cols);
            const offset = (cols - Math.min(cols, n - row * cols)) / 2;
            tile(x + (i % cols + offset) * dx, y + row * dy, dx - gap, dy - gap);
        }
    }
    if (layout === 'Left') {
        tile(0, 0, 15, height);
        grid(count - 1, 1, 17, 0, 9, height, count > 4 ? 1 : 2);
    } else if (layout === 'Top') {
        tile(0, 0, width, 10);
        grid(count - 1, count - 1, 0, 12, width, 6);
    } else if (layout in SPACING) {
        grid(2, 2, 2, 1, 22, 16, SPACING[layout]);
    } else {
        const cols = {Horizontal: count, Vertical: 1, '2 columns': 2, '3 columns': 3};
        grid(count, cols[layout], 0, 0, width, height, count > 4 && layout === 'Vertical' ? 1 : 2);
    }
    return glyph;
}

export class CollagePanel extends ToolButtons {
    constructor(options, actions, monitor) {
        super(new St.Widget({
            reactive: true, style: 'background-color: rgba(7, 10, 17, 0.73);',
            layout_manager: new Clutter.FixedLayout(),
        }));
        this.options = options;
        this._choices = [];
        this._monitor = monitor;
        this._scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        this.actor.set_size(...global.stage.get_size());
        this.box = box(this.actor, 'screenshotter-toolbar screenshotter-collage', {
            vertical: true, reactive: true,
        });
        const heading = box(this.box, 'screenshotter-dock');
        heading.add_child(icon('view-grid-symbolic'));
        heading.add_child(label('Collage', 'screenshotter-collage-title'));
        this._progress = label('', 'screenshotter-name');
        heading.add_child(this._progress);
        heading.add_child(new St.Widget({x_expand: true}));
        this._snap = this._button(heading, new St.Icon({gicon: toolIcon('snap'), icon_size: 17}),
            'Snap to guides', '', () => {
                options.snapping = !options.snapping;
                this._snap.checked = options.snapping;
            }, 'icon-button', 'Snap to guides · Hold Shift to bypass');
        this._arrange = this._button(heading, icon('document-revert-symbolic'), 'Reset positions', '', () => {
            options.freeform = null;
            this.update();
        });
        this._reset = this._button(heading, captioned(icon('view-restore-symbolic'), ''),
            'Reset shot size', '', () => {
                options.scales.delete(options.shots[this._selected]);
                this.update();
            }, 'action screenshotter-style-button');
        this._size = label('', 'screenshotter-size');
        heading.add_child(this._size);
        this._buildCanvasEditor(heading);
        this._button(heading, icon('window-close-symbolic'), 'Close collage', 'Esc', actions.cancel);

        this._stage = new St.Widget({
            layout_manager: new Clutter.BinLayout(), style_class: 'screenshotter-collage-preview',
            clip_to_allocation: true,
        });
        this._image = new St.Widget({
            x_align: CENTER, y_align: CENTER, layout_manager: new Clutter.FixedLayout(), accessible_name: 'Collage canvas',
        });
        this._boundary = new St.Widget({style_class: 'screenshotter-free-boundary'});
        this._image.add_child(this._boundary);
        this._tiles = options.shots.map((_, i) => {
            const tile = new St.Widget({
                reactive: true, track_hover: true, style_class: 'screenshotter-preview-shot',
                accessible_name: `Preview shot ${i + 1}`,
            });
            tile.connect('button-press-event', (_actor, event) => this._pressShot(i, event));
            this._image.add_child(tile);
            return tile;
        });
        this._resizing = new St.Widget({visible: false, style_class: 'screenshotter-resize-preview'});
        this._image.add_child(this._resizing);
        this._guideX = new St.Widget({visible: false, style_class: 'screenshotter-guide', accessible_name: 'Vertical guide'});
        this._guideY = new St.Widget({visible: false, style_class: 'screenshotter-guide', accessible_name: 'Horizontal guide'});
        this._image.add_child(this._guideX);
        this._image.add_child(this._guideY);
        this._handles = new Map();
        for (const corner of ['NW', 'NE', 'SW', 'SE']) {
            const grip = new St.Widget({
                reactive: true, track_hover: true, visible: false, layout_manager: new Clutter.BinLayout(),
                accessible_name: `Resize shot ${corner}`, style_class: 'screenshotter-resize-grip',
                width: 16 * this._scale, height: 16 * this._scale,
            });
            grip.add_child(new St.Widget({
                x_align: CENTER, y_align: CENTER, style_class: 'screenshotter-resize-dot',
            }));
            grip.connect('button-press-event', (_actor, event) => this._pressCorner(corner, event));
            this._image.add_child(grip);
            this._handles.set(grip, corner);
        }
        this._stage.add_child(this._image);
        this.box.add_child(this._stage);
        this._buildOrder(actions);

        const dock = box(this.box, 'screenshotter-dock');
        const numbers = box(dock, 'screenshotter-segment', {y_align: CENTER});
        for (const n of [2, 3, 4, 5, 6])
            this._choice(numbers, 'count', n, label(String(n)), `${n} screenshots`, 'count');
        divider(dock);
        const diagrams = box(dock, 'screenshotter-group', {x_expand: true, x_align: CENTER});
        for (const layout of layouts(6))
            this._choice(diagrams, 'layout', layout, new St.Widget(), layout, 'diagram');
        divider(dock);
        this._styleButton = this._button(dock, captioned(swatch(options.background), 'Style'),
            'Collage style', '', () => {
                this._style.visible = !this._style.visible;
                this.update();
            }, 'action screenshotter-style-button');
        this._buildStyle();
        this.box.set_child_below_sibling(this._style, dock);

        const footer = box(this.box, 'screenshotter-dock');
        const formats = box(footer, 'screenshotter-segment', {y_align: CENTER});
        for (const format of ['PNG', 'JPEG'])
            this._choice(formats, 'format', format, label(format), format, 'format');
        footer.add_child(new St.Widget({x_expand: true}));
        this._switch = this._button(footer, captioned(icon('focus-windows-symbolic'), 'Switch apps'),
            'Switch apps', '', actions.pause, 'secondary', 'Switch apps · Ctrl+Print to resume');
        this._next = this._button(footer, captioned(icon('camera-photo-symbolic'), ''),
            'Capture next', 'Enter', () => actions.capture(options.shots.length), 'save');
        this._copy = this._button(footer, captioned(icon('edit-copy-symbolic'), 'Copy'),
            'Copy PNG', actions.copyKeys ? 'Ctrl+C' : '', () => actions.export(false, true), 'secondary');
        this._save = this._button(footer, captioned(icon('document-save-symbolic'), ''),
            'Save collage', 'Enter', () => actions.export(true, false), 'save');
        this.actor.add_child(this.hint);
        this.positionHint({left: monitor.x, top: monitor.y, right: monitor.x + monitor.width, byButton: true});
    }

    _buildCanvasEditor(heading) {
        const glyph = new St.Icon({gicon: toolIcon('canvas'), icon_size: 17, y_align: CENTER});
        this._canvasButton = this._button(heading, captioned(glyph, ''), 'Canvas size', '', () => {
            if (this._canvasTray.visible) {
                this._closeCanvas(true);
                return;
            }
            this._style.hide();
            this._originalCanvas = this.options.canvas;
            this._originalPositions = this.options.freeform;
            this._baseSize = exportPlan(this.options);
            this._ratio = this.options.canvas?.ratio;
            this._setDimensions(this._baseSize, !this.options.canvas);
            this._widthEntry.clutter_text.grab_key_focus();
            this._widthEntry.clutter_text.set_selection(0, -1);
        }, 'action screenshotter-style-button');
        this._canvasTray = box(this.box, 'screenshotter-panels screenshotter-canvas-tray', {
            visible: false, reactive: true,
        });
        const tray = this._canvasTray;
        const field = axis => {
            const entry = new St.Entry({
                style_class: 'screenshotter-dimension', accessible_name: 'Canvas ' + axis,
                hint_text: axis, can_focus: true, y_align: CENTER,
            });
            // Only the focused field should communicate with the input method.
            const text = entry.clutter_text;
            text.editable = false;
            text.connect('key-focus-in', () => {
                text.editable = true;
            });
            text.connect('key-focus-out', () => {
                text.editable = false;
            });
            text.connect('text-changed', () => {
                if (this._settingDimensions || !this.editingCanvas)
                    return;
                const value = this._readDimension(entry);
                if (this._ratio && value > 0 && Number.isFinite(value)) {
                    const fromWidth = axis === 'width';
                    const other = fromWidth ? this._heightEntry : this._widthEntry;
                    const linked = fromWidth ? value / this._ratio : value * this._ratio;
                    this._settingDimensions = true;
                    other.set_text(String(Math.max(1, Math.round(linked))));
                    this._settingDimensions = false;
                }
                const width = this._readDimension(this._widthEntry);
                const height = this._readDimension(this._heightEntry);
                if (!canvasError(width, height))
                    this._baseSize = {width, height};
                this._previewCanvas(width, height);
            });
            tray.add_child(entry);
            return entry;
        };
        this._widthEntry = field('width');
        this._link = this._button(tray, new St.Icon({gicon: toolIcon('link'), icon_size: 17}),
            'Lock aspect ratio', '', () => {
                const width = this._readDimension(this._widthEntry);
                const height = this._readDimension(this._heightEntry);
                this._ratio = this._ratio ? null : width / height;
                this._previewCanvas(width, height);
            }, 'icon-button', () => this._ratio ? 'Unlock aspect ratio' : 'Lock aspect ratio');
        this._heightEntry = field('height');
        tray.add_child(label('px', 'screenshotter-size'));
        this._button(tray, icon('object-flip-horizontal-symbolic'), 'Swap width and height', '', () => {
            const width = this._readDimension(this._heightEntry);
            const height = this._readDimension(this._widthEntry);
            if (!canvasError(width, height)) {
                if (this._ratio)
                    this._ratio = 1 / this._ratio;
                this._setDimensions({width, height});
            }
        });
        divider(tray);
        this._presets = new Map();
        for (const ratio of ['16:9', '4:3', '1:1']) {
            const button = this._button(tray, label(ratio), ratio, '', () => {
                const {width, height} = this._baseSize;
                const size = presetSize(width, height, ratio);
                this._ratio = size.width / size.height;
                this._setDimensions(size);
            }, 'ratio', 'Fit canvas to ' + ratio);
            this._presets.set(ratio, button);
        }
        tray.add_child(new St.Widget({x_expand: true}));
        this._auto = this._button(tray, icon('view-restore-symbolic'), 'Automatic canvas', '', () => {
            const freeform = this._originalPositions?.fit ? null : this._originalPositions;
            const auto = exportPlan({...this.options, canvas: null, freeform});
            this._baseSize = auto;
            this._ratio = null;
            this._setDimensions(auto, true);
        });
        this._apply = this._button(tray, icon('object-select-symbolic'), 'Apply canvas size', 'Enter',
            () => this._closeCanvas(true), 'icon-button screenshotter-canvas-apply');
    }

    _readDimension(entry) {
        const text = entry.get_text().trim();
        return /^\d+$/.test(text) ? Number(text) : NaN;
    }

    _setDimensions({width, height}, auto = false) {
        this._settingDimensions = true;
        this._widthEntry.set_text(String(width));
        this._heightEntry.set_text(String(height));
        this._settingDimensions = false;
        this._canvasTray.show();
        this._previewCanvas(width, height, auto);
    }

    _previewCanvas(width, height, auto = false) {
        const error = canvasError(width, height);
        enable(this._apply, !error);
        enable(this._link, !error || Boolean(this._ratio));
        this._link.checked = Boolean(this._ratio);
        this._auto.checked = auto;
        for (const [ratio, button] of this._presets) {
            const [w, h] = ratio.split(':').map(Number);
            button.checked = !auto && !error && (this._ratio === w / h || width * h === height * w);
        }
        if (error) {
            this.status(error);
            return;
        }
        this.options.canvas = auto ? null : {width, height, ratio: this._ratio};
        this.options.freeform = auto && this._originalPositions?.fit ? null : this._originalPositions;
        this.update();
    }

    _closeCanvas(apply) {
        if (apply && !this._apply.reactive)
            return false;
        if (!apply) {
            this.options.canvas = this._originalCanvas;
            this.options.freeform = this._originalPositions;
        }
        this._originalPositions = null;
        this._canvasButton.grab_key_focus();
        this._canvasTray.hide();
        this.update();
        return true;
    }

    _canvasEvent(event) {
        if (event.type() === Clutter.EventType.KEY_PRESS) {
            const key = event.get_key_symbol();
            if (key === Clutter.KEY_Tab || key === Clutter.KEY_ISO_Left_Tab) {
                const reverse = event.get_state() & Clutter.ModifierType.SHIFT_MASK;
                const direction = reverse ? St.DirectionType.TAB_BACKWARD : St.DirectionType.TAB_FORWARD;
                this._canvasTray.navigate_focus(global.stage.get_key_focus(), direction, true);
                return true;
            }
            if (key === Clutter.KEY_Escape)
                return this._closeCanvas(false);
            if (key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter) {
                this._closeCanvas(true);
                return true;
            }
        } else if ([Clutter.EventType.BUTTON_PRESS, Clutter.EventType.TOUCH_BEGIN].includes(event.type())) {
            const target = global.stage.get_event_actor(event);
            for (const entry of [this._widthEntry, this._heightEntry]) {
                if (entry.contains(target))
                    entry.clutter_text.grab_key_focus();
            }
            if (!this._canvasTray.contains(target) && !this._canvasButton.contains(target))
                return !this._closeCanvas(true);
        }
        return false;
    }

    get editingCanvas() {
        return this._canvasTray.visible;
    }

    _buildOrder(actions) {
        const {shots} = this.options;
        this._order = box(this.box, 'screenshotter-filmstrip');
        this._thumbnails = new Map();
        this._slots = shots.map((shot, i) => {
            this._thumbnails.set(shot, scaledShot(shot, 48 * this._scale, 30 * this._scale));
            const image = new St.Widget({x_align: CENTER, y_align: CENTER});
            return this._button(this._order, image, `Shot ${i + 1}`, '', () => this._select(i), 'thumbnail');
        });
        this._order.add_child(new St.Widget({x_expand: true}));
        this._earlier = this._button(this._order, icon('go-previous-symbolic'), 'Move earlier', '',
            () => this._swap(this._selected - 1), 'icon-button', () => this._free ? 'Move backward' : 'Move earlier');
        this._later = this._button(this._order, icon('go-next-symbolic'), 'Move later', '',
            () => this._swap(this._selected + 1), 'icon-button', () => this._free ? 'Move forward' : 'Move later');
        divider(this._order);
        this._button(this._order, icon('view-refresh-symbolic'), 'Retake', '', () => actions.capture(this._selected));
        this._button(this._order, icon('user-trash-symbolic'), 'Remove', '', () => {
            this._thumbnails.delete(shots[this._selected]);
            shots.splice(this._selected, 1);
            this.update();
        });
    }

    _buildStyle() {
        this._style = box(this.box, 'screenshotter-panels screenshotter-collage-style', {visible: false});
        for (const name of Object.keys(BACKGROUNDS))
            this._choice(this._style, 'background', name, swatch(name), name, 'swatch');
        divider(this._style);
        for (const value of Object.keys(SPACING))
            this._choice(this._style, 'spacing', value, diagram(value, 2, this._scale), value, 'diagram');
        divider(this._style);
        const frame = new St.Icon({gicon: toolIcon('frame'), icon_size: 20});
        this._frame = this._button(this._style, frame, 'Border & shadow', '', () => {
            this.options.frame = !this.options.frame;
            this.update();
        });
    }

    _choice(parent, key, value, glyph, name, kind) {
        const control = this._button(parent, glyph, name, '', () => {
            const settings = this.options;
            settings[key] = value;
            if (!layouts(settings.count).includes(settings.layout))
                settings.layout = 'Horizontal';
            if (settings.background === 'Clear') {
                if (key === 'format' && value === 'JPEG')
                    settings.background = 'Paper';
                else
                    settings.format = 'PNG';
            }
            this.update();
        }, kind, key === 'spacing' ? `${value === 'None' ? 'No' : value} spacing`
            : key === 'background' && value === 'Clear' ? 'Transparent background'
            : key === 'layout' && ['Left', 'Top'].includes(value) ? `First shot · ${value}` : name);
        this._choices.push({key, value, control});
    }

    closeStyle() {
        if (!this._style.visible)
            return false;
        this._style.hide();
        this._styleButton.grab_key_focus();
        this.update();
        return true;
    }

    _select(index) {
        this._selected = index;
        this.status(this._dimensions);
        for (const [i, tile] of this._tiles.entries()) {
            if (this._free && index === i)
                tile.add_style_class_name('screenshotter-free-selected');
            else
                tile.remove_style_class_name('screenshotter-free-selected');
        }
        this._slots.forEach((slot, i) => {
            slot.visible = i < this.options.shots.length;
            slot.checked = index === i;
        });
        const {shots, scales} = this.options;
        const scale = scales.get(shots[index]) ?? 1;
        this._reset.visible = scale !== 1 && !this.editingCanvas;
        this._reset.child.get_last_child().text = `${Math.round(scale * 100)}%`;
        this._placeHandles();
        enable(this._earlier, index > 0);
        enable(this._later, index + 1 < this.options.shots.length);
    }

    _swap(target) {
        const {shots} = this.options;
        const i = this._selected;
        if (target < 0 || target >= shots.length || i === target)
            return;
        if (this._free) {
            const plan = collagePlan(this.options);
            placeShot(this.options, plan, i, plan.cells[i]);
        }
        [shots[i], shots[target]] = [shots[target], shots[i]];
        this.update(target);
    }

    get _free() {
        return this.options.layout === 'Freeform';
    }

    nudge([dx, dy], step) {
        if (!this._free || this._selected < 0)
            return false;
        const plan = collagePlan(this.options);
        const {cell} = moveShot(plan, this._selected, this.options.shots.length, dx * step, dy * step);
        placeShot(this.options, plan, this._selected, cell);
        this.update();
        this.status(`X ${cell.x}   Y ${cell.y} px`);
        return true;
    }

    _showGuide(actor, coordinate, vertical) {
        actor.visible = coordinate !== null;
        if (!actor.visible)
            return;
        const {width, height} = this._image;
        const length = vertical ? width : height;
        const span = vertical ? this._drag.plan.width : this._drag.plan.height;
        const offset = Math.min(length - this._scale, Math.round(coordinate * length / span));
        actor.set_position(vertical ? offset : 0, vertical ? 0 : offset);
        actor.set_size(vertical ? this._scale : width, vertical ? height : this._scale);
    }

    _moveFree(x, y, bypass) {
        const drag = this._drag;
        const {plan} = drag;
        const [width, height] = this._image.get_transformed_size();
        const dx = (x - drag.x) * plan.width / width;
        const dy = (y - drag.y) * plan.height / height;
        if (!drag.position) {
            if (Math.hypot(x - drag.x, y - drag.y) < 2 * this._scale)
                return;
            // Paint the stationary layers once. Only the moving texture and
            // guides need to change on each pointer event.
            const {image} = renderPreview(this.options, this._previewWidth, this._previewHeight, this._selected);
            this._image.content = imageContent(image);
            const shot = this.options.shots[this._selected];
            const cell = this._cells[this._selected];
            this._resizing.content = imageContent(shot.scale_simple(cell.width, cell.height, GdkPixbuf.InterpType.BILINEAR));
            this._resizing.set_size(cell.width, cell.height);
            this._resizing.add_style_class_name('screenshotter-moving-shot');
            this._tiles[this._selected].hide();
            this._resizing.show();
        }
        const tolerance = this.options.snapping && !bypass ? 6 * this._scale * plan.width / width : -1;
        const {cell, guideX, guideY} = moveShot(plan, this._selected, this.options.shots.length, dx, dy, tolerance);
        drag.position = cell;
        const left = Math.round(cell.x * this._image.width / plan.width);
        const top = Math.round(cell.y * this._image.height / plan.height);
        this._resizing.set_position(left, top);
        this._placeHandles({...this._cells[this._selected], x: left, y: top});
        this._showGuide(this._guideX, guideX, true);
        this._showGuide(this._guideY, guideY, false);
        this.status(`X ${cell.x}   Y ${cell.y} px`);
    }

    cursorEdge(actor) {
        if (this._drag)
            return this._drag.corner ?? 'move';
        if (this._handles.has(actor))
            return this._handles.get(actor);
        return (this._free || this.options.shots.length > 1) && this._tiles.includes(actor) ? 'move' : null;
    }

    _placeHandles(cell = this._cells?.[this._selected]) {
        for (const [grip, corner] of this._handles) {
            grip.visible = Boolean(cell);
            if (!cell)
                continue;
            // On tiny previews leave a central area free for drag-to-swap.
            const dx = Math.max(cell.width / 2, 12 * this._scale);
            const dy = Math.max(cell.height / 2, 12 * this._scale);
            const x = cell.x + cell.width / 2 + (corner.endsWith('E') ? dx : -dx);
            const y = cell.y + cell.height / 2 + (corner.startsWith('S') ? dy : -dy);
            grip.set_position(Math.round(x - grip.width / 2), Math.round(y - grip.height / 2));
        }
    }

    _pressCorner(corner, event) {
        if (event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        this._image.grab_key_focus();
        const [x, y] = event.get_coords();
        const [width, height] = this._tiles[this._selected].get_transformed_size();
        const {shots, scales} = this.options;
        const shot = shots[this._selected];
        const start = scales.get(shot) ?? 1;
        this._drag = {corner, x, y, width, height, shot, start, scale: start, status: this._size.text};
        if (this._free)
            this._drag.plan = collagePlan(this.options);
        this._reset.hide();
        return Clutter.EVENT_STOP;
    }

    _resizeTo(x, y) {
        const drag = this._drag;
        let scale = resizeScale(drag.start, drag.corner, drag.width, drag.height, x - drag.x, y - drag.y);
        const fit = drag.plan?.fit ?? 1;
        if (drag.plan?.fit) {
            const cell = drag.plan.cells[this._selected];
            const roomX = drag.corner.endsWith('W') ? cell.x + cell.width : drag.plan.width - cell.x;
            const roomY = drag.corner.startsWith('N') ? cell.y + cell.height : drag.plan.height - cell.y;
            const limit = Math.min(roomX / drag.shot.width, roomY / drag.shot.height) / fit;
            scale = Math.min(scale, Math.max(drag.start, limit));
        }
        if (scale === drag.scale)
            return;
        drag.scale = scale;
        const cell = this._cells[this._selected];
        // Scale a preview texture during motion. Repack the grid from the
        // original flattened pixels only after release.
        if (!this._resizing.visible) {
            this._resizing.content = scaledShot(drag.shot, this._stage.width, this._stage.height).content;
            this._resizing.show();
            this._tiles[this._selected].add_style_class_name('screenshotter-drag-source');
        }
        const {width, height} = shotSize(cell, scale / drag.start);
        const left = cell.x + (drag.corner.endsWith('W') ? cell.width - width : 0);
        const top = cell.y + (drag.corner.startsWith('N') ? cell.height - height : 0);
        this._resizing.set_position(left, top);
        this._resizing.set_size(width, height);
        this._placeHandles({x: left, y: top, width, height});
        const size = shotSize(drag.shot, scale * fit);
        this.status(`${Math.round(scale * 100)}% · ${size.width} × ${size.height} px`);
    }

    _pressShot(index, event) {
        if (event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        this._image.grab_key_focus();
        this._select(index);
        if (this._free || this.options.shots.length > 1) {
            const [x, y] = event.get_coords();
            this._drag = {x, y, status: this._size.text};
            if (this._free)
                this._drag.plan = collagePlan(this.options);
        }
        return Clutter.EVENT_STOP;
    }

    _targetAt(x, y) {
        // Pointer coordinates are in stage space, including compact panel scaling.
        return this._tiles.findIndex((tile, i) => {
            if (!tile.visible || i === this._selected)
                return false;
            const [left, top] = tile.get_transformed_position();
            const [width, height] = tile.get_transformed_size();
            return x >= left && x < left + width && y >= top && y < top + height;
        });
    }

    _dragTo(x, y, bypass) {
        const drag = this._drag;
        if (drag.corner) {
            this._resizeTo(x, y);
            return;
        }
        if (drag.plan) {
            this._moveFree(x, y, bypass);
            return;
        }
        if (!drag.ghost) {
            if (Math.hypot(x - drag.x, y - drag.y) < 5 * this._scale)
                return;
            const shot = this.options.shots[this._selected];
            drag.ghost = new St.Widget({
                ...scaledShot(shot, 132 * this._scale, 86 * this._scale),
                style_class: 'screenshotter-drag-ghost', opacity: 225,
            });
            this.actor.add_child(drag.ghost);
            this._placeHandles(null);
            this._tiles[this._selected].add_style_class_name('screenshotter-drag-source');
        }
        // Keep the pointer and the drop target visible even over small tiles.
        const offset = 10 * this._scale;
        drag.ghost.set_position(Math.round(x + offset), Math.round(y + offset));
        const target = this._targetAt(x, y);
        if (drag.target === target)
            return;
        this._tiles[drag.target]?.remove_style_class_name('screenshotter-drop-target');
        this._tiles[target]?.add_style_class_name('screenshotter-drop-target');
        drag.target = target;
        this.status(target < 0 ? 'Drag onto another shot' : `Swap with shot ${target + 1}`);
    }

    _finishDrag(point = null, bypass = false) {
        const drag = this._drag;
        if ((drag.corner || drag.plan) && point)
            this._dragTo(...point, bypass);
        this._drag = null;
        drag.ghost?.destroy();
        this._tiles[this._selected].remove_style_class_name('screenshotter-drag-source');
        this._tiles[drag.target]?.remove_style_class_name('screenshotter-drop-target');
        this.status(drag.status);
        if (drag.corner) {
            this._resizing.hide();
            this._resizing.content = null;
            if (point && drag.scale !== drag.start) {
                if (drag.plan) {
                    const before = drag.plan.cells[this._selected];
                    const size = shotSize(drag.shot, drag.scale * (drag.plan.fit ?? 1));
                    const x = before.x + (drag.corner.endsWith('W') ? before.width - size.width : 0);
                    const y = before.y + (drag.corner.startsWith('N') ? before.height - size.height : 0);
                    placeShot(this.options, drag.plan, this._selected, {...size, x, y});
                }
                this.options.scales.set(drag.shot, drag.scale);
                this.update();
            } else {
                this._select(this._selected);
            }
        } else if (drag.position) {
            this._resizing.remove_style_class_name('screenshotter-moving-shot');
            this._guideX.hide();
            this._guideY.hide();
            this._resizing.hide();
            this._resizing.content = null;
            if (point)
                placeShot(this.options, drag.plan, this._selected, drag.position);
            this.update();
        } else {
            this._placeHandles();
            if (point && drag.ghost)
                this._swap(this._targetAt(...point));
        }
    }

    handleDrag(event) {
        if ([Clutter.EventType.KEY_PRESS, Clutter.EventType.BUTTON_PRESS, Clutter.EventType.TOUCH_BEGIN]
            .includes(event.type()) && this.editingCanvas)
            return this._canvasEvent(event);
        if (!this._drag)
            return false;
        const bypass = event.get_state() & Clutter.ModifierType.SHIFT_MASK;
        switch (event.type()) {
        case Clutter.EventType.MOTION:
            this._dragTo(...event.get_coords(), bypass);
            return true;
        case Clutter.EventType.BUTTON_RELEASE:
            if (event.get_button() === Clutter.BUTTON_PRIMARY)
                this._finishDrag(event.get_coords(), bypass);
            return true;
        case Clutter.EventType.KEY_PRESS:
        case Clutter.EventType.KEY_RELEASE:
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                this._finishDrag();
            } else if (this._drag.position && [Clutter.KEY_Shift_L, Clutter.KEY_Shift_R].includes(event.get_key_symbol())) {
                const [x, y] = global.get_pointer();
                this._moveFree(x, y, event.type() === Clutter.EventType.KEY_PRESS);
            }
            return true;
        case Clutter.EventType.BUTTON_PRESS:
        case Clutter.EventType.TOUCH_BEGIN:
            return true;
        default:
            return false;
        }
    }

    status(message) {
        this._size.text = message;
        this._canvasButton.child.get_last_child().text = message;
    }

    update(selected = this._selected ?? this.options.shots.length - 1) {
        const {shots, count, format, frame, spacing, background} = this.options;
        const done = shots.length === count;
        this._progress.text = `${shots.length} of ${count} shots`;
        const plan = exportPlan(this.options);
        this._dimensions = done || this._free ? `${plan.scaled ? 'Scaled · ' : ''}${plan.width} × ${plan.height} px` : '';
        this._size.visible = !this._free;
        this._canvasButton.visible = this._free;
        this._canvasButton.checked = this.editingCanvas;
        this._order.visible = shots.length > 0;
        this._snap.visible = this._arrange.visible = this._free;
        this._snap.checked = this.options.snapping;
        enable(this._arrange, Boolean(this.options.freeform));
        if (this._free)
            this._image.add_style_class_name('screenshotter-free-board');
        else
            this._image.remove_style_class_name('screenshotter-free-board');
        shots.forEach((shot, i) => {
            const {width, height, content} = this._thumbnails.get(shot);
            const image = this._slots[i].child;
            image.content = content;
            image.set_size(width, height);
        });
        this._select(Math.min(selected, shots.length - 1));
        for (const {key, value, control} of this._choices) {
            control.checked = this.options[key] === value;
            if (key === 'layout') {
                control.visible = layouts(count).includes(value);
                if (control.visible && this._lastCount !== count)
                    control.child = diagram(value, count, this._scale);
            }
            if (key === 'count')
                enable(control, value >= shots.length);
        }
        this._lastCount = count;
        this._frame.checked = frame && spacing !== 'None';
        enable(this._frame, spacing !== 'None');
        this._styleButton.checked = this._style.visible;
        this._styleButton.child = captioned(swatch(background), 'Style');
        this._switch.visible = this._next.visible = !done;
        this._save.visible = this._copy.visible = done;
        this._save.child.get_last_child().text = `Save ${format}`;
        this._next.child.get_last_child().text = `Capture shot ${shots.length + 1}`;
        this._preview();
        this._scheduleHint();
    }

    _preview() {
        const monitor = this._monitor;
        const scale = this._scale;
        const width = 600 * scale;
        this.box.width = width;
        this._image.set_size(0, 0);
        this._stage.height = 0;
        const controls = this.box.get_preferred_height(width)[1];
        // Keep the Style toggle under the pointer as its tray opens.
        const spacing = this.box.get_theme_node().get_length('spacing');
        const tray = this._style.get_preferred_height(width)[1] + spacing;
        const canvasTray = this._canvasTray.get_preferred_height(width)[1] + spacing;
        const fixed = controls - (this.editingCanvas ? canvasTray : this._style.visible ? tray : 0);
        const minimumHeight = fixed + Math.max(tray, canvasTray) + 120 * scale;
        const zoom = Math.min(1, (monitor.width - 24) / width, (monitor.height - 36) / minimumHeight);
        this.box.set_scale(zoom, zoom);
        const height = Math.min(fixed + 310 * scale, (monitor.height - 36) / zoom);
        this._stage.height = height - controls;
        this._previewWidth = width - 64 * scale;
        this._previewHeight = this._stage.height - 28 * scale;
        const {image, cells} = renderPreview(this.options, this._previewWidth, this._previewHeight);
        this._tiles.forEach((tile, i) => {
            const cell = cells[i];
            tile.visible = Boolean(cell);
            if (cell) {
                tile.set_position(cell.x, cell.y);
                tile.set_size(cell.width, cell.height);
            }
        });
        this._boundary.visible = this._free;
        this._boundary.set_position(-1, -1);
        this._boundary.set_size(image.width + 2, image.height + 2);
        this._cells = cells;
        this._placeHandles();
        this._image.content = imageContent(image);
        this._image.set_size(image.width, image.height);
        this.box.set_position(Math.round(monitor.x + (monitor.width - width * zoom) / 2),
            Math.round(monitor.y + (monitor.height - height * zoom) / 2));
    }
}
