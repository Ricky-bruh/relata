// Computes positions for entities, relationship diamonds and attribute "lollipops".
import { Attr, Card, Diagram, Relation, identifyingRelation } from "./parser";

export const FONT_SIZE = 13;      // attributes
export const TITLE_SIZE = 15;     // entity names
export const REL_SIZE = 14;       // relationship names
export const CARD_SIZE = 14;      // cardinalities
const COL_W = 400;
const ROW_H = 270;
const CHAIN_V = 260;              // distance between entities in a vertical chain
const ENTITY_H = 56;
const DIAMOND_H = 70;
const ATTR_LEN = 34;
const EDGE_MARGIN = 32; // degrees kept free around each connecting line

export interface Point { x: number; y: number; }

export interface Box {
  id: string;        // "e:<entity>" or "r:<index>" — used for hover highlighting
  nbr: string[];     // ids of the shapes connected to this one
  cx: number; cy: number; w: number; h: number;
  label: string;
  shape: "rect" | "diamond";
  assoc?: boolean;
  weak?: boolean;        // weak entity: double rectangle
  identifying?: boolean; // identifying relationship: double diamond
}

export interface AttrMark {
  owner: string;     // id of the box it belongs to
  from: Point; to: Point; key: boolean; name: string;
  labelAt: Point; anchor: "start" | "middle" | "end";
  composite?: boolean; // has sub-attributes (drawn as a hollow oval end)
}

export interface Edge {
  ids: string[];     // the two shapes it connects
  from: Point; to: Point;
  card?: { text: string; at: Point; anchor: "start" | "middle" | "end" };
}

/** Generalization: lines from the children joining into one arrow pointing at the parent. */
export interface IsaMark {
  ids: string[];
  lines: Point[][];
  tip: Point;        // arrow tip on the parent's border
  angle: number;     // direction the arrow points (degrees)
  total: boolean;    // filled arrow = total, hollow = partial
  label: { text: string; at: Point; anchor: "start" | "middle" | "end" };
}

