import { describe, expect, it } from "vitest";
import { DOMParser } from "@xmldom/xmldom";
import { parse } from "../src/parser";
import { layout } from "../src/layout";
import { renderSvg } from "../src/render";
import { deriveSchema, schemaToText } from "../src/schema";
import { restructure } from "../src/restructure";
import { renderTables } from "../src/tables";
import { inferType, parseSql, schemaToSql, sqlToEr } from "../src/sql";
import { blockAt, enclosingBlock, findErBlocks, findFencedBlocks, stripFences } from "../src/blocks";
import { DARK } from "../src/theme";

const BIBLIO = `
entity Autori: *ID_Autore, Cognome VARCHAR(50), Nome VARCHAR(50)
entity Titoli: *ID_Titolo, Titolo, Prezzo DECIMAL(8,2)
entity Case_Editrici: *ID_CasaEd, Ragione_Sociale
Autori (1,N) Scrive (1,N) Titoli
Titoli (1,1) Pubblica (0,N) Case_Editrici
`;

const UNI = `
entity Studente: *Matricola, Nome, Indirizzo{Via, Civico, CAP}, Telefono (0,N), Email (0,1)
weak Esame by Studente: *Numero, Voto INT
Esame (1,1) Sostiene (0,N) Studente
entity Persona: *CF, Nome
isa Persona: Docente, Tecnico (t,e)
entity Docente: Materia
entity Tecnico: Laboratorio
`;

const table = (src: string, name: string, opts = "") => {
  const s = deriveSchema(parse(src + "\n" + opts));
  const t = s.tables.find((x) => x.name === name);
  expect(t, `table ${name} in ${s.tables.map((x) => x.name).join(", ")}`).toBeDefined();
  return t!;
};
const names = (src: string, opts = "") => deriveSchema(parse(src + "\n" + opts)).tables.map((t) => t.name);

const validSvg = (svg: string) => {
  const errors: string[] = [];
  new DOMParser({ onError: (_l: string, m: string) => errors.push(m) } as any).parseFromString(svg, "image/svg+xml");
  expect(errors).toEqual([]);
};

// ---------------------------------------------------------------------

