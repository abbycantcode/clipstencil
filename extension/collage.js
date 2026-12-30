/* SPDX-License-Identifier: GPL-2.0-or-later */
import GdkPixbuf from 'gi://GdkPixbuf';
import Rsvg from 'gi://Rsvg';

const MAX_SIDE = 16384;
const MAX_PIXELS = 32000000;

export function canvasError(width, height) {
    if (![width, height].every(n => Number.isInteger(n) && n >= 1 && n <= MAX_SIDE))
        return 'Enter 1–16,384 px';
    return width * height > MAX_PIXELS ? 'Max 32 megapixels' : '';
}

// Exact integer multiples keep the chosen ratio even for odd starting sizes.
export function presetSize(width, height, ratio) {
    const [w, h] = ratio.split(':').map(Number);
    const units = Math.max(1, Math.floor(Math.min(
        Math.ceil(Math.max(width / w, height / h)),
        MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)))));
    return {width: units * w, height: units * h};
}

export const BACKGROUNDS = {
    Mist: ['#edf3f8', '#d9e5ef', '#c8cfe5'],
    Dusk: ['#192640', '#473c77', '#a7658c'],
    Peach: ['#fff2d9', '#ffcbb6', '#eba4b6'],
    Paper: ['#ffffff'],
    Ink: ['#191d27'],
    Clear: ['none'],
};

export function layouts(count) {
    const choices = ['Horizontal', 'Vertical'];
    if (count >= 3)
        choices.push('2 columns');
    if (count >= 4)
        choices.push('3 columns');
    if (count >= 3)
        choices.push('Left', 'Top');
    choices.push('Freeform');
    return choices;
}

export function newCollage(board) {
    return {
        shots: [], scales: new WeakMap(), count: 2, layout: 'Horizontal', background: board ? 'Mist' : 'Clear',
        spacing: 'Medium', frame: board, format: 'PNG', snapping: true, freeform: null, canvas: null,
    };
}

// Project pointer movement onto the original diagonal. The opposite corner
// stays fixed and a single scale factor controls both pixel dimensions.
export function resizeScale(start, corner, width, height, dx, dy) {
    const x = corner.endsWith('E') ? width : -width;
    const y = corner.startsWith('S') ? height : -height;
    const factor = 1 + (dx * x + dy * y) / (x * x + y * y);
    return Math.max(0.1, Math.min(4, Math.round(start * factor * 100) / 100));
}

export function shotSize(image, scale = 1) {
    return {
        width: Math.max(1, Math.round(image.width * scale)),
        height: Math.max(1, Math.round(image.height * scale)),
    };
}

// Center each shot in its track and center an incomplete final row.
function grid(items, columns, gap) {
    const widths = Array(columns).fill(0);
    const heights = [];
    items.forEach(({width, height}, i) => {
        const col = i % columns;
        const row = Math.floor(i / columns);
        widths[col] = Math.max(widths[col], width);
        heights[row] = Math.max(heights[row] ?? 0, height);
    });
    const span = sizes => sizes.reduce((sum, size) => sum + size + gap, -gap);
    const width = span(widths);
    const cells = [];
    let y = 0;
    for (const [row, height] of heights.entries()) {
        const line = items.slice(row * columns, (row + 1) * columns);
        const tracks = line.length === columns ? widths : line.map(item => item.width);
        let x = (width - span(tracks)) / 2;
        for (const [col, item] of line.entries()) {
            const dx = x + (tracks[col] - item.width) / 2;
            const dy = y + (height - item.height) / 2;
            for (const cell of item.cells ?? [{...item, x: 0, y: 0}])
                cells.push({...cell, x: cell.x + dx, y: cell.y + dy});
            x += tracks[col] + gap;
        }
        y += height + gap;
    }
    return {width, height: span(heights), cells};
}