export interface Layout {
  boxes: Box[];
  edges: Edge[];
  attrs: AttrMark[];
  isas: IsaMark[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export function textWidth(s: string, size = FONT_SIZE): number {
  // monospace font: every glyph is ~0.6em wide
  return [...s].length * size * 0.6;
}

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const angleOf = (from: Box, to: Box) => deg(Math.atan2(to.cy - from.cy, to.cx - from.cx));

/** Point where a ray from the shape's centre at `angle` leaves the shape. */
function boundary(b: Box, angleDeg: number): Point {
  const dx = Math.cos(rad(angleDeg));
  const dy = Math.sin(rad(angleDeg));
  const hw = b.w / 2;
  const hh = b.h / 2;
  let t: number;
  if (b.shape === "rect") {
    t = Math.min(Math.abs(dx) > 1e-9 ? hw / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? hh / Math.abs(dy) : Infinity);
  } else {
    t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  }
  return { x: b.cx + dx * t, y: b.cy + dy * t };
}

/** Spread `n` angles into the free gaps between the given edge angles. */
function spreadAngles(edges: number[], n: number): number[] {
  if (n === 0) return [];
  if (edges.length === 0) {
    if (n === 1) return [-90];
    return Array.from({ length: n }, (_, i) => -90 + (i * 360) / n);
  }
  const sorted = edges.map((a) => ((a % 360) + 360) % 360).sort((a, b) => a - b);
  const gaps = sorted.map((start, i) => {
    const end = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + 360;
    const usable = Math.max(0, end - start - 2 * EDGE_MARGIN);
    return { start: start + EDGE_MARGIN, usable, count: 0 };
  });
  for (let i = 0; i < n; i++) {
    let best = gaps[0];
    for (const g of gaps) if (g.usable / (g.count + 1) > best.usable / (best.count + 1)) best = g;
    best.count++;
  }
  const out: number[] = [];
  for (const g of gaps) {
    for (let j = 0; j < g.count; j++) out.push(g.start + (g.usable * (j + 0.5)) / g.count);
  }
  return out;
}


function insideBox(b: Box, x: number, y: number) {
  const ax = Math.abs(x - b.cx), ay = Math.abs(y - b.cy);
  return b.shape === "rect" ? ax <= b.w / 2 && ay <= b.h / 2 : ax / (b.w / 2) + ay / (b.h / 2) <= 1;
}

/** Bisection: from a point inside `b`, walk along (ux,uy) to where it leaves the shape. */
function exitPoint(b: Box, x: number, y: number, ux: number, uy: number): Point {
  let lo = 0, hi = Math.max(b.w, b.h);
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (insideBox(b, x + ux * mid, y + uy * mid)) lo = mid; else hi = mid;
  }
  return { x: x + ux * hi, y: y + uy * hi };
}

type Anchor = "start" | "middle" | "end";

function textBoxAt(text: string, x: number, y: number, anchor: Anchor, size: number): { x0: number; y0: number; x1: number; y1: number } {
  const w = textWidth(text, size);
  const x0 = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
  return { x0, y0: y - size, x1: x0 + w, y1: y + 3 };
}

/**
 * Cardinality label next to a line: `dist` px along the line from `p`, then off to one side.
 * Tries both sides and keeps the one that doesn't touch the given shapes.
 */
type TB = { x0: number; y0: number; x1: number; y1: number };

function segHitsBox(a: Point, b: Point, q: TB) {
  // sample the segment: cheap and good enough for label boxes
  for (let i = 0; i <= 20; i++) {
    const x = a.x + ((b.x - a.x) * i) / 20, y = a.y + ((b.y - a.y) * i) / 20;
    if (x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1) return true;
  }
  return false;
}

function cardLabel(text: string, p: Point, ux: number, uy: number, avoid: Box[], placed: TB[],
                   lines: [Point, Point][] = [], side?: Point) {
  const size = CARD_SIZE;
  let best: { at: Point; anchor: Anchor; pen: number; tb: TB } | null = null;
  for (const dist of [24, 44, 64]) {
    const base = { x: p.x + ux * dist, y: p.y + uy * dist };
    for (const [i, n] of (side ? [side] : [{ x: -uy, y: ux }, { x: uy, y: -ux }]).entries()) {
      let x = base.x + n.x * 9, y = base.y + n.y * 9;
      let anchor: Anchor = "middle";
      if (n.x > 0.35) { anchor = "start"; y += 4.5; }
      else if (n.x < -0.35) { anchor = "end"; y += 4.5; }
      else if (n.y < 0) { y -= 2; }
      else { y += size + 2; }
      const tb = textBoxAt(text, x, y, anchor, size);
      let bad = 0;
      for (const b of avoid)
        if (tb.x1 > b.cx - b.w / 2 - 2 && tb.x0 < b.cx + b.w / 2 + 2 && tb.y1 > b.cy - b.h / 2 - 2 && tb.y0 < b.cy + b.h / 2 + 2) bad++;
      for (const q of placed)
        if (tb.x1 > q.x0 - 3 && tb.x0 < q.x1 + 3 && tb.y1 > q.y0 - 2 && tb.y0 < q.y1 + 2) bad++;
      for (const [a, b] of lines) if (segHitsBox(a, b, { x0: tb.x0 - 2, y0: tb.y0 - 2, x1: tb.x1 + 2, y1: tb.y1 + 2 })) bad++;
      // prefer close to the entity, right / above when nothing is in the way
      const pen = bad * 10 + (dist - 24) / 20 + (n.y > 0.35 ? 0.5 : 0) + (n.x < -0.35 ? 0.3 : 0) + i * 0.1;
      if (!best || pen < best.pen) best = { at: { x, y }, anchor, pen, tb };
    }
  }
  placed.push(best!.tb);
  return { text, at: best!.at, anchor: best!.anchor };
}


function attrLabel(a: Attr) {
  return a.card && !(a.card.min === "1" && a.card.max === "1") ? `${a.name} (${a.card.min},${a.card.max})` : a.name;
}

function labelFor(to: Point, c: number, s: number) {
  let anchor: AttrMark["anchor"] = "middle";
  let lx = to.x;
  let ly = to.y;
  if (c > 0.35) { anchor = "start"; lx += 9; ly += 4.5; }
  else if (c < -0.35) { anchor = "end"; lx -= 9; ly += 4.5; }
  else if (s < 0) { ly -= 10; }
  else { ly += 19; }
  return { labelAt: { x: lx, y: ly }, anchor };
}

function placeAttrs(b: Box, attrs: Attr[], edgeAngles: number[], out: AttrMark[]) {
  const angles = spreadAngles(edgeAngles, attrs.length);
  // longer stubs alternate when a box has many attributes, so labels don't collide
  const crowded = attrs.length > 4;
  attrs.forEach((a, i) => {
    const ang = angles[i];
    const from = boundary(b, ang);
    const kids = a.children?.length ? a.children : null;
    const len = ATTR_LEN + (crowded && i % 2 === 1 ? 18 : 0) + (kids ? 30 : 0);
    const c = Math.cos(rad(ang));
    const s = Math.sin(rad(ang));
    const to = { x: from.x + c * len, y: from.y + s * len };
    if (!kids) {
      out.push({ owner: b.id, from, to, key: a.key, name: attrLabel(a), ...labelFor(to, c, s) });
      return;
    }
    // composite: label beside the end circle, components fan out beyond it
    const side = c >= 0 ? { x: s, y: -c } : { x: -s, y: c }; // the side that reads left-to-right
    const lab = labelFor({ x: to.x + side.x * 10, y: to.y + side.y * 10 }, side.x, side.y);
    out.push({ owner: b.id, from, to, key: a.key, name: attrLabel(a), composite: true, ...lab });
    const spread = Math.min(40, 130 / kids.length);
    kids.forEach((k, j) => {
      const ka = ang + (j - (kids.length - 1) / 2) * spread;
      const kc = Math.cos(rad(ka)), ks = Math.sin(rad(ka));
      const kfrom = { x: to.x + kc * 7, y: to.y + ks * 7 };
      const kto = { x: to.x + kc * 44, y: to.y + ks * 44 };
      out.push({ owner: b.id, from: kfrom, to: kto, key: k.key, name: attrLabel(k), ...labelFor(kto, kc, ks) });
    });
  });
}

function cardText(c: Card) {
  return `(${c.min},${c.max})`;
}

interface RelInfo {
  r: Relation;
  box: Box;
  idx: number;   // index among relations between the same pair
  total: number; // number of relations between the same pair
}

/** If every connected component is a short chain, return the chains (one per row). */
function chainRows(d: Diagram): string[][] | null {
  if (d.isas.length) return null;
  const nb = new Map<string, Set<string>>();
  d.entities.forEach((e) => nb.set(e.id, new Set()));
  d.relations.forEach((r) => {
    if (r.a !== r.b) { nb.get(r.a)!.add(r.b); nb.get(r.b)!.add(r.a); }
  });
  const rows: string[][] = [];
  const seen = new Set<string>();
  for (const e of d.entities) {
    if (seen.has(e.id)) continue;
    // collect component
    const comp: string[] = [];
    const q = [e.id];
    seen.add(e.id);
    while (q.length) {
      const id = q.shift()!;
      comp.push(id);
      nb.get(id)!.forEach((x) => { if (!seen.has(x)) { seen.add(x); q.push(x); } });
    }
    let degSum = 0;
    for (const id of comp) { const dg = nb.get(id)!.size; if (dg > 2) return null; degSum += dg; }
    if (degSum / 2 !== comp.length - 1) return null; // has a cycle
    if (comp.length > 5) return null;
    // walk from an endpoint
    const startId = comp.find((id) => nb.get(id)!.size <= 1)!;
    const row = [startId];
    let prev = "";
    let cur = startId;
    while (row.length < comp.length) {
      const next = [...nb.get(cur)!].find((x) => x !== prev)!;
      prev = cur; cur = next; row.push(cur);
    }
    rows.push(row);
  }
  return rows;
}

function gridPlace(d: Diagram, entityBox: Map<string, Box>) {
  const n = d.entities.length;
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  const adj = new Map<string, string[]>();
  d.entities.forEach((e) => adj.set(e.id, []));
  d.relations.forEach((r) => { adj.get(r.a)!.push(r.b); adj.get(r.b)!.push(r.a); });
  d.isas.forEach((h) => h.children.forEach((c) => { adj.get(h.parent)!.push(c); adj.get(c)!.push(h.parent); }));
  // BFS order keeps connected entities near each other
  const order: string[] = [];
  const seen = new Set<string>();
  for (const e of d.entities) {
    if (seen.has(e.id)) continue;
    const q = [e.id];
    seen.add(e.id);
    while (q.length) {
      const id = q.shift()!;
      order.push(id);
      for (const x of adj.get(id)!) if (!seen.has(x)) { seen.add(x); q.push(x); }
    }
  }
  const occupied = new Set<string>();
  const cell = new Map<string, { col: number; row: number }>();
  d.entities.forEach((e) => { if (e.pos) { cell.set(e.id, e.pos); occupied.add(`${e.pos.col},${e.pos.row}`); } });
  let k = 0;
  for (const id of order) {
    if (cell.has(id)) continue;
    let col: number, row: number;
    do { col = k % cols; row = Math.floor(k / cols); k++; } while (occupied.has(`${col},${row}`));
    occupied.add(`${col},${row}`);
    cell.set(id, { col, row });
  }
  cell.forEach((p, id) => { const b = entityBox.get(id)!; b.cx = p.col * COL_W; b.cy = p.row * ROW_H; });
}

function placeDiamond(info: RelInfo, A: Box, B: Box) {
  const mx = (A.cx + B.cx) / 2;
  const my = (A.cy + B.cy) / 2;
  const len = Math.hypot(B.cx - A.cx, B.cy - A.cy) || 1;
  const px = -(B.cy - A.cy) / len, py = (B.cx - A.cx) / len;
  // spacing between parallel diamonds depends on which way they are stacked
  const step = Math.abs(px) * (info.box.w + 30) + Math.abs(py) * (info.box.h + 30);
  const off = (info.idx - (info.total - 1) / 2) * step;
  info.box.cx = mx + px * off;
  info.box.cy = my + py * off;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const vx = bx - ax, vy = by - ay;
  const L = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L));
  const cx = ax + t * vx, cy = ay + t * vy;
  return { d: Math.hypot(px - cx, py - cy), cx, cy, t };
}

