import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';

import {BACKGROUNDS, canvasError, collagePlan, exportPlan, layouts, moveShot, newCollage, placeShot,
    presetSize, renderCollage, renderPreview, resizeScale, shotSize} from '../extension/collage.js';
import {encodeImage} from '../extension/png.js';

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

function shot(width, height, color) {
    const image = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, width, height);
    image.fill(color);
    image.set_option('tEXt::Source', 'sensitive');
    return image;
}

function pixel(image, x, y) {
    const i = y * image.rowstride + x * 4;
    return [...image.get_pixels().slice(i, i + 4)].join(',');
}

for (const corner of ['NW', 'NE', 'SW', 'SE']) {
    const dx = corner.endsWith('E') ? 80 : -80;
    const dy = corner.startsWith('S') ? 45 : -45;
    assert(resizeScale(1, corner, 160, 90, dx, dy) === 1.5, 'grow along diagonal');
    assert(resizeScale(0.8, corner, 160, 90, -dx, -dy) === 0.4, 'resize relative to current size');
    assert(resizeScale(1, corner, 160, 90, -3 * dx, -3 * dy) === 0.1, 'cannot invert a shot');
    assert(resizeScale(1, corner, 160, 90, 9 * dx, 9 * dy) === 4, 'bounded enlargement');
}
const offAxis = shotSize({width: 160, height: 90}, resizeScale(1, 'SE', 160, 90, 80, -17));
assert(Math.abs(offAxis.width * 9 - offAxis.height * 16) <= 12, 'off-axis drag preserves aspect ratio');

const options = newCollage(true);
assert(options.count === 2 && options.layout === 'Horizontal', 'default pair');
let rejected = false;
try {
    renderCollage(options);
} catch {
    rejected = true;
}
assert(rejected, 'incomplete collage cannot export');
for (const count of [1, 7]) {
    rejected = false;
    try {
        exportPlan({...options, count});
    } catch {
        rejected = true;
    }
    assert(rejected, 'count must be 2–6');
}

for (let count = 2; count <= 6; count++) {
    const shots = Array.from({length: count}, (_, i) => shot(39 + i * 9, 62 - i * 5, 0x123400ff + i * 256));
    for (const layout of layouts(count)) {
        const spec = {...options, shots, count, layout};
        const plan = exportPlan(spec);
        const image = renderCollage(spec);
        assert(image.width === plan.width && image.height === plan.height, layout);
        assert(plan.cells.length === count, layout);
        for (const [i, cell] of plan.cells.entries()) {
            const {x, y, width, height} = cell;
            assert(width === shots[i].width && height === shots[i].height, 'native size');
            assert(pixel(image, x, y) === pixel(shots[i], 0, 0), 'first pixel');
            assert(pixel(image, x + width - 1, y + height - 1) === pixel(shots[i], 0, 0), 'last pixel');
            for (const other of plan.cells.slice(0, i)) {
                assert(x + width <= other.x || y + height <= other.y ||
                    x >= other.x + other.width || y >= other.y + other.height, 'overlapping shots');
            }
        }
        const {image: preview, cells} = renderPreview({...spec, shots: shots.slice(0, -1)}, 100, 80);
        assert(cells.length === count - 1, 'empty slots cannot be drop targets');
        cells.forEach(({x, y, width, height}, i) => {
            assert(pixel(preview, x, y) === pixel(shots[i], 0, 0), 'drag bounds match preview');
            assert(pixel(preview, x + width - 1, y + height - 1) === pixel(shots[i], 0, 0), 'drag extent');
        });
        assert(preview.width <= 100 && preview.height <= 80, 'preview fits');
        spec.scales.set(shots[0], 2);
        spec.scales.set(shots[1], 0.5);
        const resized = exportPlan(spec);
        const rendered = renderCollage(spec);
        assert(resized.gap === plan.gap, 'stable gaps');
        for (const [i, cell] of resized.cells.entries()) {
            const factor = [2, 0.5][i] ?? 1;
            assert(cell.width === Math.round(shots[i].width * factor) &&
                cell.height === Math.round(shots[i].height * factor), 'independent sizes');
            assert(pixel(rendered, cell.x, cell.y) === pixel(shots[i], 0, 0), 'resized shot placed correctly');
        }
        spec.scales.delete(shots[0]);
        spec.scales.delete(shots[1]);
    }
}

for (const [w, h] of [[0, 20], [20, -7], [1.5, 20], [NaN, 30], [16385, 5], [6000, 6000]]) {
    assert(canvasError(w, h), 'reject invalid or unexportable dimensions');
}
assert(!canvasError(8000, 4000) && !canvasError(1, 16384), 'inclusive size limits');
const custom = {...newCollage(true), layout: 'Freeform', shots: [
    shot(160, 80, 0xff0000ff), shot(80, 40, 0x00ff00ff),
]};
const natural = collagePlan(custom);
for (const ratio of ['16:9', '4:3', '1:1']) {
    const [w, h] = ratio.split(':').map(Number);
    for (const [width, height] of [[natural.width, natural.height], [16384, 1], [1, 16384]]) {
        const size = presetSize(width, height, ratio);
        assert(!canvasError(size.width, size.height) && size.width * h === size.height * w, 'exact bounded preset');
    }
    custom.canvas = presetSize(natural.width, natural.height, ratio);
    const result = renderCollage(custom);
    assert(result.width * h === result.height * w, 'preset export');
    assert(collagePlan(custom).cells[0].width === 160, 'padding preserves shot resolution');
}
custom.canvas = {width: 129, height: 73};
const small = collagePlan(custom);
assert(small.width === 129 && small.height === 73 && small.fit < 1, 'custom downscale');
const moved = moveShot(small, 1, 2, 200, 200).cell;
placeShot(custom, small, 1, moved);
const pinned = collagePlan(custom);
assert(JSON.stringify(pinned.cells[0]) === JSON.stringify(small.cells[0]), 'other shot stays put');
assert(pinned.cells[1].x + pinned.cells[1].width === 129 &&
    pinned.cells[1].y + pinned.cells[1].height === 73, 'snap to custom bounds');
