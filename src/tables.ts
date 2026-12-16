// Draws the relational schema as table cards (header + PK/FK rows)
// connected by orthogonal lines labelled 1 / N.
import { Schema, Table } from "./schema";
import { esc, f, svgOpen } from "./render";
import { Palette } from "./theme";
import { textWidth } from "./layout";

const TITLE = 17;
const ROW = 15;
const HEADER_H = 50;
const ROW_H = 34;
const PAD_X = 18;
const PAD_Y = 8;
const GAP_X = 110;
const GAP_Y = 100;
const MARGIN = 24;

interface Card {
  t: Table;
  x: number; y: number; w: number; h: number;
  col: number; row: number;
  rows: { text: string; bold: boolean }[];
}

interface Link {
  from: number; to: number;   // card indices (from = table holding the FK)
  fromRow: number; toRow: number;
  fromLabel: string; toLabel: string;
}

interface Pt { x: number; y: number; }

interface Route {
  pts: Pt[];
  labels: { text: string; x: number; y: number; anchor: string }[];
}

interface Grid {
  cols: number; rows: number;
  colX0: number[]; colX1: number[];
  rowY0: number[]; rowY1: number[];
}

function buildCards(s: Schema): Card[] {
  return s.tables.map((t) => {
    const rows = t.columns.map((c) => {
      const tag = c.pk && c.fk ? "PK, FK " : c.pk ? "PK " : c.fk ? "FK " : "";
      return { text: tag + c.name, bold: c.pk };
    });
    const w = Math.max(
      220,
      textWidth(t.name, TITLE) + 2 * PAD_X + 20,
      ...rows.map((r) => textWidth(r.text, ROW) + 2 * PAD_X)
    );
    const h = HEADER_H + PAD_Y * 2 + Math.max(1, rows.length) * ROW_H;
    return { t, x: 0, y: 0, w, h, col: 0, row: 0, rows };
  });
}

function buildLinks(cards: Card[]): Link[] {
  const idx = new Map(cards.map((c, i) => [c.t.name, i]));
  const links: Link[] = [];
  cards.forEach((c, i) => {
    // one link per foreign key (columns sharing a group form one composite key)
    const groups = new Map<string, { target: string; rows: number[] }>();
    c.t.columns.forEach((col, r) => {
      if (!col.fk) return;
      const key = col.group ?? `fk:${col.fk}`;
      if (!groups.has(key)) groups.set(key, { target: col.fk, rows: [] });
      groups.get(key)!.rows.push(r);
    });
    groups.forEach(({ target, rows }, key) => {
      const ti = idx.get(target);
      if (ti === undefined) return;
      const pkRows = cards[ti].t.columns.map((col, r) => (col.pk ? r : -1)).filter((r) => r >= 0);
      // without groups (hand-built schemas), split when the target has a composite key
      const chunk = key.startsWith("fk:") ? Math.max(1, pkRows.length) : rows.length;
      for (let k = 0; k < rows.length; k += chunk) {
        const one = c.t.columns[rows[k]].oneToOne || key.startsWith("isa:");
        links.push({
          from: i, to: ti,
          fromRow: rows[k], toRow: pkRows[0] ?? 0,
          fromLabel: one ? "1" : "N", toLabel: "1",
        });
      }
    });
  });
  return links;
}

const rowY = (c: Card, r: number) => c.y + HEADER_H + PAD_Y + r * ROW_H + ROW_H / 2;

function hitsCard(a: Pt, b: Pt, c: Card) {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  return x1 > c.x + 1 && x0 < c.x + c.w - 1 && y1 > c.y + 1 && y0 < c.y + c.h - 1;
}

