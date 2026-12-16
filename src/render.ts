// Turns a Layout into a self-contained SVG string, coloured by a Palette.
import { CARD_SIZE, FONT_SIZE, Layout, REL_SIZE, TITLE_SIZE } from "./layout";
import { Palette } from "./theme";

const PAD = 24;

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const f = (n: number) => Math.round(n * 10) / 10;

function style(p: Palette) {
  return `
.er-shape { fill: ${p.fill}; stroke: ${p.stroke}; stroke-width: 2; }
.er-assoc { fill: ${p.assoc}; }
.er-line { stroke: ${p.stroke}; stroke-width: 2; fill: none; }
.er-attr { fill: ${p.fill}; stroke: ${p.stroke}; stroke-width: 1.6; }
.er-attr-key { fill: ${p.stroke}; stroke: ${p.stroke}; stroke-width: 1.6; }
.er-text { fill: ${p.text}; font-family: ${p.font}; font-size: ${FONT_SIZE}px; }
.er-entity-label { font-size: ${TITLE_SIZE}px; font-weight: 700; letter-spacing: 0.02em; }
.er-rel-label { font-size: ${REL_SIZE}px; }
.er-card { font-size: ${CARD_SIZE}px; fill: ${p.muted}; }
.er-inner { fill: none; stroke: ${p.stroke}; stroke-width: 1.6; }
.er-arrow { fill: ${p.background ?? p.fill}; stroke: ${p.stroke}; stroke-width: 1.8; }
.er-arrow-total { fill: ${p.stroke}; stroke: ${p.stroke}; stroke-width: 1.8; }
`;
}

export function svgOpen(x0: number, y0: number, w: number, h: number, p: Palette, css: string) {
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" class="er-svg" viewBox="${f(x0)} ${f(y0)} ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}">`,
    `<style>${css}</style>`,
  ];
  if (p.background) out.push(`<rect x="${f(x0)}" y="${f(y0)}" width="${f(w)}" height="${f(h)}" fill="${p.background}"/>`);
  return out;
}

const ids = (xs: string[]) => ` data-er-ids="${esc(xs.join(" "))}"`;

function arrowHead(tip: { x: number; y: number }, angle: number, total: boolean) {
  // angle = direction the arrow points; base 14px behind the tip, 6px each side
  const a = (angle * Math.PI) / 180;
  const ux = Math.cos(a), uy = Math.sin(a);
  const bx = tip.x - ux * 14, by = tip.y - uy * 14;
  const pts = [[tip.x, tip.y], [bx - uy * 6, by + ux * 6], [bx + uy * 6, by - ux * 6]].map(([x, y]) => `${f(x)},${f(y)}`).join(" ");
  return `<polygon class="${total ? "er-arrow-total" : "er-arrow"}" points="${pts}"/>`;
}

export function renderSvg(l: Layout, p: Palette): string {
  const { minX, minY, maxX, maxY } = l.bounds;
  const out = svgOpen(minX - PAD, minY - PAD, maxX - minX + 2 * PAD, maxY - minY + 2 * PAD, p, style(p));

  // lines first, so shapes sit on top of them
  for (const e of l.edges)
    out.push(`<line class="er-line"${ids(e.ids)} x1="${f(e.from.x)}" y1="${f(e.from.y)}" x2="${f(e.to.x)}" y2="${f(e.to.y)}"/>`);
  for (const a of l.attrs)
    out.push(`<line class="er-line"${ids([a.owner])} x1="${f(a.from.x)}" y1="${f(a.from.y)}" x2="${f(a.to.x)}" y2="${f(a.to.y)}"/>`);
  for (const m of l.isas) {
    for (const ln of m.lines)
      out.push(`<polyline class="er-line"${ids(m.ids)} points="${ln.map((q) => `${f(q.x)},${f(q.y)}`).join(" ")}"/>`);
  }

  for (const b of l.boxes) {
    const g = `<g class="er-node" data-er-id="${esc(b.id)}" data-er-nbr="${esc(b.nbr.join(" "))}"${ids([b.id])}>`;
    if (b.shape === "rect") {
      const x = b.cx - b.w / 2, y = b.cy - b.h / 2;
      out.push(g + `<rect class="er-shape${b.assoc ? " er-assoc" : ""}" x="${f(x)}" y="${f(y)}" width="${f(b.w)}" height="${f(b.h)}" rx="2"/>`);
      if (b.weak) out.push(`<rect class="er-inner" x="${f(x + 5)}" y="${f(y + 5)}" width="${f(b.w - 10)}" height="${f(b.h - 10)}" rx="1"/>`);
      out.push(`<text class="er-text er-entity-label" x="${f(b.cx)}" y="${f(b.cy + TITLE_SIZE * 0.36)}" text-anchor="middle">${esc(b.label)}</text></g>`);
    } else {
      const diamond = (inset: number) => {
        const hw = b.w / 2 - inset * 1.8, hh = b.h / 2 - inset;
        return [[b.cx, b.cy - hh], [b.cx + hw, b.cy], [b.cx, b.cy + hh], [b.cx - hw, b.cy]].map(([x, y]) => `${f(x)},${f(y)}`).join(" ");
      };
      out.push(g + `<polygon class="er-shape" points="${diamond(0)}"/>`);
      if (b.identifying) out.push(`<polygon class="er-inner" points="${diamond(6)}"/>`);
      out.push(`<text class="er-text er-rel-label" x="${f(b.cx)}" y="${f(b.cy + REL_SIZE * 0.36)}" text-anchor="middle">${esc(b.label)}</text></g>`);
    }
  }

  for (const m of l.isas) {
    out.push(`<g${ids(m.ids)}>${arrowHead(m.tip, m.angle, m.total)}`);
    if (m.label.text) out.push(`<text class="er-text er-card" x="${f(m.label.at.x)}" y="${f(m.label.at.y)}" text-anchor="${m.label.anchor}">${esc(m.label.text)}</text>`);
    out.push(`</g>`);
  }

  for (const a of l.attrs) {
    const cls = a.composite ? "er-attr" : a.key ? "er-attr-key" : "er-attr";
    const shape = a.composite
      ? `<ellipse class="${cls}" cx="${f(a.to.x)}" cy="${f(a.to.y)}" rx="7" ry="7"/>`
      : `<circle class="${cls}" cx="${f(a.to.x)}" cy="${f(a.to.y)}" r="5"/>`;
    out.push(`<g${ids([a.owner])}>${shape}<text class="er-text" x="${f(a.labelAt.x)}" y="${f(a.labelAt.y)}" text-anchor="${a.anchor}">${esc(a.name)}</text></g>`);
  }

  for (const e of l.edges) {
    if (!e.card) continue;
    out.push(`<text class="er-text er-card"${ids(e.ids)} x="${f(e.card.at.x)}" y="${f(e.card.at.y)}" text-anchor="${e.card.anchor}">${esc(e.card.text)}</text>`);
  }

  out.push(`</svg>`);
  return out.join("\n");
}
