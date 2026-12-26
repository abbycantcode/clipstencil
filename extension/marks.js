/* SPDX-License-Identifier: GPL-2.0-or-later */
import Rsvg from 'gi://Rsvg';

const SHAPES = ['rectangle', 'ellipse', 'triangle', 'diamond'];
const encoder = new TextEncoder();
const textGeometry = new WeakMap();

export const TEXT_FONTS = [
    {id: 'general', label: 'General Sans', family: 'General Sans, sans-serif'},
    {id: 'serif', label: 'Serif', family: 'serif'},
    {id: 'mono', label: 'Monospace', family: 'monospace'},
];
export const DEFAULT_FONT = TEXT_FONTS[0].id;

export function textFont(mark) {
    return TEXT_FONTS.find(({id}) => id === mark.font) ?? TEXT_FONTS[0];
}

export const TOOLS = [
    ['select', 'Select', 'v'],
    ['crop', 'Crop', 'x'],
    ['redact', 'Redact', 'r'],
    ['spotlight', 'Spotlight', 's'],
    ['pen', 'Pen', 'p'],
    ['highlighter', 'Highlight', 'h'],
    ['line', 'Line', 'l'],
    ['arrow', 'Arrow', 'a'],
    ['curve', 'Curve', 'c'],
    ['rectangle', 'Rectangle', 'b'],
    ['ellipse', 'Ellipse', 'e'],
    ['triangle', 'Triangle', 'g'],
    ['diamond', 'Diamond', 'd'],
    ['text', 'Text', 't'],
    ['step', 'Numbered step', 'n'],
];

export function isShape(tool) {
    return SHAPES.includes(tool);
}

export function isRegion(tool) {
    return tool === 'redact' || tool === 'spotlight';
}

export function nextStep(marks) {
    return marks.reduce((largest, mark) =>
        mark.tool === 'step' ? Math.max(largest, mark.number) : largest, 0) + 1;
}

export function rectBetween([ax, ay], [bx, by]) {
    return {
        left: Math.min(ax, bx), top: Math.min(ay, by),
        right: Math.max(ax, bx), bottom: Math.max(ay, by),
    };
}

export function bendPoint([ax, ay], [bx, by]) {
    return [(ax + bx) / 2 - (by - ay) * 0.28, (ay + by) / 2 + (bx - ax) * 0.28];
}

export function snapEndpoint([x, y], [ex, ey], bounds) {
    const angle = Math.round(Math.atan2(ey - y, ex - x) / (Math.PI / 4)) * (Math.PI / 4);
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const limit = (unit, origin, low, high) => Math.abs(unit) < 1e-8 ? Infinity
        : (unit > 0 ? high - origin : origin - low) / Math.abs(unit);
    const length = Math.min(Math.hypot(ex - x, ey - y),
        limit(ux, x, bounds.left, bounds.right), limit(uy, y, bounds.top, bounds.bottom));
    return [x + ux * length, y + uy * length];
}

export function textSize(mark) {
    return 12 + mark.width * 2;
}

function stepRadius(mark) {
    return Math.max(11 + mark.width, 6 + String(mark.number).length * 5);
}

export function markBounds(mark) {
    const [x, y] = mark.points[0];
    if (mark.tool === 'step') {
        const radius = stepRadius(mark);
        return rectBetween([x - radius, y - radius], [x + radius, y + radius]);
    }
    if (mark.tool === 'text') {
        let ink = textGeometry.get(mark);
        if (!ink) {
            // Measure at the origin so translating a mark can reuse the same bounds.
            const viewport = {left: 0, top: 0, right: 1, bottom: 1};
            const handle = document([{...mark, points: [[0, 0]]}], viewport, 1, 1);
            const [, measured] = handle.get_geometry_for_layer(null,
                new Rsvg.Rectangle({x: 0, y: 0, width: 1, height: 1}));
            ink = measured.width > 0 ? measured : {x: 0, y: 0, width: 8, height: textSize(mark)};
            textGeometry.set(mark, ink);
        }
        return {left: x + ink.x, top: y + ink.y,
            right: x + ink.x + ink.width, bottom: y + ink.y + ink.height};
    }
    const bounds = {left: x, top: y, right: x, bottom: y};
    const points = mark.tool === 'arrow'
        ? [...mark.points, ...arrowHead(mark.points[0], mark.points[1], mark.width)]
        : mark.points;
    for (const [px, py] of points) {
        bounds.left = Math.min(bounds.left, px);
        bounds.top = Math.min(bounds.top, py);
        bounds.right = Math.max(bounds.right, px);
        bounds.bottom = Math.max(bounds.bottom, py);
    }
    return bounds;
}

export function markHitsCrop(mark, crop) {
    const bounds = markBounds(mark);
    const pad = isRegion(mark.tool) ? 0
        : mark.tool === 'highlighter' ? 5 + mark.width : Math.max(2, mark.width);
    return bounds.right + pad > crop.left && bounds.left - pad < crop.right
        && bounds.bottom + pad > crop.top && bounds.top - pad < crop.bottom;
}

