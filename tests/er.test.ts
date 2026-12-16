import { describe, expect, it } from "vitest";
import { DOMParser } from "@xmldom/xmldom";
import { parse } from "../src/parser";
import { layout, textWidth, CARD_SIZE, Layout } from "../src/layout";
import { renderSvg } from "../src/render";
import { deriveSchema, schemaToText } from "../src/schema";
import { restructure } from "../src/restructure";
import { renderTables } from "../src/tables";
import { DARK, LIGHT, OBSIDIAN } from "../src/theme";

// ---------- fixtures ----------

const BIBLIO = `
entity Autori: *ID_Autore, Cognome, Nome, Indirizzo, Città, CAP
entity Titoli: *ID_Titolo, Titolo, Tipo, Prezzo
entity Case_Editrici: *ID_CasaEd, Ragione_Sociale, Città
Autori (1,N) Scrive (1,N) Titoli
Titoli (1,1) Pubblica (0,N) Case_Editrici
`;

const SCHOOL = `
entity Studente: *Matricola, Nome, Cognome
entity Corso: *Codice, Titolo, Ore
entity Docente: *CF, Nome, Cognome
entity Aula: *Numero, Piano
entity Classe: *Sezione, Anno
Studente (0,N) Iscritto (1,N) Corso: Voto
Docente (1,N) Insegna (1,1) Corso
Corso (0,N) Svolto_in (0,N) Aula
Studente (1,1) Appartiene (1,N) Classe
Docente (0,1) Coordina (0,1) Classe
Docente (0,N) Supervisiona (0,1) Docente
`;

const PARALLEL = `
entity Persona: *CF, Nome
entity Citta "Città": *Nome
Persona (1,1) Nato_a (0,N) Citta
Persona (0,1) Vive_a (0,N) Citta
`;

const SELF_NN = `
entity Prodotto: *Cod, Nome
Prodotto (0,N) Componente (0,N) Prodotto: Qta
`;

// ---------- helpers ----------

const table = (src: string, name: string) => {
  const t = deriveSchema(parse(src)).tables.find((x) => x.name === name);
  expect(t, `table ${name}`).toBeDefined();
  return t!;
};

const col = (src: string, tableName: string, colName: string) => {
  const c = table(src, tableName).columns.find((x) => x.name === colName);
  expect(c, `${tableName}.${colName}`).toBeDefined();
  return c!;
};

function svgDoc(svg: string) {
  const errors: string[] = [];
  const doc = new DOMParser({ onError: (_l: string, m: string) => errors.push(m) } as any).parseFromString(svg, "image/svg+xml");
  expect(errors, "SVG must be well-formed XML").toEqual([]);
  expect(doc.documentElement.nodeName).toBe("svg");
  return doc;
}

type R = { x0: number; y0: number; x1: number; y1: number };
const overlap = (a: R, b: R, pad = 0) => a.x1 > b.x0 - pad && a.x0 < b.x1 + pad && a.y1 > b.y0 - pad && a.y0 < b.y1 + pad;
const boxRect = (b: Layout["boxes"][number]): R => ({ x0: b.cx - b.w / 2, y0: b.cy - b.h / 2, x1: b.cx + b.w / 2, y1: b.cy + b.h / 2 });

function cardRects(l: Layout): R[] {
  return l.edges.filter((e) => e.card).map((e) => {
    const w = textWidth(e.card!.text, CARD_SIZE);
    const a = e.card!.anchor;
    const x0 = a === "start" ? e.card!.at.x : a === "end" ? e.card!.at.x - w : e.card!.at.x - w / 2;
    return { x0, y0: e.card!.at.y - CARD_SIZE, x1: x0 + w, y1: e.card!.at.y + 3 };
  });
}

/** Every pair of shapes (entities + diamonds) must be separate. */
function expectNoShapeOverlap(l: Layout) {
  for (let i = 0; i < l.boxes.length; i++)
    for (let j = i + 1; j < l.boxes.length; j++)
      expect(overlap(boxRect(l.boxes[i]), boxRect(l.boxes[j])), `${l.boxes[i].label} overlaps ${l.boxes[j].label}`).toBe(false);
}

// ---------- parser ----------

