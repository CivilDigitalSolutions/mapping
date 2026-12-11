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
  const a = map.options.crs.latLngToPoint(L.latLng(from.lat, from.lon), z);
  const b = map.options.crs.latLngToPoint(L.latLng(to.lat, to.lon), z);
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

/** A label marker (a dot with the words beside it) at one spot. */
function labelMarker(at, text, color, seq, title) {
  const icon = annoLabelIcon(text, color);
  return L.marker([at.lat, at.lon], {
    pane: PANE,
    keyboard: false,
    title,
    icon: L.divIcon({ className: 'dm-anno-label', html: icon.svg, iconSize: [icon.w, icon.h], iconAnchor: icon.anchor }),
  });
}

/** The measurements written on the map beside a shape. */
function tagMarker(at, lines, place, title) {
  const icon = annoTagIcon(lines, place);
  return L.marker([at.lat, at.lon], {
    pane: PANE,
    keyboard: false,
    title,
    icon: L.divIcon({ className: 'dm-anno-label dm-anno-tag', html: icon.svg, iconSize: [icon.w, icon.h], iconAnchor: icon.anchor }),
  });
}

/**
 * Build the layers for one annotation. Each layer carries `dmAnno` so the
 * exports know what it is and in which order to draw it.
 * `seq` keeps the drawing order the same on the map and in exports.
 */
function layersFor(map, a, seq) {
  const out = [];
  const mark = (layer, kind) => { layer.dmAnno = { kind, seq, id: a.id }; out.push(layer); return layer; };
  const title = annoTitle(a);

  const m = a.measure ? annoMeasure(a) : null;

  if (a.kind === 'area' || a.kind === 'circle') {
    const style = { pane: PANE, className: 'dm-anno-area', color: a.color, weight: 2, opacity: 0.95, fillColor: a.color, fillOpacity: AREA_FILL_OPACITY };
    // A circle is drawn as a fine outline, so the exports draw it like any other area
    const ring = a.kind === 'circle' ? circleRing(a.at, a.radius) : a.ring;
    const poly = L.polygon(ring.map((p) => [p.lat, p.lon]), { ...style, renderer: ensurePane(map), bubblingMouseEvents: false });
    poly.dmStyle = style; // the resting look, whatever the mouse is doing
    poly.bindTooltip(m ? `${title} · ${m.brief}` : title, { sticky: true });
    mark(poly, 'area');
    const centre = a.kind === 'circle' ? a.at : ringCentre(a.ring);
    // The centre gets a dot when it means something: a circle's, or one whose position is measured
    if (a.text || a.kind === 'circle' || m) mark(labelMarker(centre, a.text, a.color, seq, title), 'label');
    if (m) mark(tagMarker(centre, m.tag, 'below', title), 'label');
    return out;
  }

  if (a.kind === 'line') {
    const style = { pane: PANE, className: 'dm-anno-shaft', color: a.color, weight: SHAFT_WEIGHT, opacity: 0.95 };
    const line = L.polyline(a.points.map((p) => [p.lat, p.lon]), { ...style, renderer: ensurePane(map), bubblingMouseEvents: false });
    line.dmStyle = style;
    line.bindTooltip(m ? `${title} · ${m.brief}` : title, { sticky: true });
    mark(line, 'shaft');
    // A dot at each end shows exactly where the measuring starts and stops
    const first = a.points[0], last = a.points[a.points.length - 1];
    mark(labelMarker(first, a.text, a.color, seq, title), 'label');
    mark(labelMarker(last, '', a.color, seq, title), 'label');
    if (m) mark(tagMarker(last, m.tag, 'beside', title), 'label');
    return out;
  }

  if (a.kind === 'arrow') {
    const style = { pane: PANE, className: 'dm-anno-shaft', color: a.color, weight: SHAFT_WEIGHT, opacity: 0.95 };
    const shaft = L.polyline([[a.from.lat, a.from.lon], [a.to.lat, a.to.lon]], {
      ...style, renderer: ensurePane(map), bubblingMouseEvents: false,
    });
    shaft.dmStyle = style;
    shaft.bindTooltip(title, { sticky: true });
    mark(shaft, 'shaft');
    const head = annoArrowHead(a.color, screenAngle(map, a.from, a.to));
    mark(L.marker([a.to.lat, a.to.lon], {
      pane: PANE, keyboard: false, title,
      icon: L.divIcon({ className: 'dm-anno-head', html: head.svg, iconSize: [head.w, head.h], iconAnchor: head.anchor }),
    }), 'head');
    // The words sit at the tail, so the pointing end stays clear
    if (a.text) mark(labelMarker(a.from, a.text, a.color, seq, title), 'label');
    return out;
  }

  return [mark(labelMarker(a.at, a.text, a.color, seq, title), 'label')];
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