function segmentsCross(a: Box, b: Box, c: Box, d: Box) {
  const o = (p: Box, q: Box, r: Box) => (q.cx - p.cx) * (r.cy - p.cy) - (q.cy - p.cy) * (r.cx - p.cx);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/**
 * Small deterministic force-directed layout for entities + diamonds.
 * Runs several seeded attempts and keeps the one with fewest crossings/overlaps.
 */
function forceLayout(d: Diagram, entityBox: Map<string, Box>, rels: RelInfo[]) {
  interface N { b: Box; r: number; core: number; }
  const nodes: N[] = [];
  const nodeOf = new Map<Box, N>();
  for (const e of d.entities) {
    const b = entityBox.get(e.id)!;
    const core = b.w / 2;
    const n = { b, core, r: core + (e.attrs.length && d.options.attributes ? 60 : 20) };
    nodes.push(n); nodeOf.set(b, n);
  }
  const springs: [N, N, number][] = [];
  for (const ri of rels) {
    const core = ri.box.w / 2;
    const n = { b: ri.box, core, r: core + (ri.r.attrs.length && d.options.attributes ? 45 : 12) };
    nodes.push(n); nodeOf.set(ri.box, n);
    const ids = ri.r.a === ri.r.b ? [ri.r.a] : [ri.r.a, ri.r.b];
    for (const id of ids) {
      const en = nodeOf.get(entityBox.get(id)!)!;
      springs.push([en, n, en.core + n.core + (ids.length === 1 ? 50 : 70)]);
    }
  }
  // generalizations: children hang below their parent
  const hang: [N, N][] = [];
  for (const h of d.isas) {
    const pn = nodeOf.get(entityBox.get(h.parent)!)!;
    for (const c of h.children) {
      const cn = nodeOf.get(entityBox.get(c)!)!;
      springs.push([pn, cn, 200]);
      hang.push([pn, cn]);
    }
  }
  const idx = new Map<N, number>();
  nodes.forEach((n, i) => idx.set(n, i));

  const run = (ITER: number) => {
    for (let it = 0; it < ITER; it++) {
      const temp = 30 * (1 - it / ITER) + 0.5;
      const dx = new Array<number>(nodes.length).fill(0);
      const dy = new Array<number>(nodes.length).fill(0);
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          let vx = nodes[j].b.cx - nodes[i].b.cx;
          let vy = nodes[j].b.cy - nodes[i].b.cy;
          let dist = Math.hypot(vx, vy);
          if (dist < 1e-3) { vx = 1 + i; vy = 1 + j; dist = Math.hypot(vx, vy); }
          const min = nodes[i].r + nodes[j].r;
          let f = 40000 / (dist * dist);
          if (dist < min) f += (min - dist) * 0.6;
          const fx = (vx / dist) * f, fy = (vy / dist) * f;
          dx[i] -= fx; dy[i] -= fy; dx[j] += fx; dy[j] += fy;
        }
      }
      for (const [a, b, rest] of springs) {
        const ia = idx.get(a)!, ib = idx.get(b)!;
        const vx = b.b.cx - a.b.cx, vy = b.b.cy - a.b.cy;
        const dist = Math.hypot(vx, vy) || 1;
        const f = (dist - rest) * 0.12;
        const fx = (vx / dist) * f, fy = (vy / dist) * f;
        dx[ia] += fx; dy[ia] += fy; dx[ib] -= fx; dy[ib] -= fy;
        // keep other shapes off this line
        if (it > ITER * 0.3) {
          for (let k = 0; k < nodes.length; k++) {
            if (k === ia || k === ib) continue;
            const n = nodes[k];
            const sd = segDist(n.b.cx, n.b.cy, a.b.cx, a.b.cy, b.b.cx, b.b.cy);
            const clear = n.core + 25;
            if (sd.d < clear && sd.t > 0.02 && sd.t < 0.98) {
              let ux = n.b.cx - sd.cx, uy = n.b.cy - sd.cy;
              const m = Math.hypot(ux, uy) || 1;
              if (m < 1e-3) { ux = -vy; uy = vx; }
              const push = (clear - sd.d) * 0.5;
              dx[k] += (ux / m) * push; dy[k] += (uy / m) * push;
              dx[ia] -= (ux / m) * push * 0.25; dy[ia] -= (uy / m) * push * 0.25;
              dx[ib] -= (ux / m) * push * 0.25; dy[ib] -= (uy / m) * push * 0.25;
            }
          }
        }
      }
      for (const [pn, cn] of hang) {
        const ip = idx.get(pn)!, ic = idx.get(cn)!;
        const want = pn.b.cy + 190 + (pn.b.h + cn.b.h) / 2 - 56;
        const fy = (want - cn.b.cy) * 0.15;
        dy[ic] += fy; dy[ip] -= fy * 0.5;
        dx[ic] += (pn.b.cx - cn.b.cx) * 0.01;
      }
      let cx = 0, cy = 0;
      nodes.forEach((n) => { cx += n.b.cx; cy += n.b.cy; });
      cx /= nodes.length; cy /= nodes.length;
      nodes.forEach((n, i) => {
        dx[i] += (cx - n.b.cx) * 0.01;
        dy[i] += (cy - n.b.cy) * 0.01;
        const m = Math.hypot(dx[i], dy[i]);
        const s = m > temp ? temp / m : 1;
        n.b.cx += dx[i] * s;
        n.b.cy += dy[i] * s;
      });
    }
  };

  const score = () => {
    let sc = 0;
    for (let i = 0; i < springs.length; i++)
      for (let j = i + 1; j < springs.length; j++) {
        const [a, b] = springs[i], [c, e] = springs[j];
        if (a === c || a === e || b === c || b === e) continue;
        if (segmentsCross(a.b, b.b, c.b, e.b)) sc += 10;
      }
    for (const [a, b] of springs)
      for (const n of nodes) {
        if (n === a || n === b) continue;
        const sd = segDist(n.b.cx, n.b.cy, a.b.cx, a.b.cy, b.b.cx, b.b.cy);
        if (sd.d < n.core + 10) sc += 25;
      }
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const dd = Math.hypot(nodes[i].b.cx - nodes[j].b.cx, nodes[i].b.cy - nodes[j].b.cy);
        if (dd < (nodes[i].r + nodes[j].r) * 0.8) sc += 15;
      }
    for (const [pn, cn] of hang) if (cn.b.cy - cn.b.h / 2 < pn.b.cy + pn.b.h / 2 + 50) sc += 30;
    let len = 0;
    for (const [a, b] of springs) len += Math.hypot(a.b.cx - b.b.cx, a.b.cy - b.b.cy);
    return sc + len / 2000;
  };

  const snapshot = () => nodes.map((n) => [n.b.cx, n.b.cy]);
  const restore = (s: number[][]) => nodes.forEach((n, i) => { n.b.cx = s[i][0]; n.b.cy = s[i][1]; });

  // attempt 0 starts from the grid; others from seeded random positions
  const initial = snapshot();
  const spread = Math.sqrt(nodes.length) * 220;
  let best: number[][] | null = null;
  let bestScore = Infinity;
  const ATTEMPTS = nodes.length > 24 ? 4 : 10;
  for (let a = 0; a < ATTEMPTS; a++) {
    if (a === 0) restore(initial);
    else {
      const rnd = mulberry32(a * 7919);
      nodes.forEach((n) => { n.b.cx = (rnd() - 0.5) * spread; n.b.cy = (rnd() - 0.5) * spread; });
    }
    run(600);
    const sc = score();
    if (sc < bestScore) { bestScore = sc; best = snapshot(); }
  }
  if (best) restore(best);
}