describe("parser", () => {
  it("reads entities, keys, labels and positions", () => {
    const d = parse(`entity CasaEd "Casa editrice" @2,1: *ID_CasaEd, Ragione_Sociale`);
    expect(d.errors).toEqual([]);
    expect(d.entities).toEqual([
      { id: "CasaEd", label: "Casa editrice", pos: { col: 2, row: 1 }, attrs: [{ name: "ID_CasaEd", key: true }, { name: "Ragione_Sociale", key: false }] },
    ]);
  });

  it("reads relationships with cardinalities, labels and attributes", () => {
    const d = parse(`Studente (0,n) Iscritto_a "Iscritto a" (1,*) Corso: Voto, Data`);
    expect(d.errors).toEqual([]);
    expect(d.relations[0]).toMatchObject({
      id: "Iscritto_a", label: "Iscritto a", a: "Studente", b: "Corso",
      cardA: { min: "0", max: "N" }, cardB: { min: "1", max: "N" },
      attrs: [{ name: "Voto", key: false }, { name: "Data", key: false }],
    });
  });

  it("creates entities that are only mentioned in relationships", () => {
    const d = parse(`A (1,1) R (0,N) B`);
    expect(d.entities.map((e) => e.id)).toEqual(["A", "B"]);
  });

  it("turns underscores into spaces in default labels", () => {
    expect(parse(`A (1,1) Svolto_in (0,N) B`).relations[0].label).toBe("Svolto in");
  });

  it("supports accented names and comments", () => {
    const d = parse(`# a comment\nentity Città: *Nome // trailing comment\n// another`);
    expect(d.errors).toEqual([]);
    expect(d.entities[0]).toMatchObject({ id: "Città", attrs: [{ name: "Nome", key: true }] });
  });

  it("marks assoc entities", () => {
    expect(parse(`assoc Autore_Titolo: *ID_Autore, *ID_Titolo`).entities[0].assoc).toBe(true);
  });

  it("parses options", () => {
    const o = parse(`restructure\nshow tables\nshow schema\nattributes off\nuppercase off\ndirection right\ntheme light`).options;
    expect(o).toMatchObject({ restructure: true, tables: true, schema: true, attributes: false, uppercase: false, direction: "right", theme: "light", diagram: true });
    expect(parse(`tables only`).options).toMatchObject({ tables: true, diagram: false });
    expect(parse(`schema only`).options).toMatchObject({ schema: true, diagram: false });
  });

  it("reports bad lines and bad cardinalities without throwing", () => {
    const d = parse(`this is nonsense\nA (2,1) R (1,N) B\nA (N,1) S (1,N) B\ntheme purple`);
    expect(d.errors).toHaveLength(4);
    expect(d.errors[0]).toMatch(/Line 1/);
    expect(d.errors[1]).toMatch(/greater than max/);
    expect(d.errors[2]).toMatch(/min cardinality/);
    expect(d.errors[3]).toMatch(/unknown value/);
  });

  it("handles an empty block", () => {
    const d = parse("");
    expect(d.entities).toEqual([]);
    expect(() => renderSvg(layout(d), DARK)).not.toThrow();
  });
});

// ---------- relational schema ----------

describe("schema", () => {
  it("1:N puts the foreign key on the (…,1) side", () => {
    const c = col(BIBLIO, "Titoli", "ID_CasaEd");
    expect(c).toMatchObject({ pk: false, fk: "Case_Editrici" });
    expect(table(BIBLIO, "Case_Editrici").columns.some((x) => x.fk)).toBe(false);
  });

  it("N:N creates an A_B table with a composite key made of foreign keys", () => {
    expect(table(BIBLIO, "Autori_Titoli").columns).toMatchObject([
      { name: "ID_Autore", pk: true, fk: "Autori", ref: "ID_Autore" },
      { name: "ID_Titolo", pk: true, fk: "Titoli", ref: "ID_Titolo" },
    ]);
  });

  it("N:N relationship attributes go into the new table", () => {
    expect(table(SCHOOL, "Studente_Corso").columns.map((c) => c.name)).toEqual(["Matricola", "Codice", "Voto"]);
  });

  it("1:1 puts the foreign key on the mandatory side", () => {
    const src = `entity Persona: *CF\nentity Passaporto: *Numero\nPersona (0,1) Possiede (1,1) Passaporto`;
    expect(col(src, "Passaporto", "CF")).toMatchObject({ fk: "Persona", oneToOne: true });
    expect(table(src, "Persona").columns.some((c) => c.fk)).toBe(false);
  });

  it("recursive 1:N gets a suffixed foreign key", () => {
    expect(col(SCHOOL, "Docente", "CF_Supervisiona")).toMatchObject({ fk: "Docente", pk: false });
  });

  it("recursive N:N uses the relationship name and numbered keys", () => {
    expect(table(SELF_NN, "Componente").columns.map((c) => c.name)).toEqual(["Cod_1", "Cod_2", "Qta"]);
  });

  it("renames clashing foreign key columns", () => {
    const src = `entity A: *id\nentity B: *id\nA (1,1) R (0,N) B`;
    expect(table(src, "A").columns.map((c) => c.name)).toEqual(["id", "id_B"]);
  });

  it("warns when an entity has no identifier", () => {
    const s = deriveSchema(parse(`entity A: nome\nentity B: *id\nB (1,1) R (0,N) A`));
    expect(s.warnings.join(" ")).toMatch(/A has no identifier/);
  });

  it("produces the expected text schema", () => {
    expect(schemaToText(deriveSchema(parse(BIBLIO)))).toBe(
      [
        "Autori (ID_Autore [PK], Cognome, Nome, Indirizzo, Città, CAP)",
        "Titoli (ID_Titolo [PK], Titolo, Tipo, Prezzo, ID_CasaEd [FK -> Case_Editrici])",
        "Case_Editrici (ID_CasaEd [PK], Ragione_Sociale, Città)",
        "Autori_Titoli (ID_Autore [PK, FK -> Autori], ID_Titolo [PK, FK -> Titoli])",
      ].join("\n")
    );
  });
});

