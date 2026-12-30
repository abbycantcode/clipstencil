/* SPDX-License-Identifier: GPL-2.0-or-later */
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {adjustCrop, cropHandleAt, cropHandles} from './crop.js';
import {bendPoint, isRegion, isShape, markBounds, markContains, markHandles, markHitsCrop, nextStep, paintMarks,
    rectBetween, remapMark, renderPixbuf, resizeMark, snapEndpoint, textFont,
    DEFAULT_FONT, TOOLS} from './marks.js';
import {boardPadding, encodeImage, flattenPixbuf, pixelBounds, pixelRedactions} from './png.js';
import {newCollage, renderCollage} from './collage.js';
import {CollagePanel} from './collagePanel.js';
import {Toolbar} from './toolbar.js';

const TITLE = 'Clipstencil';
const MAX_HISTORY = 64;
const DEFAULT_STYLE = {color: '#ed333b', width: 4, fill: false, font: DEFAULT_FONT};
const NUDGE = new Map([
    [Clutter.KEY_Left, [-1, 0]], [Clutter.KEY_Right, [1, 0]],
    [Clutter.KEY_Up, [0, -1]], [Clutter.KEY_Down, [0, 1]],
]);
const PADDING = 10;
const RESIZE_CURSORS = {
    N: Meta.Cursor.NORTH_RESIZE, S: Meta.Cursor.SOUTH_RESIZE,
    E: Meta.Cursor.EAST_RESIZE, W: Meta.Cursor.WEST_RESIZE,
    NW: Meta.Cursor.NW_RESIZE, NE: Meta.Cursor.NE_RESIZE,
    SW: Meta.Cursor.SW_RESIZE, SE: Meta.Cursor.SE_RESIZE,
    move: Meta.Cursor.MOVE_OR_RESIZE_WINDOW,
};

function dimensions(rect) {
    return [rect.right - rect.left, rect.bottom - rect.top];
}

function place(actor, rect) {
    actor.set_position(rect.left, rect.top);
    actor.set_size(...dimensions(rect));
}

function clamp(value, start, end) {
    return Math.min(end, Math.max(start, value));
}

function within([x, y], bounds, margin = 0) {
    return x >= bounds.left - margin && x <= bounds.right + margin
        && y >= bounds.top - margin && y <= bounds.bottom + margin;
}

function hasInk(layer) {
    const width = layer.get_width() * 4;
    const stride = layer.get_rowstride();
    const pixels = layer.get_pixels();
    for (let row = 0; row < layer.get_height() * stride; row += stride) {
        for (let offset = 3; offset < width; offset += 4) {
            if (pixels[row + offset])
                return true;
        }
    }
    return false;
}

async function saveImage(bytes, directory, prefix, format, cancellable) {
    const pictures = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES)
        ?? GLib.get_home_dir();
    const path = directory || GLib.build_filenamev([pictures, 'Screenshots']);
    if (!GLib.path_is_absolute(path))
        throw new Error('Set an absolute screenshot folder path');
    if (GLib.mkdir_with_parents(path, 0o700) !== 0)
        throw new Error('Could not open the screenshot folder');
    const folder = Gio.File.new_for_path(path);
    const time = GLib.DateTime.new_now_local().format('%Y-%m-%d %H-%M-%S');
    const id = GLib.uuid_string_random().slice(0, 8);
    const label = [...prefix.replace(/[/\\\u0000-\u001f\u007f]/g, '-').trim()].slice(0, 36).join('') || 'Screenshot';
    const file = folder.get_child(`${label} ${time} ${id}.${format === 'JPEG' ? 'jpg' : 'png'}`);
    await new Promise((resolve, reject) => {
        file.replace_contents_bytes_async(bytes, null, false, Gio.FileCreateFlags.PRIVATE,
            cancellable, (source, result) => {
                try {
                    source.replace_contents_finish(result);
                    resolve();
                } catch (error) {
                    reject(error);
                }
            });
    });
    return file;
}

export class CaptureSession {
    constructor(settings, onClose) {
        this._settings = settings;
        this._onClose = onClose;
        this._cancellable = new Gio.Cancellable();
        this._marks = [];
        this._undo = [];
        this._redo = [];
        this._selected = -1;
        this._tool = 'redact';
        this._requireEdit = settings.get_boolean('require-edit');
        this._board = settings.get_boolean('background-board');
        this._style = {...DEFAULT_STYLE};
        this._monitorSignal = Main.layoutManager.connect('monitors-changed', () => this.destroy());
        this._sessionSignal = Main.sessionMode.connect('updated', () => {
            if (Main.sessionMode.isLocked)
                this.destroy();
        });
    }