function place(cards: Card[], cells: number[], cols: number): Grid {
  const rows = Math.floor(Math.max(...cells, 0) / cols) + 1;
  const colW = new Array<number>(cols).fill(0);
  const rowH = new Array<number>(rows).fill(0);
  cards.forEach((c, i) => {
    c.col = cells[i] % cols; c.row = Math.floor(cells[i] / cols);
    colW[c.col] = Math.max(colW[c.col], c.w);
    rowH[c.row] = Math.max(rowH[c.row], c.h);
  });
  const colX0: number[] = [], colX1: number[] = [], rowY0: number[] = [], rowY1: number[] = [];
  let x = 0;
  for (let i = 0; i < cols; i++) { colX0.push(x); colX1.push(x + colW[i]); x += colW[i] + GAP_X; }
  let y = 0;
  for (let i = 0; i < rows; i++) { rowY0.push(y); rowY1.push(y + rowH[i]); y += rowH[i] + GAP_Y; }
  cards.forEach((c) => { c.x = colX0[c.col]; c.y = rowY0[c.row]; });
  return { cols, rows, colX0, colX1, rowY0, rowY1 };
}

/** x of the vertical lane in column gap g (0 = left of everything, cols = right of everything) */
function vGap(g: Grid, i: number) {
  if (i <= 0) return g.colX0[0] - 36;
  if (i >= g.cols) return g.colX1[g.cols - 1] + 36;
  return (g.colX1[i - 1] + g.colX0[i]) / 2;
}
function hGap(g: Grid, i: number) {
  if (i <= 0) return g.rowY0[0] - 36;
  if (i >= g.rows) return g.rowY1[g.rows - 1] + 36;
  return (g.rowY1[i - 1] + g.rowY0[i]) / 2;
}

const LANE = 14;
/** 0, +14, -14, +28 ...; outer gaps only grow outwards */
function laneOffset(k: number, outer: -1 | 0 | 1) {
  if (outer) return outer * k * LANE;
  return (k % 2 ? 1 : -1) * Math.ceil(k / 2) * LANE;
}

class Router {
  used = new Map<string, number>();
  segs: [Pt, Pt][] = [];
  constructor(public g: Grid, public cards: Card[]) {}

  vLane(i: number) {
    const k = this.used.get("v" + i) || 0;
    return { key: "v" + i, x: vGap(this.g, i) + laneOffset(k, i <= 0 ? -1 : i >= this.g.cols ? 1 : 0) };
  }
  hLane(i: number) {
    const k = this.used.get("h" + i) || 0;
    return { key: "h" + i, y: hGap(this.g, i) + laneOffset(k, i <= 0 ? -1 : i >= this.g.rows ? 1 : 0) };
  }