// ---------- restructure ----------

describe("restructure", () => {
  it("replaces N:N with Partecipa / associative entity / Riguarda", () => {
    const d = restructure(parse(BIBLIO));
    const assoc = d.entities.find((e) => e.assoc)!;
    expect(assoc).toMatchObject({ id: "Autori_Titoli", attrs: [{ name: "ID_Autore", key: true }, { name: "ID_Titolo", key: true }] });
    expect(d.relations.map((r) => `${r.a} (${r.cardA.min},${r.cardA.max}) ${r.label} (${r.cardB.min},${r.cardB.max}) ${r.b}`)).toEqual([
      "Autori (1,N) Partecipa (1,1) Autori_Titoli",
      "Autori_Titoli (1,1) Riguarda (1,N) Titoli",
      "Titoli (1,1) Pubblica (0,N) Case_Editrici",
    ]);
  });

  it("keeps the original diagram unchanged", () => {
    const d = parse(BIBLIO);
    restructure(d);
    expect(d.entities).toHaveLength(3);
    expect(d.relations).toHaveLength(2);
  });

  it("leaves 1:N and 1:1 relationships alone", () => {
    const d = restructure(parse(`A (1,1) R (0,N) B\nA (0,1) S (1,1) B`));
    expect(d.entities).toHaveLength(2);
    expect(d.relations.map((r) => r.id)).toEqual(["R", "S"]);
  });

  it("gives the same schema as the original diagram", () => {
    const names = (src: string, re: boolean) => {
      const d = parse(src);
      return deriveSchema(re ? restructure(d) : d).tables.map((t) => t.name).sort();
    };
    expect(names(BIBLIO, true)).toEqual(names(BIBLIO, false));
  });
});

// ---------- layout ----------

