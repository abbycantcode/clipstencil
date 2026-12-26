/* SPDX-License-Identifier: GPL-2.0-or-later */

// Keep the crop in stage coordinates. Only the readout and export round to pixels.
export function cropHandles({left, top, right, bottom}) {
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
    const handles = [
        ['NW', left, top], ['NE', right, top],
        ['SW', left, bottom], ['SE', right, bottom],
    ];
    if (right - left >= 36)
        handles.push(['N', x, top], ['S', x, bottom]);
    if (bottom - top >= 36)
        handles.push(['W', left, y], ['E', right, y]);
    return handles;
}

export function cropHandleAt(crop, [x, y]) {
    let nearest = null;
    let distance = 7;
    for (const [edge, hx, hy] of cropHandles(crop)) {
        const delta = Math.hypot(hx - x, hy - y);
        if (delta <= distance) {
            nearest = edge;
            distance = delta;
        }
    }
    return nearest;
}

export function adjustCrop(crop, edge, dx, dy, screen) {
    const {left, top, right, bottom} = crop;
    const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
    if (edge === 'move') {
        dx = clamp(dx, screen.left - left, screen.right - right);
        dy = clamp(dy, screen.top - top, screen.bottom - bottom);
        return {left: left + dx, top: top + dy, right: right + dx, bottom: bottom + dy};
    }
    // Keep the opposite edge anchored and at least two stage pixels visible.
    return {
        left: edge.includes('W') ? clamp(left + dx, screen.left, right - 2) : left,
        top: edge.includes('N') ? clamp(top + dy, screen.top, bottom - 2) : top,
        right: edge.includes('E') ? clamp(right + dx, left + 2, screen.right) : right,
        bottom: edge.includes('S') ? clamp(bottom + dy, top + 2, screen.bottom) : bottom,
    };
}