function nearStroke([x, y], points, radius) {
    let [ax, ay] = points[0];
    for (const [bx, by] of points) {
        const dx = bx - ax;
        const dy = by - ay;
        const squared = dx * dx + dy * dy;
        const t = squared ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / squared)) : 0;
        if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= radius)
            return true;
        ax = bx;
        ay = by;
    }
    return false;
}

function shapeCorners(tool, [x, y], [ex, ey]) {
    const {left, top, right, bottom} = rectBetween([x, y], [ex, ey]);
    const cx = (left + right) / 2;
    const cy = (top + bottom) / 2;
    if (tool === 'triangle') {
        const apex = ey >= y ? top : bottom;
        const base = ey >= y ? bottom : top;
        return [[cx, apex], [right, base], [left, base]];
    }
    if (tool === 'diamond')
        return [[cx, top], [right, cy], [cx, bottom], [left, cy]];
    return [[left, top], [right, top], [right, bottom], [left, bottom]];
}

function insidePolygon([x, y], corners) {
    let inside = false;
    for (let index = 0; index < corners.length; index++) {
        const [ax, ay] = corners[index];
        const [bx, by] = corners[(index + 1) % corners.length];
        if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay))
            inside = !inside;
    }
    return inside;
}

function arrowHead([x, y], [ex, ey], width) {
    const angle = Math.atan2(ey - y, ex - x);
    const length = Math.min(Math.hypot(ex - x, ey - y) * 0.62, Math.max(width * 3.5, 13));
    return [-0.48, 0.48].map(delta =>
        [ex - length * Math.cos(angle + delta), ey - length * Math.sin(angle + delta)]);
}

export function markContains(mark, point) {
    const {tool, points, width, fill} = mark;
    const radius = 5 + (tool === 'highlighter' ? 5 + width : width / 2);
    if (tool === 'text' || isRegion(tool)) {
        // Keep the insertion point draggable if the glyphs are clipped.
        if (tool === 'text' && nearStroke(point, points, radius))
            return true;
        const [x, y] = point;
        const {left, top, right, bottom} = markBounds(mark);
        return x >= left - 2 && y >= top - 2 && x <= right + 2 && y <= bottom + 2;
    }
    if (tool === 'step')
        return nearStroke(point, points, stepRadius(mark) + 3);
    if (tool === 'arrow') {
        const head = arrowHead(points[0], points[1], width);
        return nearStroke(point, points, radius) || nearStroke(point, [head[0], points[1], head[1]], radius);
    }
    if (tool === 'curve') {
        const [start, end, control = bendPoint(points[0], points[1])] = points;
        const curve = Array.from({length: 25}, (_, index) => {
            const t = index / 24;
            return start.map((value, axis) => (1 - t) ** 2 * value
                + 2 * t * (1 - t) * control[axis] + t ** 2 * end[axis]);
        });
        return nearStroke(point, curve, radius);
    }
    if (tool === 'ellipse') {
        const {left, top, right, bottom} = markBounds(mark);
        const rx = (right - left) / 2;
        const ry = (bottom - top) / 2;
        const cx = left + rx;
        const cy = top + ry;
        if (fill && Math.hypot((point[0] - cx) / rx, (point[1] - cy) / ry) <= 1)
            return true;
        const ellipse = Array.from({length: 49}, (_, index) => {
            const theta = index * Math.PI / 24;
            return [cx + rx * Math.cos(theta), cy + ry * Math.sin(theta)];
        });
        return nearStroke(point, ellipse, radius);
    }
    if (isShape(tool)) {
        const corners = shapeCorners(tool, points[0], points[1]);
        return (fill && insidePolygon(point, corners)) || nearStroke(point, [...corners, corners[0]], radius);
    }
    return nearStroke(point, points, radius);
}

export function remapMark(mark, transform) {
    const moved = {...mark, points: mark.points.map(([x, y]) => transform(x, y))};
    if (textGeometry.has(mark))
        textGeometry.set(moved, textGeometry.get(mark));
    return moved;
}

export function markHandles(mark) {
    if (mark.tool === 'arrow' || mark.tool === 'line' || mark.tool === 'curve')
        return mark.points;
    if (mark.tool === 'text' || mark.tool === 'step')
        return [];
    const {left, top, right, bottom} = markBounds(mark);
    return [[left, top], [right, bottom]];
}

export function resizeMark(mark, handle, point) {
    if (['arrow', 'line', 'curve'].includes(mark.tool))
        return {...mark, points: mark.points.map((original, index) => index === handle ? point : original)};

    const [start, end] = markHandles(mark);
    const old = handle === 0 ? start : end;
    const fixed = handle === 0 ? end : start;
    if (isRegion(mark.tool))
        return {...mark, points: [point, fixed]};
    return remapMark(mark, (x, y) => [x, y].map((value, axis) => {
        const range = old[axis] - fixed[axis];
        return range === 0 ? value + point[axis] - old[axis]
            : fixed[axis] + (value - fixed[axis]) * (point[axis] - fixed[axis]) / range;
    }));
}