// Start with space around the shots. Once edited, keep the canvas and
// positions in source pixels so zoom, style and monitor changes don't drift.
function freeformPlan(options, items, gap) {
    const {shots, freeform, canvas} = options;
    if (canvas && canvasError(canvas.width, canvas.height))
        throw new Error('Invalid canvas size');
    // A move pins the current fit. Keep it separate from individual shot
    // scales, so automatic layouts still use their original sizes.
    const fit = freeform?.fit ?? 1;
    if (fit !== 1) {
        items = items.map((item, i) => shots[i]
            ? shotSize(shots[i], (options.scales.get(shots[i]) ?? 1) * fit)
            : shotSize(item, fit));
        gap = Math.round(gap * fit);
    }
    const seed = grid(items, items.length > 4 ? 3 : 2, gap);
    const pad = Math.max(2 * gap, Math.round(Math.max(seed.width, seed.height) * 0.09));
    const complete = freeform?.count === items.length &&
        shots.every(shot => freeform.positions.has(shot));
    const width = complete ? freeform.width : Math.max(freeform?.width ?? 0,
        seed.width + 2 * pad, Math.round(seed.height * 1.35));
    const height = complete ? freeform.height : Math.max(freeform?.height ?? 0,
        seed.height + 2 * pad, Math.round(seed.width * 0.65));
    const cells = seed.cells.map((cell, i) => {
        const saved = freeform?.positions.get(shots[i]);
        const x = saved?.x ?? Math.max(0, Math.floor(cell.x + (width - seed.width) / 2));
        const y = saved?.y ?? Math.max(0, Math.floor(cell.y + (height - seed.height) / 2));
        return {...cell, x, y};
    });
    const plan = {
        width: Math.max(width, ...cells.map(cell => cell.x + cell.width)),
        height: Math.max(height, ...cells.map(cell => cell.y + cell.height)),
        gap, cells,
    };
    if (!canvas)
        return plan;

    // Derive the preview from the saved geometry, never from a previous
    // preview. Repeated changes to the dimensions cannot round away pixels.
    const factor = Math.min(1, canvas.width / plan.width, canvas.height / plan.height);
    const dx = Math.floor((canvas.width - plan.width * factor) / 2);
    const dy = Math.floor((canvas.height - plan.height * factor) / 2);
    const fitted = cells.map((cell, i) => {
        const size = shots[i]
            ? shotSize(shots[i], (options.scales.get(shots[i]) ?? 1) * fit * factor)
            : shotSize(cell, factor);
        const x = Math.max(0, Math.min(canvas.width - size.width, Math.round(cell.x * factor) + dx));
        const y = Math.max(0, Math.min(canvas.height - size.height, Math.round(cell.y * factor) + dy));
        return {...size, x, y};
    });
    return {
        width: canvas.width, height: canvas.height, fit: fit * factor, gap: Math.round(gap * factor),
        cells: fitted,
    };
}

// Positions travel with shots. Filmstrip order controls which shot is on top.
export function placeShot(options, plan, index, position) {
    const positions = new WeakMap();
    const dx = Math.max(0, -position.x);
    const dy = Math.max(0, -position.y);
    options.shots.forEach((shot, i) => {
        const {x, y} = i === index ? position : plan.cells[i];
        positions.set(shot, {x: x + dx, y: y + dy});
    });
    options.freeform = {
        positions, count: options.count, fit: plan.fit,
        width: Math.max(plan.width, position.x + position.width) + dx,
        height: Math.max(plan.height, position.y + position.height) + dy,
    };
}

function snapAxis(request, length, limit, others, gap, tolerance) {
    const max = limit - length;
    const value = Math.max(0, Math.min(max, Math.round(request)));
    let best = {value, guide: null};
    let distance = Infinity;
    function tryLine(position, guide) {
        const next = Math.round(position);
        const delta = Math.abs(next - value);
        if (next >= 0 && next <= max && delta <= tolerance && delta < distance) {
            distance = delta;
            best = {value: next, guide};
        }
    }
    tryLine(0, 0);
    tryLine(max, limit);
    tryLine(max / 2, limit / 2);
    for (const [start, size] of others) {
        const end = start + size;
        tryLine(start, start);
        tryLine(end - length, end);
        tryLine(start + (size - length) / 2, start + size / 2);
        tryLine(end, end);
        tryLine(start - length, start);
        if (gap) {
            tryLine(end + gap, end + gap);
            tryLine(start - gap - length, start - gap);
        }
    }
    return best;
}