export function layout(d: Diagram): Layout {
  const boxes: Box[] = [];
  const edges: Edge[] = [];
  const attrs: AttrMark[] = [];

  // ---- shapes ----
  const entityBox = new Map<string, Box>();
  for (const e of d.entities) {
    const label = d.options.uppercase ? e.label.toUpperCase() : e.label;
    const b: Box = {
      id: `e:${e.id}`, nbr: [], cx: 0, cy: 0, w: Math.max(200, textWidth(label, TITLE_SIZE) + 60), h: ENTITY_H,
      label, shape: "rect", assoc: e.assoc, weak: e.weak,
    };
    entityBox.set(e.id, b);
    boxes.push(b);
  }
  const pairKey = (a: string, b: string) => [a, b].sort().join("\u0000");
  const pairCount = new Map<string, number>();
  d.relations.forEach((r) => pairCount.set(pairKey(r.a, r.b), (pairCount.get(pairKey(r.a, r.b)) || 0) + 1));
  const pairIndex = new Map<string, number>();
  for (const h of d.isas) {
    const P = entityBox.get(h.parent)!;
    for (const c of h.children) { const C = entityBox.get(c)!; P.nbr.push(C.id); C.nbr.push(P.id); }
  }
  const identifying = new Set(d.entities.map((e) => identifyingRelation(d, e)).filter(Boolean));
  const rels: RelInfo[] = d.relations.map((r, ri) => {
    const key = pairKey(r.a, r.b);
    const idx = pairIndex.get(key) || 0;
    pairIndex.set(key, idx + 1);
    const box: Box = {
      id: `r:${ri}`, nbr: [`e:${r.a}`, `e:${r.b}`], cx: 0, cy: 0, w: Math.max(150, textWidth(r.label, REL_SIZE) + 70), h: DIAMOND_H,
      label: r.label, shape: "diamond", identifying: identifying.has(r),
    };
    const A = entityBox.get(r.a)!, B = entityBox.get(r.b)!;
    A.nbr.push(box.id, B.id); B.nbr.push(box.id, A.id);
    boxes.push(box);
    return { r, box, idx, total: pairCount.get(key)! };
  });

  // ---- positions ----
  const manual = d.entities.some((e) => e.pos);
  const rows = manual ? null : chainRows(d);
  if (rows) {
    const vertical = d.options.direction !== "right";
    let offset = 0;
    rows.forEach((row) => {
      // components side by side (vertical) or stacked (horizontal)
      row.forEach((id, i) => {
        const b = entityBox.get(id)!;
        if (vertical) { b.cx = offset; b.cy = i * CHAIN_V; }
        else { b.cx = i * COL_W; b.cy = offset; }
      });
      offset += vertical ? COL_W + 80 : ROW_H;
    });
  } else {
    gridPlace(d, entityBox);
  }
  for (const ri of rels) if (ri.r.a !== ri.r.b) {
    // same orientation for every relationship of a pair, so sideways offsets don't cancel out
    const [p, q] = [ri.r.a, ri.r.b].sort();
    placeDiamond(ri, entityBox.get(p)!, entityBox.get(q)!);
  }
  const forced = !manual && !rows;
  if (!forced) {
    // grid/manual placement: push apart diamonds that ended up on top of each other
    const ds = rels.filter((ri) => ri.r.a !== ri.r.b).map((ri) => ri.box);
    for (let i = 0; i < ds.length; i++)
      for (let j = 0; j < i; j++) {
        const a = ds[j], b = ds[i];
        if (Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 + 10 && Math.abs(a.cy - b.cy) < (a.h + b.h) / 2 + 10) {
          b.cy = a.cy + (a.h + b.h) / 2 + 24;
        }
      }
  }
  if (forced) {
    // seed recursive diamonds just above their entity
    for (const ri of rels) if (ri.r.a === ri.r.b) {
      const A = entityBox.get(ri.r.a)!; ri.box.cx = A.cx + ri.idx * 60; ri.box.cy = A.cy - 125;
    }
    forceLayout(d, entityBox, rels);
  }

  // ---- lines and cardinalities ----
  const placedLabels: TB[] = [];
  const pending: { e: Edge; text: string; p: Point; ux: number; uy: number; side?: Point }[] = [];
  const edgeAngles = new Map<Box, number[]>();
  const pushAngle = (b: Box, a: number) => { if (!edgeAngles.has(b)) edgeAngles.set(b, []); edgeAngles.get(b)!.push(a); };

  for (const { r, box: rb, idx } of rels) {
    const A = entityBox.get(r.a)!;
    const B = entityBox.get(r.b)!;
    if (r.a === r.b) {
      // recursive relationship: two parallel lines between the entity and its diamond
      if (!forced) {
        if (rows && d.options.direction !== "right") { rb.cx = A.cx + A.w / 2 + rb.w / 2 + 90; rb.cy = A.cy + idx * (rb.h + 30); }
        else { rb.cx = A.cx + idx * (rb.w + 20); rb.cy = A.cy - 125; }
      }
      const ang = angleOf(A, rb);
      const ux = Math.cos(rad(ang)), uy = Math.sin(rad(ang));
      const px = -uy, py = ux;
      const sep = Math.max(8, Math.min(A.w / 4, A.h / 2 - 8, rb.h / 2 - 10, rb.w / 4));
      [[r.cardA, -1], [r.cardB, 1]].forEach(([card, sgn]) => {
        const sg = sgn as number;
        const sA = exitPoint(A, A.cx + px * sep * sg, A.cy + py * sep * sg, ux, uy);
        const sR = exitPoint(rb, rb.cx + px * sep * sg, rb.cy + py * sep * sg, -ux, -uy);
        // label on the outer side of each line
        const e: Edge = { ids: [A.id, rb.id], from: sA, to: sR };
        edges.push(e);
        pending.push({ e, text: cardText(card as Card), p: sA, ux, uy, side: { x: px * sg, y: py * sg } });
      });
      pushAngle(A, ang - 18); pushAngle(A, ang + 18);
      pushAngle(rb, ang + 180);
      continue;
    }
    for (const [E, card] of [[A, r.cardA], [B, r.cardB]] as [Box, Card][]) {
      const aE = angleOf(E, rb);
      const aR = angleOf(rb, E);
      const p1 = boundary(E, aE);
      const p2 = boundary(rb, aR);
      pushAngle(E, aE);
      pushAngle(rb, aR);
      // cardinality: a little along the line from the entity, offset to the side
      const ux = Math.cos(rad(aE));
      const uy = Math.sin(rad(aE));
      const e: Edge = { ids: [E.id, rb.id], from: p1, to: p2 };
      edges.push(e);
      pending.push({ e, text: cardText(card), p: p1, ux, uy });
    }
  }
  // ---- generalizations ----
  const isas: IsaMark[] = [];
  for (const h of d.isas) {
    const P = entityBox.get(h.parent)!;
    const kids = h.children.map((c) => entityBox.get(c)!);
    const text = `(${h.total ? "t" : "p"},${h.exclusive ? "e" : "s"})`;
    const ids = [P.id, ...kids.map((k) => k.id)];
    const pb = P.cy + P.h / 2;
    const minTop = Math.min(...kids.map((k) => k.cy - k.h / 2));
    if (minTop > pb + 50) {
      // rake: one trunk from the parent, a bar, one drop per child
      const J = pb + Math.max(28, Math.min(60, (minTop - pb) / 2));
      const xs = kids.map((k) => k.cx);
      const lines: Point[][] = [[{ x: P.cx, y: pb }, { x: P.cx, y: J }]];
      if (kids.length > 1 || Math.abs(kids[0].cx - P.cx) > 1)
        lines.push([{ x: Math.min(P.cx, ...xs), y: J }, { x: Math.max(P.cx, ...xs), y: J }]);
      kids.forEach((k) => { lines.push([{ x: k.cx, y: J }, { x: k.cx, y: k.cy - k.h / 2 }]); pushAngle(k, -90); });
      pushAngle(P, 90);
      isas.push({ ids, lines, tip: { x: P.cx, y: pb }, angle: -90, total: h.total, label: { text, at: { x: P.cx + 10, y: (pb + J) / 2 + 9 }, anchor: "start" } });
    } else {
      // children not below the parent: one straight arrow per child
      kids.forEach((k, i) => {
        const aP = angleOf(P, k);
        const tip = boundary(P, aP);
        const start = boundary(k, aP + 180);
        pushAngle(P, aP); pushAngle(k, aP + 180);
        const ux = Math.cos(rad(aP)), uy = Math.sin(rad(aP));
        isas.push({
          ids: [P.id, k.id], lines: [[start, tip]], tip, angle: aP + 180, total: h.total,
          label: i === 0 ? { text, at: { x: tip.x + ux * 30 + 8, y: tip.y + uy * 30 + 4 }, anchor: "start" } : { text: "", at: tip, anchor: "start" },
        });
      });
    }
  }

  // cardinalities last, so they can dodge every line and each other
  const lines = edges.map((e) => [e.from, e.to] as [Point, Point]);
  for (const m of isas) for (const l of m.lines) lines.push([l[0], l[1]]);
  for (const q of pending) {
    const others = lines.filter(([a, b]) => !(a === q.e.from && b === q.e.to));
    q.e.card = cardLabel(q.text, q.p, q.ux, q.uy, boxes, placedLabels, others, q.side);
  }
  const relBoxes = rels.map((ri) => ({ box: ri.box, attrs: ri.r.attrs }));

  // ---- attributes ----
  for (const e of d.entities) {
    const b = entityBox.get(e.id)!;
    if (d.options.attributes) placeAttrs(b, e.attrs, edgeAngles.get(b) || [], attrs);
  }
  if (d.options.attributes) for (const { box, attrs: ra } of relBoxes) placeAttrs(box, ra, edgeAngles.get(box) || [], attrs);

  // ---- bounds ----
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (x: number, y: number) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  for (const b of boxes) { grow(b.cx - b.w / 2, b.cy - b.h / 2); grow(b.cx + b.w / 2, b.cy + b.h / 2); }
  for (const a of attrs) {
    grow(a.to.x - 6, a.to.y - 6); grow(a.to.x + 6, a.to.y + 6);
    const w = textWidth(a.name);
    const x0 = a.anchor === "start" ? a.labelAt.x : a.anchor === "end" ? a.labelAt.x - w : a.labelAt.x - w / 2;
    grow(x0, a.labelAt.y - FONT_SIZE); grow(x0 + w, a.labelAt.y + 4);
  }
  for (const m of isas) {
    for (const l of m.lines) for (const q of l) grow(q.x, q.y);
    if (m.label.text) { grow(m.label.at.x, m.label.at.y - CARD_SIZE); grow(m.label.at.x + textWidth(m.label.text, CARD_SIZE), m.label.at.y + 4); }
  }
  for (const e of edges) if (e.card) {
    const w = textWidth(e.card.text, CARD_SIZE);
    const anc = e.card.anchor;
    const x0 = anc === "start" ? e.card.at.x : anc === "end" ? e.card.at.x - w : e.card.at.x - w / 2;
    grow(x0, e.card.at.y - FONT_SIZE); grow(x0 + w, e.card.at.y + 4);
  }
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 100; maxY = 50; }

  return { boxes, edges, attrs, isas, bounds: { minX, minY, maxX, maxY } };
}
