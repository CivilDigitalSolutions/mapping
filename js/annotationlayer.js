/* global L */
// Annotations as map shapes: a dot with words beside it, an arrow, a measured
// line, a shaded area or a circle, with their measurements written beside them
// when asked for. The PDF and video exports draw these same layers; see drawOverlays in
// capture.js, which recognises them by the `dmAnno` mark put on each one here.
//
// This module is given the map rather than importing it, so it stays independent
// of mapview.js (which has quite enough to do already).

import { annoLabelIcon, annoArrowHead, annoTagIcon } from './icons.js';
import { KIND_LABELS, annoMeasure } from './annotations.js';
import { circleRing, ringCentroid } from './measure.js';
import { esc } from './util.js';

/** Sits above the markers and the stop/gap/jump symbols, below Leaflet's tooltips (650). */
const PANE = 'dmAnno';
const PANE_Z = 646;

export const AREA_FILL_OPACITY = 0.18;
export const SHAFT_WEIGHT = 3;

let renderer = null;

function ensurePane(map) {
  if (!map.getPane(PANE)) map.createPane(PANE).style.zIndex = PANE_Z;
  renderer = renderer || L.svg({ pane: PANE, padding: 0.5 });
  return renderer;
}

/**
 * The direction from `from` to `to` as it appears on screen, in degrees
 * clockwise from straight up. Lines are drawn straight in the map's projection,
 * so this angle is the same at every zoom level.
 */