export function moveShot(plan, index, count, dx, dy, tolerance = -1) {
    const cell = plan.cells[index];
    const others = plan.cells.slice(0, count).filter((_, i) => i !== index);
    const horizontal = snapAxis(cell.x + dx, cell.width, plan.width,
        others.map(item => [item.x, item.width]), plan.gap, tolerance);
    const vertical = snapAxis(cell.y + dy, cell.height, plan.height,
        others.map(item => [item.y, item.height]), plan.gap, tolerance);
    return {
        cell: {...cell, x: horizontal.value, y: vertical.value},
        guideX: horizontal.guide, guideY: vertical.guide,
    };
}

export function collagePlan(options) {
    const {shots, scales, count, layout, spacing} = options;
    if (!layouts(count).includes(layout) || !Number.isInteger(count) || count < 2 || count > 6 || shots.length > count)
        throw new Error('Invalid collage layout');
    const items = Array.from({length: count}, (_, i) => {
        const image = shots[i];
        if (image)
            return shotSize(image, scales?.get(image));
        return shots.length ? shotSize(shots.at(-1)) : {width: 480, height: 300};
    });
    // Keep the chosen gaps and padding stable when resizing a single tile.
    const shortest = shots.length ? Math.min(...shots.map(shot => Math.min(shot.width, shot.height))) : 300;
    const unit = Math.max(12, Math.min(72, Math.round(shortest * 0.085)));
    const gap = Math.round(unit * {None: 0, Small: 0.55, Medium: 1, Large: 1.75}[spacing]);
    if (layout === 'Freeform')
        return freeformPlan(options, items, gap);
    const padding = Math.round(gap * 1.5);
    let result;
    if (layout === 'Left' || layout === 'Top') {
        const left = layout === 'Left';
        const rest = grid(items.slice(1), left ? 1 : count - 1, gap);
        result = grid([items[0], rest], left ? 2 : 1, gap);
    } else {
        const columns = {'Horizontal': count, 'Vertical': 1, '2 columns': 2, '3 columns': 3};
        result = grid(items, columns[layout], gap);
    }
    return {
        width: result.width + 2 * padding, height: result.height + 2 * padding, gap,
        cells: result.cells.map(cell => ({
            ...cell, x: Math.floor(cell.x) + padding, y: Math.floor(cell.y) + padding,
        })),
    };
}

function fitPlan(plan, maxWidth, maxHeight, maxPixels = Infinity) {
    const scale = Math.min(1, maxWidth / plan.width, maxHeight / plan.height,
        Math.sqrt(maxPixels / (plan.width * plan.height)));
    if (scale === 1)
        return plan;
    const width = Math.max(1, Math.floor(plan.width * scale));
    const height = Math.max(1, Math.floor(plan.height * scale));
    // Round shared edges together so adjacent shots stay flush at zero spacing.
    const cells = plan.cells.map(cell => {
        const x = Math.min(width - 1, Math.floor(cell.x * scale));
        const y = Math.min(height - 1, Math.floor(cell.y * scale));
        return {
            x, y,
            width: Math.max(1, Math.floor((cell.x + cell.width) * scale) - x),
            height: Math.max(1, Math.floor((cell.y + cell.height) * scale) - y),
        };
    });
    return {width, height, gap: Math.round(plan.gap * scale), cells, scaled: true};
}

export function exportPlan(options) {
    // Bound allocations and the size of a single surface inside GNOME Shell.
    return fitPlan(collagePlan(options), MAX_SIDE, MAX_SIDE, MAX_PIXELS);
}