function escapeText(text) {
    return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
        .replace(/[&<>]/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[char]));
}

function path(points) {
    if (points.length < 3)
        return `M ${points[0]} L ${points.at(-1)}`;
    let result = `M ${points[0]}`;
    for (let i = 1; i < points.length - 1; i++) {
        const [x, y] = points[i];
        const [nextX, nextY] = points[i + 1];
        result += ` Q ${x},${y} ${(x + nextX) / 2},${(y + nextY) / 2}`;
    }
    return `${result} L ${points.at(-1)}`;
}

export function markSvg(mark) {
    const {tool, points, width} = mark;
    const color = /^#[0-9a-f]{6}$/i.test(mark.color) ? mark.color : '#ed333b';
    const [[x, y], [ex, ey] = [x, y]] = points;
    const stroke = `stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
    const {left, top, right, bottom} = rectBetween([x, y], [ex, ey]);
    const w = right - left;
    const h = bottom - top;
    const cx = left + w / 2;
    const cy = top + h / 2;
    const filled = `fill="${mark.fill ? color : 'none'}" ${stroke}`;
    switch (tool) {
    case 'spotlight':
        return `<rect x="${left}" y="${top}" width="${w}" height="${h}" rx="8"/>`;
    case 'redact':
        return `<rect x="${left}" y="${top}" width="${w}" height="${h}" fill="black"/>`;
    case 'rectangle':
        return `<rect x="${left}" y="${top}" width="${w}" height="${h}" ${filled}/>`;
    case 'ellipse':
        return `<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" ${filled}/>`;
    case 'triangle':
    case 'diamond':
        return `<polygon points="${shapeCorners(tool, [x, y], [ex, ey]).join(' ')}" ${filled}/>`;
    case 'line':
        return `<path d="M ${x},${y} L ${ex},${ey}" fill="none" ${stroke}/>`;
    case 'arrow': {
        const head = arrowHead([x, y], [ex, ey], width);
        return `<path d="M ${x},${y} L ${ex},${ey} M ${head[0]} L ${ex},${ey} L ${head[1]}" fill="none" ${stroke}/>`;
    }
    case 'curve':
        return `<path d="M ${x},${y} Q ${points[2] ?? bendPoint([x, y], [ex, ey])} ${ex},${ey}" fill="none" ${stroke}/>`;
    case 'highlighter':
        return `<path d="${path(points)}" fill="none" stroke="${color}" stroke-width="${10 + width * 2}" stroke-linecap="round" stroke-linejoin="round" opacity="0.42"/>`;
    case 'pen':
        return `<path d="${path(points)}" fill="none" ${stroke}/>`;
    case 'step': {
        const radius = stepRadius(mark);
        const label = String(mark.number);
        return `<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}" stroke="#18181b" stroke-width="2"/>`
            + `<text x="${x}" y="${y + radius * 0.35}" font-family="sans-serif" font-size="${radius * 1.08}" font-weight="bold" text-anchor="middle" fill="white" stroke="#18181b" stroke-width="2" paint-order="stroke">${label}</text>`;
    }
    case 'text': {
        const size = textSize(mark);
        return `<text x="${x}" y="${y + size}" font-family="${textFont(mark).family}" font-size="${size}" font-weight="bold" xml:space="preserve" fill="${color}" stroke="#18181b" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${escapeText(mark.text)}</text>`;
    }
    default:
        throw new Error(`Unknown annotation tool: ${tool}`);
    }
}

function document(marks, viewport, width, height) {
    const {left, top, right, bottom} = viewport;
    const windows = marks.filter(mark => mark.tool === 'spotlight' && markHitsCrop(mark, viewport));
    let spotlight = '';
    if (windows.length) {
        // One mask keeps overlaps clear and dims the background only once.
        // Limit the mask surface to the viewport, even after a tight crop.
        const area = `x="${left}" y="${top}" width="${right - left}" height="${bottom - top}"`;
        const holes = windows.map(markSvg).join('');
        spotlight = `<defs><mask id="light" maskUnits="userSpaceOnUse" ${area}>`
            + `<rect ${area} fill="white"/><g fill="black">${holes}</g></mask></defs>`
            + `<rect ${area} fill="#0c1220" opacity=".46" mask="url(#light)"/>`
            + `<g fill="none" stroke="white" stroke-width="1.5">${holes}</g>`;
    }
    const ordered = [...marks.filter(mark => !isRegion(mark.tool)),
        ...marks.filter(mark => mark.tool === 'redact')];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${right - left} ${bottom - top}" preserveAspectRatio="none">`
        + spotlight + ordered.map(markSvg).join('') + '</svg>';
    return Rsvg.Handle.new_from_data(encoder.encode(svg));
}

export function renderPixbuf(marks, viewport, width, height) {
    return document(marks, viewport, width, height).get_pixbuf();
}

export function paintMarks(context, marks, viewport, width, height) {
    const area = new Rsvg.Rectangle({x: 0, y: 0, width, height});
    document(marks, viewport, width, height).render_document(context, area);
}