describe("layout", () => {
  it("lays a simple chain out top to bottom by default", () => {
    const l = layout(parse(BIBLIO));
    const ents = l.boxes.filter((b) => b.shape === "rect");
    expect(new Set(ents.map((b) => Math.round(b.cx))).size).toBe(1);
    expect(ents.map((b) => b.cy)).toEqual([...ents.map((b) => b.cy)].sort((a, b) => a - b));
  });

  it("lays a chain out left to right with `direction right`", () => {
    const l = layout(parse(BIBLIO + "\ndirection right"));
    const ents = l.boxes.filter((b) => b.shape === "rect");
    expect(new Set(ents.map((b) => Math.round(b.cy))).size).toBe(1);
  });

  it("puts every diamond between its two entities in a chain", () => {
    const l = layout(parse(BIBLIO));
    const [a, b, c, scrive, pubblica] = l.boxes;
    expect(scrive.cy).toBeGreaterThan(a.cy);
    expect(scrive.cy).toBeLessThan(b.cy);
    expect(pubblica.cy).toBeGreaterThan(b.cy);
    expect(pubblica.cy).toBeLessThan(c.cy);
  });

  it("uppercases entity labels unless told not to", () => {
    expect(layout(parse(BIBLIO)).boxes[0].label).toBe("AUTORI");
    expect(layout(parse(BIBLIO + "\nuppercase off")).boxes[0].label).toBe("Autori");
  });

  it("draws one lollipop per attribute, and none with `attributes off`", () => {
    expect(layout(parse(BIBLIO)).attrs).toHaveLength(6 + 4 + 3);
    expect(layout(parse(BIBLIO + "\nattributes off")).attrs).toHaveLength(0);
  });

  it("draws one cardinality per relationship end", () => {
    const l = layout(parse(SCHOOL));
    expect(l.edges.filter((e) => e.card)).toHaveLength(6 * 2);
    expect(l.edges.filter((e) => e.card).map((e) => e.card!.text)).toContain("(0,1)");
  });

  for (const [name, src] of Object.entries({ BIBLIO, SCHOOL, PARALLEL, SELF_NN })) {
    it(`${name}: no shapes overlap`, () => expectNoShapeOverlap(layout(parse(src))));
    it(`${name}: restructured, no shapes overlap`, () => expectNoShapeOverlap(layout(restructure(parse(src)))));
    it(`${name}: cardinality labels don't overlap each other`, () => {
      const r = cardRects(layout(parse(src)));
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) expect(overlap(r[i], r[j])).toBe(false);
    });
  }

  it("lines start and end on shape borders, not inside them", () => {
    const l = layout(parse(SCHOOL));
    for (const e of l.edges)
      for (const b of l.boxes) {
        const r = boxRect(b);
        for (const p of [e.from, e.to]) {
          const inside = b.shape === "rect"
            ? p.x > r.x0 + 1 && p.x < r.x1 - 1 && p.y > r.y0 + 1 && p.y < r.y1 - 1
            : Math.abs(p.x - b.cx) / (b.w / 2) + Math.abs(p.y - b.cy) / (b.h / 2) < 0.97;
          expect(inside, `line end inside ${b.label}`).toBe(false);
        }
      }
  });

  it("is deterministic", () => {
    expect(renderSvg(layout(parse(SCHOOL)), DARK)).toBe(renderSvg(layout(parse(SCHOOL)), DARK));
  });

  it("honours @col,row positions", () => {
    const l = layout(parse(`entity A @0,0: *id\nentity B @1,1: *id\nA (1,1) R (0,N) B`));
    const [a, b] = l.boxes;
    expect(b.cx).toBeGreaterThan(a.cx);
    expect(b.cy).toBeGreaterThan(a.cy);
  });
});

// ---------- SVG output ----------