    async open() {
        this.paused = false;
        const [content, scale] = await new Shell.Screenshot().screenshot_stage_to_content();
        if (this._cancellable.is_cancelled())
            return;
        if (!content || !Number.isFinite(scale) || scale <= 0)
            throw new Error('Could not freeze the screen');

        const [width, height] = global.stage.get_size();
        this._screen = {left: 0, top: 0, right: width, bottom: height};
        this._texture = content.get_texture();
        this._imageWidth = this._texture.get_width();
        this._imageHeight = this._texture.get_height();
        this._scaleX = this._imageWidth / width;
        this._scaleY = this._imageHeight / height;
        this._scale = scale;
        this._overlay = new St.Widget({
            name: 'screenshotter-overlay', accessible_name: 'Screenshot editor',
            reactive: true, can_focus: true, layout_manager: new Clutter.FixedLayout(),
        });
        place(this._overlay, this._screen);
        Main.layoutManager.uiGroup.add_child(this._overlay);
        const backdrop = new St.Widget({content});
        this._overlay.add_child(backdrop);
        place(backdrop, this._screen);

        this._shades = Array.from({length: 4}, () => this._addActor('screenshotter-shade'));
        this._preview = new St.DrawingArea({visible: false});
        this._overlay.add_child(this._preview);
        this._preview.connect('repaint', () => this._paint());
        this._outline = this._addActor('screenshotter-selection');
        this._selection = this._addActor('screenshotter-object-selection');
        this._handles = Array.from({length: 3}, () => this._addActor('screenshotter-handle'));
        this._cropHandles = Array.from({length: 8}, () => this._addActor('screenshotter-crop-handle'));
        this._readout = new St.Label({visible: false, style_class: 'screenshotter-readout'});
        this._overlay.add_child(this._readout);
        this._canvas = new St.Widget({reactive: true});
        place(this._canvas, this._screen);
        this._overlay.add_child(this._canvas);

        this._createToolbar();

        Main.layoutManager.emit('system-modal-opened');
        const grab = Main.pushModal(this._overlay, {actionMode: Shell.ActionMode.SYSTEM_MODAL});
        if (grab.get_seat_state() !== Clutter.GrabState.ALL) {
            Main.popModal(grab);
            throw new Error('Could not take focus for the capture overlay');
        }
        this._grab = grab;
        this._overlay.grab_key_focus();
        this._overlay.connect('key-press-event', (_actor, event) => this._onKey(event));
        this._overlay.connect('captured-event', (_actor, event) => {
            if (this._panel && this._exporting && [Clutter.EventType.BUTTON_PRESS,
                Clutter.EventType.KEY_PRESS, Clutter.EventType.TOUCH_BEGIN].includes(event.type()))
                return Clutter.EVENT_STOP;
            if (event.type() === Clutter.EventType.MOTION)
                this._updateCursor(event.get_coords(), global.stage.get_event_actor(event));
            if (this._panel?.handleDrag(event)) {
                if (event.type() !== Clutter.EventType.MOTION) {
                    const [x, y] = global.get_pointer();
                    this._updateCursor([x, y], global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y));
                }
                return Clutter.EVENT_STOP;
            }
            return this._textKey(event);
        });
        this._canvas.connect('button-press-event', (_actor, event) => this._onPress(event));
        this._canvas.connect('motion-event', (_actor, event) => this._onMotion(event));
        this._canvas.connect('button-release-event', (_actor, event) => this._onRelease(event));
        this._refresh();
    }

    _createToolbar() {
        this._toolbar = new Toolbar({
            fullScreen: () => this._fullScreen(),
            tool: id => this._changeTool(id),
            style: change => this._changeStyle(change),
            layout: () => this._refresh(),
            fill: () => this._toggleFill(),
            undo: () => this._restore(this._undo, this._redo),
            redo: () => this._restore(this._redo, this._undo),
            duplicate: () => this._duplicate(),
            remove: () => this._remove(),
            edit: () => this._editLabel(),
            save: () => this._confirm(),
            copy: () => this._export(false, true),
            collage: () => this._startCollage(),
            cancel: () => this._cancelShot(),
        }, this._settings.get_boolean('clipboard-shortcuts'));
        this._overlay.add_child(this._toolbar.actor);
        this._overlay.add_child(this._toolbar.hint);
        this._toolbar.status.connect('button-press-event', (actor, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY || global.stage.get_event_actor(event) !== actor
                || this._gesture || this._exporting)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            const toolbar = this._toolbar.actor;
            this._toolbarDrag = {dx: toolbar.x - x, dy: toolbar.y + this._panelOffset - y};
            return Clutter.EVENT_STOP;
        });
        this._toolbar.status.connect('motion-event', (_actor, event) => {
            if (!this._toolbarDrag)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            this._toolbarPosition = {x: x + this._toolbarDrag.dx, y: y + this._toolbarDrag.dy};
            this._positionToolbar();
            return Clutter.EVENT_STOP;
        });
        this._toolbar.status.connect('button-release-event', (_actor, event) => {
            if (!this._toolbarDrag || event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            this._toolbarDrag = null;
            return Clutter.EVENT_STOP;
        });
    }

    _startCollage() {
        if (this._exporting || this._gesture || this._collage)
            return;
        this._collage = newCollage(this._board);
        this._slot = 0;
        if (this._crop)
            this._confirm();
        else
            this._review();
    }

    _cancelShot() {
        if (this._exporting)
            return;
        if (this._collage)
            this._review();
        else
            this.destroy();
    }

    _review() {
        this._finishText(false, {refresh: false});
        this._crop = this._initialCrop = this._toolbarPosition = null;
        this._marks = [];
        this._undo = [];
        this._redo = [];
        this._selected = -1;
        this._tool = 'redact';
        this._hideTools = false;
        this._toolbar.closePanel();
        this._refresh();
        this._toolbar.actor.hide();
        this._toolbar.hint.hide();
        this._overlay.grab_key_focus();
        const [x, y] = global.get_pointer();
        this._panel = new CollagePanel(this._collage, {
            copyKeys: this._settings.get_boolean('clipboard-shortcuts'),
            cancel: () => this._cancelCollage(),
            capture: index => this._captureShot(index),
            pause: () => {
                this._slot = this._collage.shots.length;
                this._releaseOverlay();
                this.paused = true;
            },
            export: (save, copy) => this._export(save, copy),
        }, this._monitorAt(x, y));
        this._overlay.add_child(this._panel.actor);
        this._panel.update(this._slot);
        this._updateCursor([x, y], this._panel.actor);
    }

    _captureShot(index) {
        this._slot = index;
        this._panel.actor.destroy();
        this._panel = null;
        this._overlay.grab_key_focus();
        this._refresh();
    }

    _cancelCollage() {
        if (this._collage.shots.length) {
            this.destroy();
        } else {
            this._collage = null;
            this._captureShot(0);
        }
    }

    _addActor(styleClass) {
        const actor = new St.Widget({style_class: styleClass, visible: false});
        this._overlay.add_child(actor);
        return actor;
    }

    _record(marks, crop = this._crop) {
        this._undo.push({marks: this._marks, crop: this._crop});
        if (this._undo.length > MAX_HISTORY)
            this._undo.shift();
        this._redo = [];
        this._marks = marks;
        this._crop = crop;
    }

    _restore(from, to) {
        if (!from.length || this._gesture || this._textEntry || this._exporting)
            return;
        to.push({marks: this._marks, crop: this._crop});
        const {marks, crop} = from.pop();
        this._marks = marks;
        this._crop = crop;
        this._selected = -1;
        this._overlay.grab_key_focus();
        this._refresh();
    }

    _replace(index, mark) {
        this._record(this._marks.map((item, i) => i === index ? mark : item));
    }

    _add(mark) {
        this._record([...this._marks, mark]);
    }

    _fullScreen() {
        if (this._crop || this._gesture)
            return;
        const [px, py] = global.get_pointer();
        const {x, y, width, height} = this._monitorAt(px, py);
        this._crop = this._initialCrop = {left: x, top: y, right: x + width, bottom: y + height};
        this._overlay.grab_key_focus();
        this._refresh();
    }

    _duplicate() {
        const mark = this._targetMark();
        if (!mark || this._exporting || this._gesture || this._textEntry)
            return;
        const bounds = markBounds(mark);
        const dx = bounds.right + 16 > this._crop.right ? -16 : 16;
        const dy = bounds.bottom + 16 > this._crop.bottom ? -16 : 16;
        let duplicate = this._translate(mark, dx, dy);
        if (mark.tool === 'step')
            duplicate = {...duplicate, number: nextStep(this._marks)};
        this._add(duplicate);
        this._selectMark(this._marks.length - 1);
        this._toolbar.closePanel();
        this._overlay.grab_key_focus();
        this._refresh();
    }

    _remove() {
        if (!this._targetMark() || this._exporting || this._gesture || this._textEntry)
            return;
        this._record(this._marks.filter((_, index) => index !== this._selected));
        this._selected = -1;
        this._toolbar.closePanel();
        this._overlay.grab_key_focus();
        this._refresh();
    }

    _editLabel() {
        const mark = this._targetMark();
        if (mark?.tool !== 'text' || this._exporting || this._gesture || this._textEntry)
            return;
        this._toolbar.closePanel();
        this._openText(mark.points[0], this._selected);
        this._refresh();
    }

    _changeTool(tool) {
        if (this._gesture || this._exporting)
            return;
        this._finishText(true, {refresh: false});
        this._toolbar.closePanel();
        this._tool = tool;
        if (tool !== 'select')
            this._selected = -1;
        this._overlay.grab_key_focus();
        this._refresh();
    }

    _targetMark() {
        return this._tool === 'select' ? this._marks[this._selected] : null;
    }

    _selectMark(index) {
        this._tool = 'select';
        this._selected = index;
    }

    _changeStyle(change) {
        if (this._exporting || this._gesture)
            return;
        const mark = this._targetMark();
        if (this._textDraft) {
            this._textDraft.mark = {...this._textDraft.mark, ...change};
            this._textEntry.set_style(`font-family: ${textFont(this._textDraft.mark).family};`);
            this._textEntry.clutter_text.grab_key_focus();
        } else if (mark && !isRegion(mark.tool)) {
            this._replace(this._selected, {...mark, ...change});
        } else {
            this._style = {...this._style, ...change};
        }
        if (!this._textDraft)
            this._overlay.grab_key_focus();
        this._refresh();
    }

    _toggleFill() {
        const mark = this._targetMark();
        if (isShape(mark?.tool ?? this._tool))
            this._changeStyle({fill: !(mark ?? this._style).fill});
    }

    _point(event, limits) {
        const [x, y] = event.get_coords();
        return [clamp(x, limits.left, limits.right), clamp(y, limits.top, limits.bottom)];
    }

    _hit(point) {
        // Match the rendering order. Annotations are above spotlights, below masks.
        for (const layer of ['redact', 'annotation', 'spotlight']) {
            for (let index = this._marks.length - 1; index >= 0; index--) {
                const mark = this._marks[index];
                if ((isRegion(mark.tool) ? mark.tool : 'annotation') === layer && markContains(mark, point))
                    return index;
            }
        }
        return -1;
    }

    _handleAt([x, y]) {
        const current = this._targetMark();
        return current ? markHandles(current).findIndex(([hx, hy]) => Math.hypot(hx - x, hy - y) <= 8) : -1;
    }

    _selectableAt(point) {
        const index = this._hit(point);
        if (index >= 0)
            return index;
        // The interior of a selected outline is a drag target. Visible ink
        // still wins if it overlaps another mark inside the outline.
        const selected = this._targetMark();
        return selected && !selected.fill && isShape(selected.tool)
            && markContains({...selected, fill: true}, point) ? this._selected : -1;
    }

    _cropAction(point, modifiers) {
        if (!this._crop)
            return null;
        if (modifiers & Clutter.ModifierType.CONTROL_MASK && within(point, this._crop))
            return 'move';
        return cropHandleAt(this._crop, point);
    }

    _updateCursor(point, actor) {
        const gesture = this._gesture;
        let cursor = Meta.Cursor.DEFAULT;
        if (gesture) {
            if (gesture.edge)
                cursor = RESIZE_CURSORS[gesture.edge];
            else if (gesture.type !== 'transform')
                cursor = Meta.Cursor.CROSSHAIR;
            else if (gesture.handle < 0)
                cursor = Meta.Cursor.MOVE_OR_RESIZE_WINDOW;
            else
                cursor = Meta.Cursor.CROSSHAIR;
        } else if (this._panel) {
            cursor = RESIZE_CURSORS[this._panel.cursorEdge(actor)] ?? Meta.Cursor.DEFAULT;
        } else if (actor === this._toolbar.status || this._toolbarDrag) {
            cursor = Meta.Cursor.MOVE_OR_RESIZE_WINDOW;
        } else if (this._textEntry && actor && this._textEntry.contains(actor)) {
            cursor = Meta.Cursor.IBEAM;
        } else if (actor === this._canvas) {
            if (!this._crop || this._tool === 'crop') {
                cursor = RESIZE_CURSORS[this._cropAction(point, global.get_pointer()[2])] ?? Meta.Cursor.CROSSHAIR;
            } else if (within(point, this._crop)) {
                if (this._tool === 'text')
                    cursor = Meta.Cursor.IBEAM;
                else if (this._tool !== 'select')
                    cursor = Meta.Cursor.CROSSHAIR;
                else if (this._handleAt(point) >= 0)
                    cursor = Meta.Cursor.CROSSHAIR;
                else if (this._selectableAt(point) >= 0)
                    cursor = Meta.Cursor.MOVE_OR_RESIZE_WINDOW;
            }
        }
        if (cursor !== this._cursor) {
            this._cursor = cursor;
            global.display.set_cursor(cursor);
        }
    }

    _onPress(event) {
        if (event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        if (this._exporting || this._gesture)
            return Clutter.EVENT_STOP;
        this._finishText(true, {refresh: false});
        this._overlay.grab_key_focus();
        if (this._toolbar.closePanel())
            this._refresh();

        const cropping = !this._crop || this._tool === 'crop';
        if (!cropping && !within(event.get_coords(), this._crop))
            return Clutter.EVENT_STOP;
        const start = this._point(event, cropping ? this._screen : this._crop);

        if (cropping) {
            const edge = this._cropAction(start, event.get_state());
            this._gesture = {type: 'crop', start, edge, rect: edge ? this._crop : rectBetween(start, start)};
        } else if (this._tool === 'select') {
            const current = this._targetMark();
            const handle = this._handleAt(start);
            if (handle >= 0) {
                this._gesture = {type: 'transform', start, index: this._selected, original: current, handle};
            } else {
                this._selected = this._selectableAt(start);
                if (this._selected >= 0)
                    this._gesture = {type: 'transform', start, index: this._selected,
                        original: this._marks[this._selected], handle: -1};
            }
        } else if (this._tool === 'text') {
            const index = this._hit(start);
            this._openText(start, this._marks[index]?.tool === 'text' ? index : -1);
        } else if (this._tool === 'step') {
            const number = nextStep(this._marks);
            this._add({tool: 'step', points: [start], number, ...this._style});
        } else {
            const freehand = ['pen', 'highlighter'].includes(this._tool);
            const draft = {tool: this._tool, points: freehand ? [start] : [start, start], ...this._style};
            this._gesture = {type: freehand ? 'stroke' : 'draw', start, draft};
        }
        this._refresh();
        return Clutter.EVENT_STOP;
    }

    _translate(mark, dx, dy) {
        const bounds = markBounds(mark);
        const tx = dx && clamp(dx, this._crop.left - bounds.right + 1, this._crop.right - bounds.left - 1);
        const ty = dy && clamp(dy, this._crop.top - bounds.bottom + 1, this._crop.bottom - bounds.top - 1);
        return tx || ty ? remapMark(mark, (x, y) => [x + tx, y + ty]) : mark;
    }

    _nudge([x, y], distance) {
        const dx = x * distance;
        const dy = y * distance;
        if (this._tool === 'crop') {
            const crop = adjustCrop(this._crop, 'move', dx, dy, this._screen);
            if (crop.left !== this._crop.left || crop.top !== this._crop.top)
                this._record(this._marks, crop);
        } else {
            const mark = this._targetMark();
            const moved = this._translate(mark, dx, dy);
            if (moved !== mark)
                this._replace(this._selected, moved);
        }
        this._refresh();
    }

    _updateGesture(event) {
        const gesture = this._gesture;
        const end = this._point(event, gesture.type === 'crop' ? this._screen : this._crop);
        const [x, y] = gesture.start;
        const dx = end[0] - x;
        const dy = end[1] - y;
        if (gesture.type === 'crop') {
            gesture.rect = gesture.edge ? adjustCrop(this._crop, gesture.edge, dx, dy, this._screen)
                : rectBetween(gesture.start, end);
        } else if (gesture.type === 'transform') {
            if (gesture.handle >= 0) {
                gesture.draft = resizeMark(gesture.original, gesture.handle, end);
            } else {
                gesture.draft = this._translate(gesture.original, dx, dy);
            }
            gesture.changed = gesture.draft !== gesture.original && Math.hypot(dx, dy) >= 1;
        } else if (gesture.type === 'stroke') {
            const points = gesture.draft.points;
            const last = points.at(-1);
            if (Math.hypot(end[0] - last[0], end[1] - last[1]) >= 1.5)
                points.push(end);
        } else {
            let final = end;
            const {tool} = gesture.draft;
            if (event.get_state() & Clutter.ModifierType.SHIFT_MASK) {
                if (isShape(tool) || isRegion(tool)) {
                    const length = Math.min(Math.abs(dx), Math.abs(dy));
                    final = [x + Math.sign(dx) * length, y + Math.sign(dy) * length];
                } else if (tool === 'line' || tool === 'arrow') {
                    final = snapEndpoint(gesture.start, end, this._crop);
                }
            }
            gesture.draft.points = [gesture.start, final];
            if (tool === 'curve') {
                let control = bendPoint(gesture.start, final);
                if (!within(control, this._crop))
                    control = [x + final[0] - control[0], y + final[1] - control[1]];
                gesture.draft.points.push([
                    clamp(control[0], this._crop.left, this._crop.right),
                    clamp(control[1], this._crop.top, this._crop.bottom),
                ]);
            }
        }
    }

    _onMotion(event) {
        if (!this._gesture)
            return Clutter.EVENT_PROPAGATE;
        this._updateGesture(event);
        this._updateCanvas();
        return Clutter.EVENT_STOP;
    }

    _onRelease(event) {
        if (!this._gesture || event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        this._updateGesture(event);
        const {type, rect, index, draft, changed, edge} = this._gesture;
        this._gesture = null;
        if (type === 'crop') {
            if (dimensions(rect).every(value => value >= 2)) {
                if (!this._crop)
                    this._crop = this._initialCrop = rect;
                else if (Object.keys(rect).some(key => rect[key] !== this._crop[key]))
                    this._record(this._marks, rect);
                this._selected = -1;
                if (!edge)
                    this._tool = 'redact';
            }
        } else if (type === 'transform' && changed && this._validMark(draft)) {
            this._replace(index, draft);
        } else if (type !== 'transform' && this._validMark(draft)) {
            this._add(draft);
            if (isShape(draft.tool) || ['line', 'arrow', 'curve', 'spotlight'].includes(draft.tool))
                this._selectMark(this._marks.length - 1);
        }
        this._refresh();
        return Clutter.EVENT_STOP;
    }

    _validMark(mark) {
        if (isShape(mark.tool) || isRegion(mark.tool))
            return dimensions(markBounds(mark)).every(value => value >= 1);
        if (mark.points.length === 1)
            return ['pen', 'highlighter', 'step', 'text'].includes(mark.tool);
        return mark.points.some(([x, y]) =>
            Math.hypot(x - mark.points[0][0], y - mark.points[0][1]) >= 1);
    }

    _openText(point, index) {
        const original = this._marks[index];
        this._textDraft = {index, mark: original ?? {tool: 'text', points: [point], ...this._style}};
        const [x, y] = this._textDraft.mark.points[0];
        const monitor = this._monitorAt(x, y);
        const width = Math.min(270, monitor.width - 2 * PADDING);
        const entry = new St.Entry({
            style_class: 'screenshotter-text-entry', hint_text: 'Type a label',
            style: `font-family: ${textFont(this._textDraft.mark).family};`,
            text: original?.text ?? '', can_focus: true,
        });
        this._textEntry = entry;
        entry.set_width(width);
        entry.set_position(clamp(x, monitor.x + PADDING, monitor.x + monitor.width - width - PADDING),
            clamp(y, monitor.y + PADDING, monitor.y + monitor.height - 48));
        this._overlay.add_child(entry);
        entry.clutter_text.set_max_length(250);
        entry.clutter_text.grab_key_focus();
        entry.clutter_text.set_cursor_position(-1);
    }

    _textKey(event) {
        if (!this._textEntry || event.type() !== Clutter.EventType.KEY_PRESS)
            return Clutter.EVENT_PROPAGATE;
        const symbol = event.get_key_symbol();
        if ([Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_Escape].includes(symbol)) {
            this._finishText(symbol !== Clutter.KEY_Escape, {select: true});
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _finishText(commit, {refresh = true, select = false} = {}) {
        if (!this._textEntry)
            return;
        const text = this._textEntry.get_text().trim();
        const {mark, index} = this._textDraft;
        this._textEntry.destroy();
        this._textEntry = null;
        this._textDraft = null;
        if (commit && text) {
            if (index < 0)
                this._add({...mark, text});
            else if (mark !== this._marks[index] || text !== mark.text)
                this._replace(index, {...mark, text});
            if (select) {
                this._toolbar.closePanel();
                this._selectMark(index < 0 ? this._marks.length - 1 : index);
            }
        }
        this._overlay.grab_key_focus();
        if (refresh)
            this._refresh();
    }

    _onKey(event) {
        if (this._toolbarDrag || this._exporting)
            return Clutter.EVENT_STOP;
        if (this._textEntry)
            return Clutter.EVENT_PROPAGATE;
        const symbol = event.get_key_symbol();
        const modifiers = event.get_state();
        const control = modifiers & Clutter.ModifierType.CONTROL_MASK;
        const alt = modifiers & Clutter.ModifierType.MOD1_MASK;
        const shift = modifiers & Clutter.ModifierType.SHIFT_MASK;
        if ([Clutter.KEY_Tab, Clutter.KEY_ISO_Left_Tab].includes(symbol) && (this._panel || this._toolbar.actor.visible)) {
            const direction = shift ? St.DirectionType.TAB_BACKWARD : St.DirectionType.TAB_FORWARD;
            (this._panel?.box ?? this._toolbar.actor).navigate_focus(global.stage.get_key_focus(), direction, true);
            return Clutter.EVENT_STOP;
        }
        if (this._panel) {
            if (this._panel.editingCanvas)
                return Clutter.EVENT_PROPAGATE;
            const {shots, count} = this._collage;
            if (!control && !alt && NUDGE.has(symbol) && this._panel.nudge(NUDGE.get(symbol), shift ? 10 : 1))
                return Clutter.EVENT_STOP;
            if (symbol === Clutter.KEY_Escape) {
                if (!this._panel.closeStyle())
                    this._cancelCollage();
            } else if ([Clutter.KEY_Return, Clutter.KEY_KP_Enter].includes(symbol)) {
                if (shots.length < count)
                    this._captureShot(shots.length);
                else
                    this._export(true, Boolean(shift && this._settings.get_boolean('clipboard-shortcuts')));
            } else if (control && [Clutter.KEY_c, Clutter.KEY_C].includes(symbol)
                && shots.length === count && this._settings.get_boolean('clipboard-shortcuts')) {
                this._export(false, true);
            } else {
                return Clutter.EVENT_PROPAGATE;
            }
            return Clutter.EVENT_STOP;
        }
        if (symbol === Clutter.KEY_Escape) {
            if (this._gesture) {
                this._gesture = null;
                this._refresh();
            } else if (this._toolbar.closePanel()) {
                this._overlay.grab_key_focus();
                this._refresh();
            } else {
                this._cancelShot();
            }
        } else if (!control && !alt && [Clutter.KEY_m, Clutter.KEY_M].includes(symbol)) {
            this._startCollage();
        } else if (control && !this._crop && [Clutter.KEY_a, Clutter.KEY_A].includes(symbol)) {
            this._fullScreen();
        } else if (control && [Clutter.KEY_d, Clutter.KEY_D].includes(symbol)) {
            this._duplicate();
        } else if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_KP_Enter) {
            this._confirm(Boolean(shift && this._settings.get_boolean('clipboard-shortcuts')));
        } else if (control && [Clutter.KEY_c, Clutter.KEY_C].includes(symbol)) {
            if (!this._collage && this._settings.get_boolean('clipboard-shortcuts'))
                this._export(false, true);
        } else if (control && [Clutter.KEY_z, Clutter.KEY_Z].includes(symbol)) {
            if (shift)
                this._restore(this._redo, this._undo);
            else
                this._restore(this._undo, this._redo);
        } else if (control && [Clutter.KEY_y, Clutter.KEY_Y].includes(symbol)) {
            this._restore(this._redo, this._undo);
        } else if (this._crop && !control && !alt && !this._exporting && !this._gesture) {
            const letter = String.fromCharCode(symbol).toLowerCase();
            const tool = TOOLS.find(([, , key]) => key === letter);
            if (tool) {
                this._changeTool(tool[0]);
            } else if (symbol === Clutter.KEY_F4) {
                this._hideTools = !this._hideTools;
                this._toolbar.closePanel();
                this._overlay.grab_key_focus();
                this._refresh();
            } else if (symbol === Clutter.KEY_F2) {
                this._editLabel();
            } else if (symbol === Clutter.KEY_Delete) {
                this._remove();
            } else if (NUDGE.has(symbol) && (this._tool === 'crop' || this._targetMark())) {
                this._nudge(NUDGE.get(symbol), shift ? 10 : 1);
            } else if (letter === 'f') {
                this._toggleFill();
            } else {
                return Clutter.EVENT_PROPAGATE;
            }
        } else {
            return Clutter.EVENT_PROPAGATE;
        }
        return Clutter.EVENT_STOP;
    }

    _pixelCrop(rect) {
        return pixelBounds(rect, this._scaleX, this._scaleY, this._imageWidth, this._imageHeight);
    }

    _sizeLabel(rect) {
        const [width, height] = dimensions(this._pixelCrop(rect));
        const margin = this._board && !this._collage ? 2 * boardPadding(width, height) : 0;
        return `${width + margin} × ${height + margin} px`;
    }

    _hasCropEdit(crop = this._pixelCrop(this._crop)) {
        const original = this._pixelCrop(this._initialCrop);
        return Object.keys(original).some(key => original[key] !== crop[key]);
    }

    _redactions(crop = this._pixelCrop(this._crop)) {
        return pixelRedactions(this._marks.filter(mark => mark.tool === 'redact').map(markBounds),
            crop, this._scaleX, this._scaleY, this._imageWidth, this._imageHeight);
    }

    // A multi-shot composition is itself an edit. A single tile can only
    // be added to the in-memory preview, never saved or copied on its own.
    _canExport() {
        return Boolean(this._crop && (this._collage || !this._requireEdit || this._hasCropEdit() || this._redactions().length
            || this._marks.some(mark => mark.tool !== 'redact' && markHitsCrop(mark, this._crop))));
    }

    _refresh(message = '') {
        if (!this._overlay)
            return;
        const target = this._textDraft?.mark ?? this._targetMark();
        this._toolbar.update({
            active: Boolean(this._crop), tool: this._tool, style: target ?? this._style,
            target: target?.tool ?? this._tool, canExport: this._canExport(),
            size: this._crop ? this._sizeLabel(this._crop) : '',
            selected: Boolean(target && !this._textEntry), typing: Boolean(this._textEntry),
            canUndo: this._undo.length > 0, canRedo: this._redo.length > 0,
            busy: this._exporting, message,
            progress: this._collage ? `${this._slot + 1} of ${this._collage.count}` : '',
        });
        this._toolbar.actor.visible = this._gesture?.type !== 'crop' && (!this._hideTools || Boolean(message));
        this._positionToolbar();
        this._updateCanvas();
        const [x, y] = global.get_pointer();
        this._updateCursor([x, y], global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y));
    }

    _updateCanvas() {
        const {right: width, bottom: height} = this._screen;
        const region = this._gesture?.rect ?? this._crop ?? {left: 0, top: 0, right: 0, bottom: 0};
        const {left, top, right, bottom} = region;
        const shades = [
            {left: 0, top: 0, right: width, bottom: top},
            {left: 0, top: bottom, right: width, bottom: height},
            {left: 0, top, right: left, bottom}, {left: right, top, right: width, bottom},
        ];
        for (const [index, shade] of this._shades.entries()) {
            place(shade, shades[index]);
            shade.show();
        }
        this._outline.visible = Boolean(this._crop ?? this._gesture?.rect);
        place(this._outline, region);

        this._updateCropGuides(region);

        this._preview.visible = Boolean(this._marks.length || this._gesture?.draft)
            && dimensions(region).every(value => value >= 1);
        if (this._preview.visible) {
            place(this._preview, region);
            if (!this._repaintId) {
                this._repaintId = GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
                    this._repaintId = 0;
                    this._preview.queue_repaint();
                    return GLib.SOURCE_REMOVE;
                });
            }
        }

        const selected = this._gesture?.type === 'transform' ? this._gesture.draft ?? this._targetMark()
            : this._targetMark();
        this._selection.visible = Boolean(selected && !this._textEntry && !this._hideTools);
        if (this._selection.visible)
            place(this._selection, markBounds(selected));
        const handles = this._selection.visible ? markHandles(selected) : [];
        for (const [index, handle] of this._handles.entries()) {
            const point = handles[index];
            handle.visible = Boolean(point && within(point, region));
            if (handle.visible)
                place(handle, {left: point[0] - 4, top: point[1] - 4, right: point[0] + 4, bottom: point[1] + 4});
        }
    }

    _updateCropGuides(region) {
        const {left, top} = region;
        const editingCrop = this._crop && this._tool === 'crop' && !this._gesture;
        const grips = editingCrop ? cropHandles(region) : [];
        for (const [index, handle] of this._cropHandles.entries()) {
            const grip = grips[index];
            handle.visible = Boolean(grip);
            if (grip)
                handle.set_position(grip[1] - handle.width / 2, grip[2] - handle.height / 2);
        }
        this._readout.visible = this._gesture?.type === 'crop';
        if (this._readout.visible) {
            this._readout.text = this._sizeLabel(region);
            const [, w] = this._readout.get_preferred_width(-1);
            const [, h] = this._readout.get_preferred_height(w);
            const monitor = this._monitorAt(left, top);
            const x = clamp(left, monitor.x, monitor.x + monitor.width - w);
            const y = top - h - PADDING >= monitor.y ? top - h - PADDING : top + PADDING;
            this._readout.set_position(Math.round(x), Math.min(Math.round(y), monitor.y + monitor.height - h));
        }
    }

    _paint() {
        const context = this._preview.get_context();
        try {
            const [width, height] = this._preview.get_surface_size();
            const crop = this._gesture?.rect ?? this._crop;
            if (!crop || width < 1 || height < 1)
                return;
            const draft = this._gesture?.draft;
            const marks = this._marks.filter((_, index) => index !== this._textDraft?.index
                && !(draft && this._gesture?.index === index));
            if (draft)
                marks.push(draft);
            if (marks.length)
                paintMarks(context, marks, crop, width, height);
        } finally {
            context.$dispose();
        }
    }

    _monitorAt(x, y) {
        return Main.layoutManager.monitors.find(monitor =>
            x >= monitor.x && x < monitor.x + monitor.width
            && y >= monitor.y && y < monitor.y + monitor.height)
            ?? Main.layoutManager.primaryMonitor;
    }

    _positionToolbar() {
        const toolbar = this._toolbar.actor;
        const crop = this._crop;
        const [pointerX, pointerY] = global.get_pointer();
        const monitor = crop
            ? this._monitorAt((crop.left + crop.right) / 2, (crop.top + crop.bottom) / 2)
            : this._monitorAt(pointerX, pointerY);
        const left = monitor.x + PADDING;
        const top = monitor.y + PADDING;
        const right = monitor.x + monitor.width - PADDING;
        const bottom = monitor.y + monitor.height - PADDING;
        this._toolbar.fit(right - left);
        toolbar.set_width(-1);
        const [, naturalWidth] = toolbar.get_preferred_width(-1);
        const width = Math.min(naturalWidth, right - left);
        toolbar.set_width(width);
        // Position the main controls independently so opening a panel leaves
        // its toggle under the pointer, even near a monitor edge.
        const [, totalHeight] = toolbar.get_preferred_height(width);
        const panelHeight = this._toolbar.panelHeight(width);
        const height = totalHeight - panelHeight;
        const centerX = crop ? (crop.left + crop.right) / 2 : monitor.x + monitor.width / 2;
        let x = clamp(centerX - width / 2, left, right - width);
        let y = bottom - height;
        let above = Boolean(crop);

        if (this._toolbarPosition) {
            x = clamp(this._toolbarPosition.x, left, right - width);
            y = clamp(this._toolbarPosition.y, top, bottom - height);
            above = y - top > bottom - y - height;
        } else if (crop) {
            if (crop.bottom + PADDING + height <= bottom) {
                y = crop.bottom + PADDING;
                above = false;
            } else if (crop.top - PADDING - height >= top) {
                y = crop.top - PADDING - height;
            } else if (crop.right + PADDING + width <= right || crop.left - PADDING - width >= left) {
                x = crop.right + PADDING + width <= right ? crop.right + PADDING : crop.left - PADDING - width;
                y = clamp((crop.top + crop.bottom - height) / 2, top, bottom - height);
            }
        }
        if (y + totalHeight > bottom)
            above = true;
        else if (y - panelHeight < top)
            above = false;
        this._toolbar.placePanels(above);
        this._panelOffset = above ? panelHeight : 0;
        toolbar.set_position(Math.round(x), Math.round(clamp(y - this._panelOffset, top, bottom - totalHeight)));
        this._toolbar.positionHint({left, top, right});
    }

    async _render() {
        const crop = this._pixelCrop(this._crop);
        const masks = this._redactions(crop);
        const [w, h] = dimensions(crop);
        const viewport = {
            left: crop.left / this._scaleX, top: crop.top / this._scaleY,
            right: crop.right / this._scaleX, bottom: crop.bottom / this._scaleY,
        };
        const annotations = this._marks.filter(mark => mark.tool !== 'redact' && markHitsCrop(mark, viewport));
        const layer = annotations.length ? renderPixbuf(annotations, viewport, w, h) : null;
        if (!this._collage && this._requireEdit && !this._hasCropEdit(crop) && !masks.length && !(layer && hasInk(layer)))
            return null;

        // GNOME texture readback encodes a PNG in memory. Only the flattened
        // image is published, with redactions replacing output pixels last.
        const memory = Gio.MemoryOutputStream.new_resizable();
        let source;
        try {
            source = await Shell.Screenshot.composite_to_stream(this._texture, crop.left, crop.top,
                w, h, this._scale, null, 0, 0, 1, memory);
        } finally {
            memory.close(null);
        }
        this._cancellable.set_error_if_cancelled();
        return flattenPixbuf(source, crop, layer, masks, this._board && !this._collage);
    }

    _status(message) {
        if (this._panel) {
            this._panel.status(message);
            this._overlay.grab_key_focus();
            this._panel.box.opacity = this._exporting ? 185 : 255;
        } else {
            this._refresh(message);
        }
    }

    async _confirm(copy = false) {
        if (!this._collage)
            return this._export(true, copy);
        if (this._exporting || this._gesture || !this._crop)
            return;

        this._finishText(true, {refresh: false});
        this._exporting = true;
        this._refresh('Adding shot…');
        try {
            const shot = await this._render();
            this._cancellable.set_error_if_cancelled();
            const positions = this._collage.freeform?.positions;
            const previous = positions?.get(this._collage.shots[this._slot]);
            if (previous)
                positions.set(shot, previous);
            this._collage.shots[this._slot] = shot;
        } catch (error) {
            if (!this._cancellable.is_cancelled()) {
                logError(error, 'Clipstencil could not capture a collage shot');
                this._exporting = false;
                this._refresh('Could not add shot. Try again.');
            }
            return;
        }
        this._exporting = false;
        this._review();
    }

    async _export(save, copy) {
        if (this._exporting || this._gesture || (this._collage ? !this._panel : !this._crop))
            return;
        this._finishText(true, {refresh: false});
        if (!this._panel && !this._canExport()) {
            this._refresh('Add a mark or adjust the crop first');
            return;
        }
        this._exporting = true;
        this._status(save ? 'Saving…' : 'Copying…');
        try {
            const lockdown = new Gio.Settings({schema_id: 'org.gnome.desktop.lockdown'});
            if (save && lockdown.get_boolean('disable-save-to-disk'))
                throw new Error('Saving is disabled by system settings');
            const image = this._panel ? renderCollage(this._collage) : await this._render();
            this._cancellable.set_error_if_cancelled();
            if (!image) {
                this._exporting = false;
                this._refresh('Add a visible mark inside the crop');
                return;
            }
            const format = save && this._panel ? this._collage.format : 'PNG';
            const bytes = await encodeImage(image, this._cancellable, format);
            const clipboard = copy && format !== 'PNG' ? await encodeImage(image, this._cancellable, 'PNG') : bytes;
            this._cancellable.set_error_if_cancelled();
            const file = save ? await saveImage(bytes, this._settings.get_string('save-directory'),
                this._settings.get_string('filename-prefix'), format, this._cancellable) : null;
            this._cancellable.set_error_if_cancelled();
            if (copy)
                St.Clipboard.get_default().set_content(St.ClipboardType.CLIPBOARD, 'image/png', clipboard);
            this.destroy();
            Main.notify(TITLE, file
                ? `${copy ? 'Saved and copied' : 'Saved'} ${file.get_basename()}` : 'Screenshot copied');
        } catch (error) {
            if (!this._cancellable.is_cancelled()) {
                logError(error, 'Clipstencil export failed');
                this._exporting = false;
                this._status(save ? 'Save failed. Copy or retry.' : 'Copy failed. Try again.');
            }
        }
    }

    destroy() {
        if (this._cancellable.is_cancelled())
            return;
        this._cancellable.cancel();
        Main.layoutManager.disconnect(this._monitorSignal);
        Main.sessionMode.disconnect(this._sessionSignal);
        this._releaseOverlay();
        this._collage = null;
        this._onClose();
    }

    _releaseOverlay() {
        if (this._repaintId) {
            GLib.Source.remove(this._repaintId);
            this._repaintId = 0;
        }
        if (this._grab) {
            Main.popModal(this._grab);
            global.display.set_cursor(Meta.Cursor.DEFAULT);
        }
        this._overlay?.destroy();
        this._overlay = this._grab = this._texture = this._textEntry = this._textDraft = null;
        this._gesture = null;
        this._marks = this._undo = this._redo = [];
        this._panel = this._toolbar = this._preview = this._canvas = this._cursor = null;
    }
}