function frameSvg({x, y, width, height}, padding) {
    const rim = Math.max(1, Math.round(padding / 24));
    const frame = `x="${x - rim}" y="${y - rim}" width="${width + 2 * rim}" height="${height + 2 * rim}" rx="${rim * 1.5}"`;
    // Feather the shadow with perimeter strokes instead of a full-image blur.
    const shadows = [];
    const spread = Math.round(padding * 0.6);
    for (let i = 1; i <= spread; i++) {
        const opacity = 0.38 * (1 - i / (spread + 1)) / spread;
        shadows.push(`<rect ${frame} stroke-width="${2 * i}" stroke-opacity="${opacity}" transform="translate(0 ${i * 0.45})"/>`);
    }
    return `<g fill="none" stroke="#182c49" stroke-linejoin="round">${shadows.join('')}</g>
        <rect ${frame} fill="#ffffff"/>`;
}

export function renderBoard({width, height, gap, cells}, background, frame, filled) {
    const colors = BACKGROUNDS[background];
    const stops = colors.map((color, i) => `<stop offset="${i / 2}" stop-color="${color}"/>`);
    const fill = colors.length === 1 ? colors[0] : 'url(#board)';
    const shapes = cells.map((cell, i) => {
        const {x, y, width: w, height: h} = cell;
        const border = frame && gap ? frameSvg(cell, gap) : '';
        if (i < filled)
            return border;
        return `${border}<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#343c50"/>
            <text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" dy="0.35em"
              font-family="sans-serif" font-weight="bold" font-size="${Math.min(w, h) / 4}" fill="#b5eedc">${i + 1}</text>`;
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
        <defs><linearGradient id="board" x2="100%" y2="100%">${colors.length > 1 ? stops.join('') : ''}</linearGradient></defs>
        <rect width="100%" height="100%" fill="${fill}"/>${shapes.join('')}</svg>`;
    return Rsvg.Handle.new_from_data(new TextEncoder().encode(svg)).get_pixbuf();
}

export function renderCollage(options) {
    if (options.shots.length !== options.count)
        throw new Error('Capture all screenshots before exporting');
    return renderTiles(options, exportPlan(options));
}

export function renderPreview(options, width, height, omit = -1) {
    const target = fitPlan(exportPlan(options), width, height);
    // Only captured tiles are interactive. Use the same rounded bounds as the pixels.
    const cells = target.cells.slice(0, options.shots.length);
    return {image: renderTiles(options, target, omit), cells};
}

// Overlapping shots need their frames above the previous layer. Render only
// the four margins so even a very large capture needs no full-size overlay.
function paintFrame(output, cell, gap) {
    const {x, y, width, height} = cell;
    const margin = gap + 2;
    function strip(left, top, w, h) {
        const right = Math.min(output.width, left + w);
        const bottom = Math.min(output.height, top + h);
        left = Math.max(0, left);
        top = Math.max(0, top);
        if (right <= left || bottom <= top)
            return;
        const region = {
            width: right - left, height: bottom - top, gap,
            cells: [{x: x - left, y: y - top, width, height}],
        };
        renderBoard(region, 'Clear', true, 1).composite(output, left, top, region.width, region.height,
            left, top, 1, 1, GdkPixbuf.InterpType.NEAREST, 255);
    }
    strip(x - margin, y - margin, width + 2 * margin, margin);
    strip(x - margin, y + height, width + 2 * margin, margin);
    strip(x - margin, y, margin, height);
    strip(x + width, y, margin, height);
}

function renderTiles({shots, background, frame, layout}, target, omit = -1) {
    const board = omit < 0 ? target : {...target, cells: target.cells.filter((_, i) => i !== omit)};
    const layered = layout === 'Freeform' && frame && target.gap > 0;
    const output = renderBoard(board, background, frame && !layered, shots.length - (omit < 0 ? 0 : 1));
    for (const [index, shot] of shots.entries()) {
        if (index === omit)
            continue;
        if (layered)
            paintFrame(output, target.cells[index], target.gap);
        const {x, y, width, height} = target.cells[index];
        if (width === shot.width && height === shot.height)
            shot.copy_area(0, 0, width, height, output, x, y);
        else
            shot.scale(output, x, y, width, height, x, y, width / shot.width, height / shot.height,
                GdkPixbuf.InterpType.BILINEAR);
    }
    return output;
}
