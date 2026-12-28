/* SPDX-License-Identifier: GPL-2.0-or-later */
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import Rsvg from 'gi://Rsvg';

export function pixelBounds(rect, scaleX, scaleY, width, height) {
    const clamp = (value, size) => Math.min(size, Math.max(0, value));
    return {
        left: clamp(Math.floor(rect.left * scaleX), width),
        top: clamp(Math.floor(rect.top * scaleY), height),
        right: clamp(Math.ceil(rect.right * scaleX), width),
        bottom: clamp(Math.ceil(rect.bottom * scaleY), height),
    };
}

function intersect(a, b) {
    const left = Math.max(a.left, b.left);
    const top = Math.max(a.top, b.top);
    const right = Math.min(a.right, b.right);
    const bottom = Math.min(a.bottom, b.bottom);
    return left < right && top < bottom ? {left, top, right, bottom} : null;
}

export function pixelRedactions(rectangles, crop, scaleX, scaleY, width, height) {
    // Clip after mapping to pixels. Two logically separate edges can still
    // cover the same boundary pixel when both are rounded outward.
    return rectangles.map(rect => intersect(pixelBounds(rect, scaleX, scaleY, width, height), crop))
        .filter(Boolean);
}

export function boardPadding(width, height) {
    return Math.max(12, Math.min(96, Math.round(Math.min(width, height) * 0.08)));
}

function renderBoard(width, height, padding) {
    const outerWidth = width + padding * 2;
    const outerHeight = height + padding * 2;
    const rim = Math.max(1, Math.round(padding / 24));
    const frame = `x="${padding - rim}" y="${padding - rim}" width="${width + 2 * rim}" height="${height + 2 * rim}" rx="${rim * 1.5}"`;

    // Feather the shadow with translucent strokes around the perimeter.
    // This avoids a full-screen blur on the Shell thread.
    const shadows = [];
    const spread = Math.round(padding * 0.6);
    for (let i = 1; i <= spread; i++) {
        const opacity = 0.38 * (1 - i / (spread + 1)) / spread;
        shadows.push(`<rect ${frame} stroke-width="${2 * i}" stroke-opacity="${opacity}" transform="translate(0 ${i * 0.45})"/>`);
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${outerWidth}" height="${outerHeight}">
        <defs>
            <linearGradient id="mist" x2="100%" y2="100%">
                <stop stop-color="#edf3f8"/>
                <stop offset="0.5" stop-color="#d9e5ef"/>
                <stop offset="1" stop-color="#c8cfe5"/>
            </linearGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#mist)"/>
        <g fill="none" stroke="#182c49" stroke-linejoin="round">${shadows.join('')}</g>
        <rect ${frame} fill="#ffffff"/>
    </svg>`;
    return Rsvg.Handle.new_from_data(new TextEncoder().encode(svg)).get_pixbuf();
}

export function flattenPixbuf(source, crop, annotations, masks, board = false) {
    const width = crop.right - crop.left;
    const height = crop.bottom - crop.top;
    if (width !== source.get_width() || height !== source.get_height())
        throw new Error('Captured pixels do not match the selected region');

    const padding = board ? boardPadding(width, height) : 0;
    const image = board ? renderBoard(width, height, padding)
        : GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, source.get_has_alpha(), 8, width, height);
    // Work in crop coordinates so the board never scales or clips a redaction.
    const output = board ? image.new_subpixbuf(padding, padding, width, height) : image;
    source.copy_area(0, 0, width, height, output, 0, 0);
    if (annotations) {
        if (annotations.get_width() !== width || annotations.get_height() !== height)
            throw new Error('Annotation pixels do not match the selected region');
        annotations.composite(output, 0, 0, width, height, 0, 0, 1, 1,
            GdkPixbuf.InterpType.NEAREST, 255);
    }
    for (const {left, top, right, bottom} of masks.map(mask => intersect(mask, crop)).filter(Boolean)) {
        output.new_subpixbuf(left - crop.left, top - crop.top, right - left, bottom - top)
            .fill(0x000000ff);
    }
    return image;
}

export async function encodePng(pixbuf, cancellable) {
    const stream = Gio.MemoryOutputStream.new_resizable();
    try {
        await new Promise((resolve, reject) => {
            pixbuf.save_to_streamv_async(stream, 'png', [], [], cancellable, (_source, result) => {
                try {
                    GdkPixbuf.Pixbuf.save_to_stream_finish(result);
                    resolve();
                } catch (error) {
                    reject(error);
                }
            });
        });
    } finally {
        stream.close(null);
    }
    return stream.steal_as_bytes();
}