  crossings(pts: Pt[]) {
    let n = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      for (const [c, d] of this.segs) {
        const h1 = Math.abs(a.y - b.y) < 0.01, h2 = Math.abs(c.y - d.y) < 0.01;
        if (h1 === h2) {
          // overlapping collinear segments are worse than crossings
          if (h1 && Math.abs(a.y - c.y) < 2 && Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) > 2) n += 3;
          if (!h1 && Math.abs(a.x - c.x) < 2 && Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) > 2) n += 3;
          continue;
        }
        const [H, V] = h1 ? [[a, b], [c, d]] : [[c, d], [a, b]];
        const x = V[0].x, y = H[0].y;
        if (x > Math.min(H[0].x, H[1].x) + 1 && x < Math.max(H[0].x, H[1].x) - 1 &&
            y > Math.min(V[0].y, V[1].y) + 1 && y < Math.max(V[0].y, V[1].y) - 1) n++;
      }
    }
    return n;
  }

  cost(pts: Pt[]) {
    // lines start/end on card edges, so no segment may enter any card's interior
    for (let i = 1; i < pts.length; i++)
      for (const c of this.cards) if (hitsCard(pts[i - 1], pts[i], c)) return Infinity;
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
    return len + (pts.length - 2) * 35 + this.crossings(pts) * 120;
  }

  route(l: Link): Route {
    const S = this.cards[l.from], T = this.cards[l.to];
    const yS = rowY(S, l.fromRow), yT = rowY(T, l.toRow);
    type Cand = { pts: Pt[]; lanes: string[]; labels: Route["labels"] };
    const cands: Cand[] = [];
    const sideX = (c: Card, right: boolean) => (right ? c.x + c.w : c.x);
    const hLab = (text: string, x: number, y: number, dir: number) => ({ text, x: x + dir * 18, y: y - 9, anchor: "middle" });
    const vLab = (text: string, x: number, y: number, dir: number) => ({ text, x: x + 10, y: y + dir * 22 + (dir > 0 ? 0 : 10), anchor: "start" });

    if (S !== T) {
      // straight vertical between stacked cards
      const ox0 = Math.max(S.x, T.x), ox1 = Math.min(S.x + S.w, T.x + T.w);
      if (ox1 - ox0 > 40 && (S.y + S.h <= T.y || T.y + T.h <= S.y)) {
        const x = (ox0 + Math.min(ox1, ox0 + Math.min(S.w, T.w))) / 2;
        const down = S.y < T.y;
        const a = { x, y: down ? S.y + S.h : S.y }, b = { x, y: down ? T.y : T.y + T.h };
        cands.push({ pts: [a, b], lanes: [], labels: [vLab(l.fromLabel, x, a.y, down ? 1 : -1), vLab(l.toLabel, x, b.y, down ? -1 : 1)] });
      }
      // straight horizontal between cards in the same row
      const right = T.x >= S.x + S.w, left = S.x >= T.x + T.w;
      if (right || left) {
        // only when the FK row and the PK row line up exactly
        for (const y of Math.abs(yS - yT) < 2 ? [yS] : []) {
          {
            const ax = sideX(S, right), bx = sideX(T, !right);
            cands.push({ pts: [{ x: ax, y }, { x: bx, y }], lanes: [], labels: [hLab(l.fromLabel, ax, y, right ? 1 : -1), hLab(l.toLabel, bx, y, right ? -1 : 1)] });
          }
        }
      }
    }
    // side exits through vertical lanes (and a horizontal row lane when needed)
    for (const sR of [true, false]) for (const tR of [true, false]) {
      const gS = sR ? S.col + 1 : S.col, gT = tR ? T.col + 1 : T.col;
      const ax = sideX(S, sR), bx = sideX(T, tR);
      const labels = [hLab(l.fromLabel, ax, yS, sR ? 1 : -1), hLab(l.toLabel, bx, yT, tR ? 1 : -1)];
      for (const gi of new Set([gS, gT])) {
        // the lane must be on the outward side of both cards
        const lane = this.vLane(gi);
        if ((sR ? lane.x < ax : lane.x > ax) || (tR ? lane.x < bx : lane.x > bx)) continue;
        cands.push({ pts: [{ x: ax, y: yS }, { x: lane.x, y: yS }, { x: lane.x, y: yT }, { x: bx, y: yT }], lanes: [lane.key], labels });
      }
      if (gS !== gT && S !== T) {
        const l1 = this.vLane(gS);
        const l2 = this.vLane(gT);
        if ((sR ? l1.x < ax : l1.x > ax) || (tR ? l2.x < bx : l2.x > bx)) continue;
        for (let h = 0; h <= this.g.rows; h++) {
          const hl = this.hLane(h);
          cands.push({
            pts: [{ x: ax, y: yS }, { x: l1.x, y: yS }, { x: l1.x, y: hl.y }, { x: l2.x, y: hl.y }, { x: l2.x, y: yT }, { x: bx, y: yT }],
            lanes: [l1.key, hl.key, l2.key], labels,
          });
        }
      }
    }

    let best: Cand | null = null, bestCost = Infinity;
    for (const c of cands) {
      const cost = this.cost(c.pts);
      if (cost < bestCost) { bestCost = cost; best = c; }
    }
    if (!best) {
      // last resort: around the right side of everything
      const lane = this.vLane(this.g.cols);
      best = {
        pts: [{ x: S.x + S.w, y: yS }, { x: lane.x, y: yS }, { x: lane.x, y: yT }, { x: T.x + T.w, y: yT }],
        lanes: [lane.key],
        labels: [hLab(l.fromLabel, S.x + S.w, yS, 1), hLab(l.toLabel, T.x + T.w, yT, 1)],
      };
      bestCost = 1e6;
    }
    for (const k of new Set(best.lanes)) this.used.set(k, (this.used.get(k) || 0) + 1);
    for (let i = 1; i < best.pts.length; i++) this.segs.push([best.pts[i - 1], best.pts[i]]);
    this.total += bestCost;
    return { pts: best.pts, labels: best.labels };
  }
  total = 0;
}