describe("new syntax", () => {
  it("reads attribute types, including ones with commas", () => {
    const d = parse(BIBLIO);
    expect(d.errors).toEqual([]);
    expect(d.entities[1].attrs[2]).toEqual({ name: "Prezzo", key: false, type: "DECIMAL(8,2)" });
  });

  it("reads composite, multivalued and optional attributes", () => {
    const a = parse(UNI).entities[0].attrs;
    expect(a[2]).toMatchObject({ name: "Indirizzo", children: [{ name: "Via" }, { name: "Civico" }, { name: "CAP" }] });
    expect(a[3]).toMatchObject({ name: "Telefono", card: { min: "0", max: "N" } });
    expect(a[4]).toMatchObject({ name: "Email", card: { min: "0", max: "1" } });
  });

  it("reads weak entities and generalizations", () => {
    const d = parse(UNI);
    expect(d.errors).toEqual([]);
    expect(d.entities.find((e) => e.id === "Esame")).toMatchObject({ weak: true, owner: "Studente" });
    expect(d.isas).toEqual([{ parent: "Persona", children: ["Docente", "Tecnico"], total: true, exclusive: true }]);
  });

  it("defaults generalizations to (p,e) and accepts s / o for overlapping", () => {
    expect(parse(`isa A: B`).isas[0]).toMatchObject({ total: false, exclusive: true });
    expect(parse(`isa A: B (p,s)`).isas[0]).toMatchObject({ exclusive: false });
    expect(parse(`isa A: B (t,o)`).isas[0]).toMatchObject({ total: true, exclusive: false });
  });

  it("complains about a weak entity without an identifying relationship", () => {
    expect(parse(`weak Esame by Studente: *Numero`).errors.join()).toMatch(/needs a relationship with Studente/);
    expect(parse(`weak Esame: *Numero`).errors.join()).toMatch(/say which entity identifies it/);
    expect(parse(`entity A by B: *x`).errors.join()).toMatch(/only makes sense for a weak entity/);
  });

  it("rejects multivalued keys", () => {
    expect(parse(`entity A: *x (0,N)`).errors.join()).toMatch(/can't be multivalued/);
  });

  it("takes defaults from settings, and the block still overrides them", () => {
    expect(parse("", { theme: "dark", attributes: false }).options).toMatchObject({ theme: "dark", attributes: false });
    expect(parse("theme light", { theme: "dark" }).options.theme).toBe("light");
    expect(parse("isa up").options.isa).toBe("up");
  });
});

// ---------------------------------------------------------------------

describe("schema for new constructs", () => {
  it("flattens composite attributes", () => {
    expect(table(UNI, "Studente").columns.map((c) => c.name)).toEqual(["Matricola", "Nome", "Via", "Civico", "CAP", "Email"]);
  });

  it("puts multivalued attributes in their own table", () => {
    expect(table(UNI, "Studente_Telefono").columns).toMatchObject([
      { name: "Matricola", pk: true, fk: "Studente" },
      { name: "Telefono", pk: true },
    ]);
  });

  it("gives weak entities the owner's key as part of their primary key", () => {
    expect(table(UNI, "Esame").columns).toMatchObject([
      { name: "Numero", pk: true },
      { name: "Voto", pk: false, type: "INT" },
      { name: "Matricola", pk: true, fk: "Studente" },
    ]);
  });

  it("does not add a second FK for the identifying relationship", () => {
    expect(table(UNI, "Esame").columns.filter((c) => c.fk)).toHaveLength(1);
  });

  it("isa split: children reuse the parent's key as PK and FK", () => {
    expect(table(UNI, "Docente").columns).toMatchObject([
      { name: "CF", pk: true, fk: "Persona" },
      { name: "Materia", pk: false },
    ]);
    expect(names(UNI)).toEqual(expect.arrayContaining(["Persona", "Docente", "Tecnico"]));
  });

  it("isa up: one table with a Tipo column and the children's attributes", () => {
    expect(names(UNI, "isa up")).not.toContain("Docente");
    expect(table(UNI, "Persona", "isa up").columns.map((c) => c.name)).toEqual(["CF", "Nome", "Tipo", "Materia", "Laboratorio"]);
  });

  it("isa up with an overlapping generalization uses one flag per child", () => {
    const src = `entity P: *id\nisa P: A, B (p,s)\nentity A: x\nentity B: y\nisa up`;
    expect(table(src, "P").columns.map((c) => c.name)).toEqual(["id", "E_A", "x", "E_B", "y"]);
  });

  it("isa down: only the children, each with the parent's attributes", () => {
    expect(names(UNI, "isa down")).not.toContain("Persona");
    expect(table(UNI, "Docente", "isa down").columns.map((c) => [c.name, c.pk])).toEqual([["CF", true], ["Nome", false], ["Materia", false]]);
  });

  it("isa down falls back to split for partial generalizations", () => {
    const s = deriveSchema(parse(`entity P: *id\nisa P: A (p,e)\nisa down`));
    expect(s.tables.map((t) => t.name)).toEqual(["P", "A"]);
    expect(s.warnings.join()).toMatch(/needs a total generalization/);
  });

  it("relationships to a collapsed child point at the parent's table", () => {
    const src = UNI + `\nentity Corso: *Codice\nCorso (1,1) Tenuto (0,N) Docente\nisa up`;
    expect(table(src, "Corso").columns.find((c) => c.name === "CF")).toMatchObject({ fk: "Persona" });
  });

  it("marks mandatory FKs NOT NULL and 1:1 FKs UNIQUE", () => {
    expect(table(BIBLIO, "Titoli").columns.find((c) => c.fk)).toMatchObject({ notNull: true });
    const one = table(`entity A: *a\nentity B: *b\nA (0,1) R (1,1) B`, "B").columns.find((c) => c.fk);
    expect(one).toMatchObject({ unique: true, notNull: true });
  });

  it("still matches the old text schema", () => {
    expect(schemaToText(deriveSchema(parse(BIBLIO)))).toContain("Titoli (ID_Titolo [PK], Titolo, Prezzo, ID_CasaEd [FK -> Case_Editrici])");
  });
});

// ---------------------------------------------------------------------

describe("SQL export", () => {
  const sql = schemaToSql(deriveSchema(parse(BIBLIO)));

  it("creates one table per relation, referenced tables first", () => {
    const order = [...sql.matchAll(/CREATE TABLE (\w+)/g)].map((m) => m[1]);
    expect(order.sort()).toEqual(["Autori", "Autori_Titoli", "Case_Editrici", "Titoli"]);
    const at = (n: string) => sql.indexOf(`CREATE TABLE ${n} (`);
    expect(at("Case_Editrici")).toBeLessThan(at("Titoli"));
    expect(at("Autori")).toBeLessThan(at("Autori_Titoli"));
    expect(at("Titoli")).toBeLessThan(at("Autori_Titoli"));
  });

  it("writes keys, foreign keys and NOT NULL", () => {
    expect(sql).toMatch(/PRIMARY KEY \(ID_Autore, ID_Titolo\)/);
    expect(sql).toMatch(/FOREIGN KEY \(ID_CasaEd\) REFERENCES Case_Editrici \(ID_CasaEd\)/);
    expect(sql).toMatch(/ID_CasaEd\s+INT NOT NULL/);
  });

  it("uses written types, then guesses, then the default", () => {
    expect(sql).toMatch(/Prezzo\s+DECIMAL\(8,2\)/);
    expect(sql).toMatch(/Cognome\s+VARCHAR\(50\)/);
    expect(sql).toMatch(/ID_Autore\s+INT NOT NULL/);
    expect(sql).toMatch(/Ragione_Sociale\s+VARCHAR\(100\)/);
    expect(schemaToSql(deriveSchema(parse(BIBLIO)), { inferTypes: false, defaultType: "TEXT" })).toMatch(/ID_Autore\s+TEXT NOT NULL/);
  });

  it("FK columns take the type of the column they reference", () => {
    const s = schemaToSql(deriveSchema(parse(`entity A: *Code CHAR(3)\nentity B: *id\nB (1,1) R (0,N) A`)));
    expect(s).toMatch(/Code\s+CHAR\(3\) NOT NULL,\n  PRIMARY KEY \(id\)/);
  });

  it("guesses common types", () => {
    expect(inferType("ID_Cliente", "X")).toBe("INT");
    expect(inferType("CF", "X")).toBe("CHAR(16)");
    expect(inferType("Data_Nascita", "X")).toBe("DATE");
    expect(inferType("Prezzo", "X")).toBe("DECIMAL(10,2)");
    expect(inferType("Email", "X")).toBe("VARCHAR(100)");
    expect(inferType("Cognome", "X")).toBe("X");
  });

  it("adds UNIQUE for 1:1 foreign keys", () => {
    expect(schemaToSql(deriveSchema(parse(`entity A: *a\nentity B: *b\nA (0,1) R (1,1) B`)))).toMatch(/UNIQUE \(a\)/);
  });

  it("quotes unusual names for the chosen dialect", () => {
    const s = deriveSchema(parse(`entity Città: *Nome`));
    expect(schemaToSql(s, { dialect: "mysql" })).toContain("CREATE TABLE `Città`");
    expect(schemaToSql(s, { dialect: "postgresql" })).toContain('CREATE TABLE "Città"');
  });

  it("breaks foreign key cycles with ALTER TABLE", () => {
    const s = schemaToSql(deriveSchema(parse(`entity A: *a\nentity B: *b\nA (1,1) R (0,N) B\nB (0,1) S (0,N) A`)));
    expect(s).toMatch(/ALTER TABLE \w+ ADD CONSTRAINT \w+ FOREIGN KEY/);
  });

  it("exports weak entities, isa and multivalued attributes", () => {
    const s = schemaToSql(deriveSchema(parse(UNI)));
    expect(s).toMatch(/CREATE TABLE Esame \([\s\S]*PRIMARY KEY \(Numero, Matricola\)/);
    expect(s).toMatch(/CREATE TABLE Docente \([\s\S]*FOREIGN KEY \(CF\) REFERENCES Persona \(CF\)/);
    expect(s).toMatch(/CREATE TABLE Studente_Telefono/);
  });
});

// ---------------------------------------------------------------------

const SCHOOL_SQL = `
-- school database
CREATE TABLE Autori (
  ID_Autore INT PRIMARY KEY,
  Cognome VARCHAR(50) NOT NULL,
  Nome VARCHAR(50)
);
CREATE TABLE \`Case_Editrici\` (
  ID_CasaEd INT NOT NULL AUTO_INCREMENT,
  Ragione_Sociale VARCHAR(100),
  PRIMARY KEY (ID_CasaEd)
) ENGINE=InnoDB;
/* titles */
CREATE TABLE IF NOT EXISTS Titoli (
  ID_Titolo INT,
  Titolo VARCHAR(200),
  Prezzo DECIMAL(8, 2),
  ID_CasaEd INT NOT NULL REFERENCES Case_Editrici(ID_CasaEd),
  CONSTRAINT pk_t PRIMARY KEY (ID_Titolo)
);
CREATE TABLE Autori_Titoli (
  ID_Autore INT,
  ID_Titolo INT,
  PRIMARY KEY (ID_Autore, ID_Titolo),
  FOREIGN KEY (ID_Autore) REFERENCES Autori (ID_Autore),
  FOREIGN KEY (ID_Titolo) REFERENCES Titoli
);
INSERT INTO Autori VALUES (1, 'Eco', 'Umberto');
`;

describe("SQL import", () => {
  it("parses tables, keys and foreign keys from many SQL styles", () => {
    const { tables, warnings } = parseSql(SCHOOL_SQL);
    expect(warnings).toEqual([]);
    expect(tables.map((t) => t.name)).toEqual(["Autori", "Case_Editrici", "Titoli", "Autori_Titoli"]);
    const t = tables[2];
    expect(t.pk).toEqual(["ID_Titolo"]);
    expect(t.columns.find((c) => c.name === "Prezzo")!.type).toBe("DECIMAL(8, 2)");
    expect(t.fks).toEqual([{ cols: ["ID_CasaEd"], table: "Case_Editrici", refCols: ["ID_CasaEd"] }]);
    expect(tables[3].fks[1].refCols).toEqual(["ID_Titolo"]); // implicit: the referenced PK
  });

  it("turns them into entities and relationships", () => {
    const { text } = sqlToEr(SCHOOL_SQL);
    expect(text).toContain("entity Autori: *ID_Autore INT, Cognome VARCHAR(50), Nome VARCHAR(50)");
    expect(text).toContain("entity Titoli: *ID_Titolo INT, Titolo VARCHAR(200), Prezzo DECIMAL(8, 2)");
    expect(text).toMatch(/Titoli \(1,1\) R\d "Ha" \(0,N\) Case_Editrici/);
    expect(text).toMatch(/Autori \(0,N\) R\d "Ha" \(0,N\) Titoli/);
    expect(text).not.toMatch(/entity Autori_Titoli/);
  });

  it("produces a block that parses without errors", () => {
    expect(parse(sqlToEr(SCHOOL_SQL).text).errors).toEqual([]);
  });

  it("detects optional, 1:1, weak, isa and multivalued patterns", () => {
    const sql = `
      CREATE TABLE Persona (CF CHAR(16) PRIMARY KEY, Nome VARCHAR(50));
      CREATE TABLE Docente (CF CHAR(16) PRIMARY KEY REFERENCES Persona(CF), Materia VARCHAR(50));
      CREATE TABLE Studente (Matricola INT PRIMARY KEY, Tutor CHAR(16) REFERENCES Docente(CF));
      CREATE TABLE Badge (Codice INT PRIMARY KEY, Matricola INT NOT NULL UNIQUE REFERENCES Studente(Matricola));
      CREATE TABLE Esame (Numero INT, Matricola INT, Voto INT, PRIMARY KEY (Numero, Matricola),
                          FOREIGN KEY (Matricola) REFERENCES Studente(Matricola));
      CREATE TABLE Studente_Telefono (Matricola INT, Telefono VARCHAR(20), PRIMARY KEY (Matricola, Telefono),
                          FOREIGN KEY (Matricola) REFERENCES Studente(Matricola));`;
    const { text } = sqlToEr(sql, { relationshipName: "" });
    expect(text).toContain("isa Persona: Docente (p,e)");
    expect(text).toContain("entity Docente: Materia VARCHAR(50)");
    expect(text).toMatch(/Studente \(0,1\) R\d \(0,N\) Docente/);       // nullable FK
    expect(text).toMatch(/Badge \(1,1\) R\d \(0,1\) Studente/);          // NOT NULL UNIQUE = 1:1
    expect(text).toContain("weak Esame by Studente: *Numero INT, Voto INT");
    expect(text).toMatch(/Esame \(1,1\) R\d \(0,N\) Studente/);
    expect(text).toContain("Telefono (0,N) VARCHAR(20)");
    expect(text).not.toContain("entity Studente_Telefono");
    expect(parse(text).errors).toEqual([]);
  });

  it("handles ALTER TABLE … ADD FOREIGN KEY", () => {
    const { text } = sqlToEr(`CREATE TABLE A (id INT PRIMARY KEY, b INT);
      CREATE TABLE B (id INT PRIMARY KEY);
      ALTER TABLE A ADD CONSTRAINT fk_ab FOREIGN KEY (b) REFERENCES B(id);`);
    expect(text).toMatch(/A \(0,1\) R1 "Ha" \(0,N\) B/);
  });

  it("warns about unknown references and missing keys", () => {
    const { warnings } = sqlToEr(`CREATE TABLE A (x INT, y INT REFERENCES Nope(id));`);
    expect(warnings.join(" ")).toMatch(/unknown table Nope/);
    expect(warnings.join(" ")).toMatch(/A has no primary key/);
  });

  it("round-trips: E-R → SQL → E-R → same schema", () => {
    for (const src of [BIBLIO, UNI]) {
      const original = deriveSchema(parse(src));
      const back = deriveSchema(parse(sqlToEr(schemaToSql(original)).text));
      const shape = (s: typeof original) => s.tables.map((t) => `${t.name}(${t.columns.map((c) => `${c.name}${c.pk ? "*" : ""}${c.fk ? ">" + c.fk : ""}`).sort().join(",")})`).sort();
      expect(shape(back)).toEqual(shape(original));
    }
  });
});

// ---------------------------------------------------------------------

describe("drawing new constructs", () => {
  const svg = renderSvg(layout(parse(UNI)), DARK);

  it("produces valid SVG", () => {
    validSvg(svg);
    validSvg(renderTables(deriveSchema(parse(UNI)), DARK));
  });

  it("draws the weak entity with a double rectangle and the identifying relationship with a double diamond", () => {
    expect(svg.match(/class="er-inner"/g)).toHaveLength(2);
  });

  it("draws one filled arrow for a total generalization, with its (t,e) label", () => {
    expect(svg.match(/er-arrow-total/g)!.length).toBeGreaterThanOrEqual(2); // 1 in the CSS + 1 arrow
    expect(svg).toContain("(t,e)");
  });

  it("hangs the children below the parent", () => {
    const l = layout(parse(UNI));
    const box = (id: string) => l.boxes.find((b) => b.id === `e:${id}`)!;
    expect(box("Docente").cy).toBeGreaterThan(box("Persona").cy);
    expect(box("Tecnico").cy).toBeGreaterThan(box("Persona").cy);
    expect(l.isas[0].lines.length).toBe(4); // trunk + bar + 2 drops
  });

  it("draws composite attributes with their components, and cardinalities in labels", () => {
    const l = layout(parse(UNI));
    const names = l.attrs.map((a) => a.name);
    expect(names).toEqual(expect.arrayContaining(["Indirizzo", "Via", "Civico", "CAP", "Telefono (0,N)", "Email (0,1)"]));
    expect(l.attrs.find((a) => a.name === "Indirizzo")!.composite).toBe(true);
  });

  it("restructure keeps weak entities and generalizations", () => {
    const d = restructure(parse(UNI + "\nentity Corso: *Codice\nStudente (0,N) Segue (1,N) Corso"), { a: "A", b: "B" });
    expect(d.isas).toHaveLength(1);
    expect(d.relations.map((r) => r.label)).toEqual(expect.arrayContaining(["A", "B"]));
  });
});

describe("hover data", () => {
  it("gives every shape an id and its neighbours", () => {
    const svg = renderSvg(layout(parse(BIBLIO)), DARK);
    expect(svg).toMatch(/data-er-id="e:Autori" data-er-nbr="r:0 e:Titoli"/);
    expect(svg).toMatch(/data-er-id="r:1" data-er-nbr="e:Titoli e:Case_Editrici"/);
  });

  it("marks every line with the two shapes it connects", () => {
    const svg = renderSvg(layout(parse(BIBLIO)), DARK);
    expect(svg.match(/<line class="er-line" data-er-ids="e:\w+ r:\d"/g)).toHaveLength(4);
  });

  it("marks table cards and links", () => {
    const svg = renderTables(deriveSchema(parse(BIBLIO)), DARK);
    expect(svg).toContain('data-er-id="t:Titoli" data-er-nbr="t:Case_Editrici t:Autori_Titoli"');
    expect(svg.match(/<polyline class="er-t-link" data-er-ids/g)).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------

describe("finding blocks (live preview)", () => {
  const note = [
    "# Note",           // 0
    "```er",            // 1
    "entity A: *id",    // 2
    "```",              // 3
    "text",             // 4
    "```sql",           // 5
    "```er",            // 6  (inside a sql block: not a diagram)
    "```",              // 7
    "~~~~er",           // 8
    "entity B: *id",    // 9
    "~~~~",             // 10
    "```er",            // 11
    "entity C: *id",    // 12 (unclosed, still being typed)
  ].join("\n");

  it("finds every er block, ignoring fences inside other code blocks", () => {
    expect(findErBlocks(note).map((b) => [b.start, b.end, b.source])).toEqual([
      [1, 3, "entity A: *id"],
      [8, 10, "entity B: *id"],
      [11, 12, "entity C: *id"],
    ]);
  });

  it("returns the block under the cursor", () => {
    expect(blockAt(note, 2)!.source).toBe("entity A: *id");
    expect(blockAt(note, 3)!.source).toBe("entity A: *id");
    expect(blockAt(note, 4)).toBeUndefined();
    expect(blockAt(note, 6)).toBeUndefined();
    expect(blockAt(note, 12)!.source).toBe("entity C: *id");
  });

  it("strips ```sql fences from a selection", () => {
    expect(stripFences("```sql\nCREATE TABLE A (x INT);\n```")).toBe("CREATE TABLE A (x INT);");
    expect(stripFences("CREATE TABLE A (x INT);")).toBe("CREATE TABLE A (x INT);");
  });
});

describe("SQL import inside a code block", () => {
  const note = ["text", "```sql", "CREATE TABLE A (id INT PRIMARY KEY);", "CREATE TABLE B (id INT PRIMARY KEY);", "```", "after"].join("\n");

  it("lists fenced blocks of any language", () => {
    expect(findFencedBlocks(note)).toEqual([{ start: 1, end: 4, lang: "sql", content: "CREATE TABLE A (id INT PRIMARY KEY);\nCREATE TABLE B (id INT PRIMARY KEY);" }]);
  });

  it("finds the block around a selection of only its content (what Obsidian usually selects)", () => {
    expect(enclosingBlock(note, 2, 3)).toMatchObject({ start: 1, end: 4, lang: "sql" });
  });

  it("finds it when the fences are selected too, and not outside it", () => {
    expect(enclosingBlock(note, 1, 4)).toMatchObject({ start: 1, end: 4 });
    expect(enclosingBlock(note, 0, 2)).toBeUndefined();
    expect(enclosingBlock(note, 5, 5)).toBeUndefined();
  });
});
