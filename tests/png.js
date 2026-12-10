import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';

const {pixelBounds, pixelRedactions, flattenPixbuf, encodePng} = await import('../extension/png.js').catch(error => {
    throw new Error(`PNG renderer unavailable: ${error.message}`);
});

function equal(actual, expected, label) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function rgba(pixbuf, x, y) {
    const start = y * pixbuf.get_rowstride() + x * pixbuf.get_n_channels();
    return Array.from(pixbuf.get_pixels().slice(start, start + pixbuf.get_n_channels()));
}

const crop = {left: 4, top: 5, right: 12, bottom: 11};
const mask = {left: 2, top: 7, right: 7, bottom: 12};
const source = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, 8, 6);
source.fill(0xff3366ff);
source.set_option('tEXt::Source', 'synthetic secret');

equal(pixelBounds({left: 1, top: 3, right: 9, bottom: 6}, 1.25, 1.5, 10, 9),
    {left: 1, top: 4, right: 10, bottom: 9}, 'fractional bounds round outward and clamp');

equal(pixelRedactions([{left: 12, top: 3, right: 20.4, bottom: 10}],
    {left: 20, top: 2, right: 30, bottom: 12}, 1, 1, 64, 64),
[{left: 20, top: 3, right: 21, bottom: 10}], 'a rounded crop edge retains its masked source pixel');

const bytes = await encodePng(flattenPixbuf(source, crop, null, [mask]), null);
const png = GdkPixbuf.Pixbuf.new_from_stream(Gio.MemoryInputStream.new_from_bytes(bytes), null);
equal([png.get_width(), png.get_height()], [8, 6], 'crop size');
equal(rgba(png, 0, 1), [255, 51, 102, 255], 'pixel above mask');
equal(rgba(png, 0, 2), [0, 0, 0, 255], 'left crop edge');
equal(rgba(png, 2, 5), [0, 0, 0, 255], 'bottom crop edge');
equal(rgba(png, 3, 5), [255, 51, 102, 255], 'pixel next to mask');
equal(rgba(source, 0, 2), [255, 51, 102, 255], 'source stays intact in memory');
equal(png.get_option('tEXt::Source'), null, 'source metadata is omitted');

print('PNG tests passed: scale rounding, edge clipping, opaque replacement, and no source metadata.');