function routeAll(links: Link[], cards: Card[], g: Grid): { routes: Route[]; cost: number } {
  const r = new Router(g, cards);
  // short links first: they get the best lanes
  const order = links.map((_, i) => i).sort((a, b) => {
    const d = (l: Link) => Math.abs(cards[l.from].col - cards[l.to].col) + Math.abs(cards[l.from].row - cards[l.to].row);
    return d(links[a]) - d(links[b]);
  });
  const routes: Route[] = new Array<Route>(links.length);
  for (const i of order) routes[i] = r.route(links[i]);
  return { routes, cost: r.total };
}

function* permutations(n: number, cells: number): Generator<number[]> {
  const used = new Array(cells).fill(false);
  const cur: number[] = [];
  function* rec(): Generator<number[]> {
    if (cur.length === n) { yield cur.slice(); return; }
    for (let c = 0; c < cells; c++) {
      if (used[c]) continue;
      used[c] = true; cur.push(c);
      yield* rec();
      cur.pop(); used[c] = false;
    }
  }
  yield* rec();
}

export function renderTables(s: Schema, p: Palette): string {
  const cards = buildCards(s);
  const links = buildLinks(cards);
  const n = cards.length;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;

  let grid: Grid;
  if (n <= 6 && n > 1) {
    // small schemas: try every arrangement on the grid and keep the cleanest,
    // preferring the declaration order when two are equally good
    const cellsN = cols * Math.ceil(n / cols);
    let best: number[] | null = null;
    let bestScore = Infinity;
    for (const perm of permutations(n, cellsN)) {
      if (!perm.includes(0)) continue; // keep the top-left cell filled
      const g = place(cards, perm, cols);
      let sc = routeAll(links, cards, g).cost;
      perm.forEach((c, i) => (sc += Math.abs(c - i) * 3));
      if (sc < bestScore) { bestScore = sc; best = perm; }
    }
    grid = place(cards, best ?? cards.map((_, i) => i), cols);
  } else if (n > 6) {
    // bigger schemas: hill-climb by swapping cells, starting from the declaration order
    const cellsN = cols * Math.ceil(n / cols) + (n % cols === 0 ? 0 : 0);
    const slots = Array.from({ length: cellsN }, (_, i) => (i < n ? i : -1)); // slot -> card
    const evalSlots = () => {
      const perm = new Array<number>(n);
      slots.forEach((c, cell) => { if (c >= 0) perm[c] = cell; });
      return routeAll(links, cards, place(cards, perm, cols)).cost;
    };
    let cur = evalSlots();
    for (let pass = 0; pass < 12; pass++) {
      let improved = false;
      for (let i = 0; i < cellsN; i++)
        for (let j = i + 1; j < cellsN; j++) {
          if (slots[i] < 0 && slots[j] < 0) continue;
          [slots[i], slots[j]] = [slots[j], slots[i]];
          const sc = evalSlots();
          if (sc < cur - 0.5) { cur = sc; improved = true; }
          else [slots[i], slots[j]] = [slots[j], slots[i]];
        }
      if (!improved) break;
    }
    const perm = new Array<number>(n);
    slots.forEach((c, cell) => { if (c >= 0) perm[c] = cell; });
    grid = place(cards, perm, cols);
  } else {
    grid = place(cards, cards.map((_, i) => i), cols);
  }
  const { routes } = routeAll(links, cards, grid);

  // bounds
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (x: number, y: number) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  cards.forEach((c) => { grow(c.x, c.y); grow(c.x + c.w, c.y + c.h); });
  routes.forEach((r) => { r.pts.forEach((q) => grow(q.x, q.y)); r.labels.forEach((q) => { grow(q.x - 12, q.y - 16); grow(q.x + 16, q.y + 4); }); });
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 200; maxY = 60; }

  const css = `
.er-t-body { fill: ${p.fill}; }
.er-t-head { fill: ${p.header}; }
.er-t-border { fill: none; stroke: ${p.border}; stroke-width: 1.6; }
.er-t-text { fill: ${p.text}; font-family: ${p.font}; font-size: ${ROW}px; }
.er-t-title { font-size: ${TITLE}px; font-weight: 700; }
.er-t-pk { font-weight: 700; }
.er-t-link { fill: none; stroke: ${p.stroke}; stroke-width: 2; }
.er-t-card { fill: ${p.text}; font-family: ${p.font}; font-size: 16px; }
`;
  const out = svgOpen(minX - MARGIN, minY - MARGIN, maxX - minX + 2 * MARGIN, maxY - minY + 2 * MARGIN, p, css);

  const tid = (c: Card) => `t:${c.t.name}`;
  const linkIds = (i: number) => ` data-er-ids="${esc(`${tid(cards[links[i].from])} ${tid(cards[links[i].to])}`)}"`;
  routes.forEach((r, i) =>
    out.push(`<polyline class="er-t-link"${linkIds(i)} points="${r.pts.map((q) => `${f(q.x)},${f(q.y)}`).join(" ")}"/>`));

  for (const c of cards) {
    const R = 6;
    const nbr = links.flatMap((l) => (cards[l.from] === c ? [tid(cards[l.to])] : cards[l.to] === c ? [tid(cards[l.from])] : []));
    out.push(`<g class="er-node" data-er-id="${esc(tid(c))}" data-er-nbr="${esc(nbr.join(" "))}" data-er-ids="${esc(tid(c))}">`);
    out.push(`<rect class="er-t-body" x="${f(c.x)}" y="${f(c.y)}" width="${f(c.w)}" height="${f(c.h)}" rx="${R}"/>`);
    out.push(`<path class="er-t-head" d="M${f(c.x)},${f(c.y + HEADER_H)} V${f(c.y + R)} Q${f(c.x)},${f(c.y)} ${f(c.x + R)},${f(c.y)} H${f(c.x + c.w - R)} Q${f(c.x + c.w)},${f(c.y)} ${f(c.x + c.w)},${f(c.y + R)} V${f(c.y + HEADER_H)} Z"/>`);
    out.push(`<rect class="er-t-border" x="${f(c.x)}" y="${f(c.y)}" width="${f(c.w)}" height="${f(c.h)}" rx="${R}"/>`);
    out.push(`<text class="er-t-text er-t-title" x="${f(c.x + c.w / 2)}" y="${f(c.y + HEADER_H / 2 + TITLE * 0.36)}" text-anchor="middle">${esc(c.t.name)}</text>`);
    c.rows.forEach((r, i) => {
      out.push(`<text class="er-t-text${r.bold ? " er-t-pk" : ""}" x="${f(c.x + PAD_X)}" y="${f(rowY(c, i) + ROW * 0.36)}">${esc(r.text)}</text>`);
    });
    out.push(`</g>`);
  }

  routes.forEach((r, i) => {
    for (const q of r.labels)
      out.push(`<text class="er-t-card"${linkIds(i)} x="${f(q.x)}" y="${f(q.y)}" text-anchor="${q.anchor}">${esc(q.text)}</text>`);
  });

  out.push("</svg>");
  return out.join("\n");
}
