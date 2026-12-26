import GdkPixbuf from 'gi://GdkPixbuf';
import {renderPixbuf, markSvg, remapMark, bendPoint, markBounds, markHitsCrop, markContains,
    nextStep, resizeMark, snapEndpoint, textFont} from '../extension/marks.js';
import {adjustCrop, cropHandleAt, cropHandles} from '../extension/crop.js';
import {flattenPixbuf} from '../extension/png.js';

function check(condition, message) {
    if (!condition)
        throw new Error(message);
}

function pixel(pixbuf, x, y) {
    const channels = pixbuf.get_n_channels();
    const start = y * pixbuf.get_rowstride() + x * channels;
    return [...pixbuf.get_pixels().slice(start, start + channels)].join();
}

const crop = {left: 4, top: 6, right: 104, bottom: 86};
const red = '#ff0000';
const make = (tool, extra = {}) => ({
    tool, color: red, width: 4, fill: true,
    points: [[12, 20], [52, 60]], ...extra,
});

for (const tool of ['pen', 'highlighter', 'line', 'arrow', 'curve', 'rectangle',
    'ellipse', 'triangle', 'diamond', 'text', 'step', 'redact', 'spotlight']) {
    const mark = make(tool, {text: 'Header <tag> & value', number: 1});
    const layer = renderPixbuf([mark], crop, 100, 80);
    check(layer.get_has_alpha() && layer.get_width() === 100, `Invalid layer for ${tool}`);
    const pixels = layer.get_pixels();
    const stride = layer.get_rowstride();
    check(Array.from({length: 80}, (_, y) => pixels.subarray(y * stride, y * stride + 400))
        .some(row => row.some((value, i) => i % 4 === 3 && value > 0)), `Invisible mark for ${tool}`);
}
check(markSvg(make('text', {text: '<image/> & label'})).includes('&lt;image/&gt; &amp; label'),
    'Labels must be escaped');
const label = make('text', {text: 'iiiiiiii', points: [[20, 20]]});
check(textFont(label).label === 'General Sans', 'General Sans must be the default label font');
const monoLabel = {...label, font: 'mono'};
const serifLabel = {...label, font: 'serif'};
check(markBounds(monoLabel).right > markBounds(serifLabel).right,
    'Label bounds must follow the glyphs in the chosen font');
const movedLabel = remapMark(monoLabel, (x, y) => [x + 15, y + 25]);
check(markBounds(movedLabel).right === markBounds(monoLabel).right + 15,
    'Translated labels must carry their measured bounds');
check(!markContains(movedLabel, [20, 32]) && markContains(movedLabel, [42, 54]),
    'A moved label must be hit-tested at its new position');
const clippedLabel = {...label, text: 'Hello', points: [[15, 85]]};
check(markBounds(clippedLabel).top >= crop.bottom && markContains(clippedLabel, [15, 85]),
    'The insertion point must stay draggable when a label is clipped by the crop');
check(bendPoint([0, 0], [100, 0])[1] !== 0, 'Curves need a visible initial bend');
check(remapMark(make('line'), (x, y) => [x + 20, y + 10]).points[0][0] === 32,
    'Move must translate mark points');
check(!markHitsCrop(make('rectangle', {points: [[200, 200], [230, 260]]}), crop),
    'An edit outside the crop cannot qualify for export');
const thickArrow = make('arrow', {points: [[40, 50], [80, 50]], width: 7});
const arrowheadCrop = {left: 60, top: 58, right: 85, bottom: 65};
check(markHitsCrop(thickArrow, arrowheadCrop), 'Export must include an arrowhead when its shaft is outside the crop');
const diagonal = make('line', {points: [[5, 5], [100, 100]]});
check(!markContains(diagonal, [20, 80]), 'A line must not steal clicks in the empty area of its bounds');
check(markContains(diagonal, [43, 45]), 'The line stroke should be selectable');
check(!markContains(make('ellipse', {fill: false}), [32, 40]), 'A hollow ellipse must allow clicking through');
check(markContains(make('ellipse'), [32, 40]), 'A filled ellipse should be selectable inside');
const snapped = snapEndpoint([4, 6], [24, 6], crop);
check(snapped[0] === 24 && snapped[1] === 6, 'A snapped horizontal line can start at the top edge');
check(nextStep([make('pen'), make('step', {number: 4}), make('step', {number: 2})]) === 5,
    'Duplicating a step should continue the sequence');

const screen = {left: 0, top: 0, right: 200, bottom: 100};
check(cropHandles(crop).length === 8 && cropHandleAt(crop, [53, 6]) === 'N',
    'Large crops should support corner and edge handles');
check(cropHandles({...crop, right: 10, bottom: 10}).length === 4,
    'Tiny crops should only show corners');
const moved = adjustCrop(crop, 'move', 144, -10, screen);
check(moved.left === 100 && moved.top === 0 && moved.right === 200 && moved.bottom === 80,
    'Moving the crop must preserve dimensions and clamp at screen edges');
const shrunk = adjustCrop(crop, 'SW', 500, -500, screen);
check(shrunk.left === 102 && shrunk.bottom === 8 && shrunk.right === 104 && shrunk.top === 6,
    'Resize must stop at two pixels without flipping');

const focus = make('spotlight');
const second = make('spotlight', {points: [[28, 25], [80, 70]]});
check(markContains(focus, [30, 40]) && markBounds(resizeMark(focus, 0, [8, 12])).left === 8,
    'Spotlights should be movable and resizable');
const lights = renderPixbuf([focus, second], crop, 200, 160);
check(pixel(lights, 72, 68) === '0,0,0,0', 'Overlapping spotlights must stay clear at 2×');
check(pixel(lights, 5, 5) === pixel(renderPixbuf([focus], crop, 200, 160), 5, 5)
    && pixel(lights, 5, 5) !== '0,0,0,0', 'Spotlights should dim the background only once');
const hidden = renderPixbuf([make('spotlight', {points: [[130, 90], [170, 100]]})], crop, 100, 80);
check(pixel(hidden, 20, 20) === '0,0,0,0', 'Off-crop spotlights must not shade the image');
const layered = renderPixbuf([make('redact'), make('rectangle'), focus], crop, 100, 80);
check(pixel(layered, 20, 24) === '0,0,0,255', 'Redactions must remain above spotlights and annotations');

const source = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, 100, 80);
source.fill(0x2080e0ff);
const layer = renderPixbuf([make('rectangle')], crop, 100, 80);
const output = flattenPixbuf(source, crop, layer, [{left: 20, top: 25, right: 35, bottom: 40}]);
check(pixel(output, 12, 17) === '255,0,0,255', 'Annotation was not composited');
check(pixel(output, 20, 24) === '0,0,0,255', 'Redaction must cover annotation and source');
check(pixel(source, 20, 24) === '32,128,224,255', 'Source was changed');
const annotationOnly = flattenPixbuf(source, crop, layer, []);
check(pixel(annotationOnly, 20, 24) === '255,0,0,255', 'Annotation alone must export');
print('Mark tests passed for every drawing tool, remapping, crop filtering, and annotation-only export.');
