// Splitting some of a dataset's points out into a new dataset of their own,
// which can then be styled separately. Used by the Table view (tick the rows)
// and the map's lasso (draw round the points). No DOM here, so it can be tested.

/**
 * A new name for the split-off points: "Van A (split)", or "Van A (split 2)"
 * and so on when that's taken.
 */
export function splitName(name, taken) {
  const names = new Set(taken);
  let candidate = `${name} (split)`;
  for (let n = 2; names.has(candidate); n++) candidate = `${name} (split ${n})`;
  return candidate;
}

/**
 * A colour and shape for the new dataset: the first colour in `palette` that no
 * other dataset uses (and a shape different from the original's), so it stands
 * out straight away. Once every colour is used, carry on round the palette.
 */
export function splitStyle(style, others, palette, shapes) {
  const used = new Set(others.map((d) => d.style?.color));
  const start = palette.indexOf(style.color); // -1 for a custom colour: start at the beginning
  let color = palette[(start + 1) % palette.length];
  for (let k = 1; k <= palette.length; k++) {
    const c = palette[(start + k) % palette.length];
    if (!used.has(c)) { color = c; break; }
  }
  const shape = shapes[(Math.max(0, shapes.indexOf(style.shape)) + 1) % shapes.length];
  return { ...style, color, shape };
}

/**
 * Split `chosen` (a Set of point objects) out of `ds`.
 * Returns { keep, move } with points in their original file order, or
 * { error } when there's nothing to split or it would leave `ds` empty.
 */
export function splitPoints(ds, chosen) {
  const move = ds.points.filter((p) => chosen.has(p));
  if (!move.length) return { error: 'Select some points to split off first.' };
  if (move.length === ds.points.length) {
    return { error: 'That would move every point. Leave at least one point behind, or use Style to change the whole dataset.' };
  }
  return { keep: ds.points.filter((p) => !chosen.has(p)), move };
}

/** Is a point [x, y] inside a polygon given as [[x, y], ...]? (Even-odd rule.) */
export function insidePolygon(pt, poly) {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