describe("E-R SVG", () => {
  it("is valid SVG with the expected elements", () => {
    const doc = svgDoc(renderSvg(layout(parse(BIBLIO)), DARK));
    expect(doc.getElementsByTagName("rect").length).toBe(1 + 3); // background + 3 entities
    expect(doc.getElementsByTagName("polygon").length).toBe(2);   // 2 diamonds
    expect(doc.getElementsByTagName("circle").length).toBe(13);   // attributes
  });

  it("fills key attributes and leaves the others hollow", () => {
    const svg = renderSvg(layout(parse(BIBLIO)), DARK);
    expect(svg.match(/class="er-attr-key"/g)).toHaveLength(3);
    expect(svg.match(/class="er-attr"/g)).toHaveLength(10);
  });

  it("highlights associative entities", () => {
    const svg = renderSvg(layout(restructure(parse(BIBLIO))), DARK);
    expect(svg.match(/er-shape er-assoc/g)).toHaveLength(1);
    expect(svg).toContain("AUTORI_TITOLI");
  });

  it("escapes special characters", () => {
    const svg = renderSvg(layout(parse(`entity A "Tom & <Jerry>": *id`)), DARK);
    svgDoc(svg);
    expect(svg).toContain("TOM &amp; &lt;JERRY&gt;");
  });

  it("uses the palette: fixed colours for exports, theme variables in the app", () => {
    expect(renderSvg(layout(parse(BIBLIO)), DARK)).toContain('fill="#000000"');
    expect(renderSvg(layout(parse(BIBLIO)), LIGHT)).toContain('fill="#ffffff"');
    const app = renderSvg(layout(parse(BIBLIO)), OBSIDIAN);
    expect(app).toContain("var(--text-normal");
    expect(app).not.toMatch(/<rect[^>]*fill="#/); // transparent background
  });
});

// ---------- table-card view ----------

describe("table-card SVG", () => {
  type Card = R & { name: string };

  function parseTables(svg: string) {
    const doc = svgDoc(svg);
    const rects = Array.from(doc.getElementsByTagName("rect")).filter((r: any) => r.getAttribute("class") === "er-t-border");
    const titles = Array.from(doc.getElementsByTagName("text")).filter((t: any) => /er-t-title/.test(t.getAttribute("class")));
    const cards: Card[] = rects.map((r: any, i) => {
      const x = +r.getAttribute("x"), y = +r.getAttribute("y");
      return { x0: x, y0: y, x1: x + +r.getAttribute("width"), y1: y + +r.getAttribute("height"), name: titles[i].textContent! };
    });
    const lines = Array.from(doc.getElementsByTagName("polyline")).map((p: any) =>
      p.getAttribute("points").trim().split(/\s+/).map((xy: string) => { const [x, y] = xy.split(",").map(Number); return { x, y }; })
    );
    const labels = Array.from(doc.getElementsByTagName("text")).filter((t: any) => t.getAttribute("class") === "er-t-card").map((t: any) => t.textContent);
    return { cards, lines, labels };
  }

  const segInside = (a: { x: number; y: number }, b: { x: number; y: number }, c: R) => {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    return x1 > c.x0 + 1 && x0 < c.x1 - 1 && y1 > c.y0 + 1 && y0 < c.y1 - 1;
  };

  it("draws one card per table and one line per foreign key", () => {
    const { cards, lines, labels } = parseTables(renderTables(deriveSchema(parse(BIBLIO)), DARK));
    expect(cards.map((c) => c.name).sort()).toEqual(["Autori", "Autori_Titoli", "Case_Editrici", "Titoli"]);
    expect(lines).toHaveLength(3);
    expect(labels.sort()).toEqual(["1", "1", "1", "N", "N", "N"]);
  });

  it("labels PK, FK and PK, FK rows", () => {
    const svg = renderTables(deriveSchema(parse(BIBLIO)), DARK);
    expect(svg).toContain(">PK ID_Autore<");
    expect(svg).toContain(">FK ID_CasaEd<");
    expect(svg).toContain(">PK, FK ID_Titolo<");
  });

  it("labels 1:1 links 1 on both ends", () => {
    const src = `entity Persona: *CF\nentity Passaporto: *Numero\nPersona (0,1) Possiede (1,1) Passaporto`;
    expect(parseTables(renderTables(deriveSchema(parse(src)), DARK)).labels).toEqual(["1", "1"]);
  });

  for (const [name, src] of Object.entries({ BIBLIO, SCHOOL, PARALLEL, SELF_NN })) {
    it(`${name}: cards don't overlap`, () => {
      const { cards } = parseTables(renderTables(deriveSchema(parse(src)), DARK));
      for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) expect(overlap(cards[i], cards[j])).toBe(false);
    });
    it(`${name}: lines are orthogonal and never pass through a card`, () => {
      const { cards, lines } = parseTables(renderTables(deriveSchema(parse(src)), DARK));
      for (const pts of lines)
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          expect(Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01, "segment must be horizontal or vertical").toBe(true);
          for (const c of cards) expect(segInside(a, b, c), `line crosses ${c.name}`).toBe(false);
        }
    });
  }

  it("lays the 7-table school schema out without crossings", () => {
    const { lines } = parseTables(renderTables(deriveSchema(parse(SCHOOL)), DARK));
    const segs = lines.map((p) => p.slice(1).map((b, i) => [p[i], b]));
    let crossings = 0;
    for (let i = 0; i < segs.length; i++)
      for (let j = i + 1; j < segs.length; j++)
        for (const [a, b] of segs[i])
          for (const [c, d] of segs[j]) {
            const h1 = a.y === b.y, h2 = c.y === d.y;
            if (h1 === h2) continue;
            const [H, V] = h1 ? [[a, b], [c, d]] : [[c, d], [a, b]];
            if (V[0].x > Math.min(H[0].x, H[1].x) + 1 && V[0].x < Math.max(H[0].x, H[1].x) - 1 &&
                H[0].y > Math.min(V[0].y, V[1].y) + 1 && H[0].y < Math.max(V[0].y, V[1].y) - 1) crossings++;
          }
    expect(crossings).toBe(0);
  });

  it("renders an empty schema without throwing", () => {
    expect(() => svgDoc(renderTables(deriveSchema(parse("")), DARK))).not.toThrow();
  });
});