export function screenAngle(map, from, to) {
  const z = 12; // any zoom gives the same angle; the projection only scales
  const crs = map?.options.crs || L.CRS.EPSG3857;
  const a = crs.latLngToPoint(L.latLng(from.lat, from.lon), z);
  const b = crs.latLngToPoint(L.latLng(to.lat, to.lon), z);
  return (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI;
}

/** The middle of an area (its centre of mass), for placing its words. */
export function ringCentre(ring) {
  return ringCentroid(ring);
}

/** "Arrow: the lorry turned here", for hover text and screen readers. */
export function annoTitle(a) {
  return a.text ? `${KIND_LABELS[a.kind]}: ${a.text}` : KIND_LABELS[a.kind];
}

/** A dot with the words beside it, as an icon. */
function labelIcon(text, color) {
  const icon = annoLabelIcon(text, color);
  return { svg: icon.svg, w: icon.w, h: icon.h, anchor: icon.anchor, cls: 'dm-anno-label' };
}

/** The measurements written on the map beside a shape, as an icon. */
function tagIcon(lines, place) {
  const icon = annoTagIcon(lines, place);
  return { svg: icon.svg, w: icon.w, h: icon.h, anchor: icon.anchor, cls: 'dm-anno-label dm-anno-tag' };
}

/**
 * What one annotation is made of, as plain shapes with no map: outlines
 * (`ring`, filled), lines (`points`) and icons placed at a spot (`at`), each with
 * its look, hover text, and `kind` (area / shaft / head / label), which says in
 * which order the exports draw it. Points are [lat, lon].
 * The on-screen map turns these into Leaflet layers (below), and the
 * interactive map file stores them as they are, so all of them look the same.
 */
export function annoParts(a) {
  const out = [];
  const title = annoTitle(a);
  const m = a.measure ? annoMeasure(a) : null;
  const ll = (p) => [p.lat, p.lon];

  if (a.kind === 'area' || a.kind === 'circle') {
    // A circle is drawn as a fine outline, so the exports draw it like any other area
    const ring = a.kind === 'circle' ? circleRing(a.at, a.radius) : a.ring;
    out.push({ kind: 'area', ring: ring.map(ll), style: { className: 'dm-anno-area', color: a.color, weight: 2, opacity: 0.95, fillColor: a.color, fillOpacity: AREA_FILL_OPACITY }, tip: m ? `${title} · ${m.brief}` : title });
    const centre = a.kind === 'circle' ? a.at : ringCentre(a.ring);
    // The centre gets a dot when it means something: a circle's, or one whose position is measured
    if (a.text || a.kind === 'circle' || m) out.push({ kind: 'label', at: ll(centre), icon: labelIcon(a.text, a.color), tip: title });
    if (m) out.push({ kind: 'label', at: ll(centre), icon: tagIcon(m.tag, 'below'), tip: title });
    return out;
  }

  const shaft = { className: 'dm-anno-shaft', color: a.color, weight: SHAFT_WEIGHT, opacity: 0.95 };

  if (a.kind === 'line') {
    out.push({ kind: 'shaft', points: a.points.map(ll), style: shaft, tip: m ? `${title} · ${m.brief}` : title });
    // A dot at each end shows exactly where the measuring starts and stops
    const first = a.points[0], last = a.points[a.points.length - 1];
    out.push({ kind: 'label', at: ll(first), icon: labelIcon(a.text, a.color), tip: title });
    out.push({ kind: 'label', at: ll(last), icon: labelIcon('', a.color), tip: title });
    if (m) out.push({ kind: 'label', at: ll(last), icon: tagIcon(m.tag, 'beside'), tip: title });
    return out;
  }

  if (a.kind === 'arrow') {
    out.push({ kind: 'shaft', points: [ll(a.from), ll(a.to)], style: shaft, tip: title });
    const head = annoArrowHead(a.color, screenAngle(null, a.from, a.to));
    out.push({ kind: 'head', at: ll(a.to), icon: { svg: head.svg, w: head.w, h: head.h, anchor: head.anchor, cls: 'dm-anno-head' }, tip: title });
    // The words sit at the tail, so the pointing end stays clear
    if (a.text) out.push({ kind: 'label', at: ll(a.from), icon: labelIcon(a.text, a.color), tip: title });
    return out;
  }

  return [{ kind: 'label', at: ll(a.at), icon: labelIcon(a.text, a.color), tip: title }];
}

/**
 * Build the layers for one annotation. Each layer carries `dmAnno` so the
 * exports know what it is and in which order to draw it.
 * `seq` keeps the drawing order the same on the map and in exports.
 */
function layersFor(map, a, seq) {
  return annoParts(a).map((part) => {
    let layer;
    if (part.icon) {
      const ic = part.icon;
      layer = L.marker(part.at, { pane: PANE, keyboard: false, title: part.tip, icon: L.divIcon({ className: ic.cls, html: ic.svg, iconSize: [ic.w, ic.h], iconAnchor: ic.anchor }) });
    } else {
      const style = { pane: PANE, ...part.style };
      layer = part.ring
        ? L.polygon(part.ring, { ...style, renderer: ensurePane(map), bubblingMouseEvents: false })
        : L.polyline(part.points, { ...style, renderer: ensurePane(map), bubblingMouseEvents: false });
      layer.dmStyle = style; // the resting look, whatever the mouse is doing
      layer.bindTooltip(esc(part.tip), { sticky: true }); // Leaflet shows a string as HTML, and the words may come from someone else's project file
    }
    layer.dmAnno = { kind: part.kind, seq, id: a.id };
    return layer;
  });
}

/**
 * Draw `items` into a fresh layer group and add it to the map.
 * `onClick(id)` is called when one is clicked. Returns the group, which the
 * caller keeps so it can be removed before drawing again.
 */
export function drawAnnoLayer(map, items, { onClick = null } = {}) {
  ensurePane(map);
  const group = L.layerGroup([], { pane: PANE });
  items.forEach((a, seq) => {
    for (const layer of layersFor(map, a, seq)) {
      if (onClick) {
        layer.on('click', (e) => { L.DomEvent.stopPropagation(e); onClick(a.id); });
        if (layer instanceof L.Path) {
          const base = layer.dmStyle;
          const shaded = a.kind === 'area' || a.kind === 'circle';
          layer.on('mouseover', () => layer.setStyle({ weight: (base.weight || 2) + 1.5, ...(shaded ? { fillOpacity: AREA_FILL_OPACITY + 0.18 } : {}) }));
          layer.on('mouseout', () => layer.setStyle(base));
        }
      }
      layer.addTo(group);
    }
  });
  group.addTo(map);
  return group;
}