assert(pixel(renderCollage(custom), 128, 72) === '0,255,0,255', 'exact custom export position');
custom.canvas = {width: 300, height: 200};
assert(collagePlan(custom).cells[1].x === moved.x + 85, 'custom canvas expands around placed shots');
custom.canvas = {width: 129, height: 73};
assert(JSON.stringify(collagePlan(custom)) === JSON.stringify(pinned), 'no drift after size changes');
assert(collagePlan({...custom, layout: 'Horizontal'}).cells[0].width === 160, 'grid ignores custom canvas');
custom.canvas = {width: 16000, height: 10000};
let invalid = false;
try {
    exportPlan(custom);
} catch {
    invalid = true;
}
assert(invalid, 'invalid fixed sizes cannot silently scale');

const canvas = {
    width: 500, height: 300, gap: 12,
    cells: [
        {x: 0, y: 0, width: 40, height: 20},
        {x: 80, y: 50, width: 100, height: 60},
        {x: 350, y: 210, width: 50, height: 30},
    ],
};
for (const [x, y, left, top, gx, gy] of [
    [3, -1, 0, 0, 0, 0],
    [468, 281, 460, 280, 500, 300],
    [228, 144, 230, 140, 250, 150],
    [81, 51, 80, 50, 80, 50],
    [141, 92, 140, 90, 180, 110],
    [109, 69, 110, 70, 130, 80],
    [183, 111, 180, 110, 180, 110],
    [191, 121, 192, 122, 192, 122],
    [29, 16, 28, 18, 68, 38],
    [351, 211, 351, 211, null, null], // Placeholder
]) {
    const {cell, guideX, guideY} = moveShot(canvas, 0, 2, x, y, 5);
    assert(cell.x === left && cell.y === top && guideX === gx && guideY === gy,
        `freeform snap at ${x}, ${y}`);
}
const bypass = moveShot(canvas, 0, 2, 81, -2);
assert(bypass.cell.x === 81 && bypass.cell.y === 0 && bypass.guideX === null && bypass.guideY === null,
    'unsnapped positions stay inside the canvas');

const layers = {...newCollage(true), layout: 'Freeform',
    shots: [shot(100, 70, 0xff0000ff), shot(40, 20, 0x00ff00ff)]};
const initial = collagePlan(layers);
const {x, y} = initial.cells[0];
placeShot(layers, initial, 1, {...initial.cells[1], x: x + 10, y: y + 10});
const overlap = renderCollage(layers);
assert(pixel(overlap, x + 10, y + 15) === '0,255,0,255', 'later shots draw on top');
assert(pixel(overlap, x + 9, y + 15) === '255,255,255,255', 'frame above lower layer');
const underlay = renderPreview(layers, 500, 500, 1);
assert(pixel(underlay.image, x + 10, y + 15) === '255,0,0,255', 'drag reveals lower layer');
layers.shots.reverse();
layers.spacing = 'Small';
const reordered = collagePlan(layers);
assert(reordered.cells[0].x === x + 10 && reordered.cells[1].y === y, 'positions follow shots');
assert(pixel(renderCollage(layers), x + 10, y + 15) === '255,0,0,255', 'layer order');
placeShot(layers, reordered, 0, {x: -5, y: -10, width: 80, height: 40});
layers.scales.set(layers.shots[0], 2);
const expanded = collagePlan(layers);
assert(expanded.cells[0].x === 0 && expanded.cells[0].width === 80 &&
    expanded.cells[1].x === x + 5 && expanded.cells[1].y === y + 10, 'resize extends canvas');
layers.freeform = null;
assert(collagePlan(layers).cells[0].x > 0, 'reset returns shots to grid');

options.shots = [shot(36, 22, 0xff0000ff), shot(36, 22, 0x000000ff)];
for (const background of Object.keys(BACKGROUNDS)) {
    const image = renderCollage({...options, background});
    assert(pixel(image, 0, 0).endsWith(background === 'Clear' ? ',0' : ',255'), background);
    assert(!image.get_option('tEXt::Source'), 'metadata omitted');
}
options.spacing = 'None';
const pair = renderCollage(options);
assert(pair.width === 72 && pair.height === 22 && pixel(pair, 36, 0) === '0,0,0,255', 'flush pair');
const jpeg = await encodeImage(pair, null, 'JPEG');
assert(jpeg.get_data()[0] === 255 && jpeg.get_data()[1] === 216, 'JPEG signature');
const decoded = GdkPixbuf.Pixbuf.new_from_stream(Gio.MemoryInputStream.new_from_bytes(jpeg), null);
assert(decoded.width === 72 && decoded.height === 22, 'JPEG decoded');
const huge = exportPlan({...options, shots: Array(6).fill({width: 7680, height: 4320}), count: 6});
assert(huge.scaled && huge.width <= 16384 && huge.width * huge.height <= 32000000, 'bounded output');
print('Collage tests passed for all layouts, backgrounds, previews and JPEG output.');
