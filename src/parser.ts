// Parser for the ```er code block language.
//
// Syntax (one statement per line):
//   entity Autore: *ID_Autore INT, Cognome VARCHAR(50), Nome
//   entity CasaEd "Casa editrice" @2,0: *ID_CasaEd, Ragione_Sociale
//   entity Persona: *CF, Indirizzo{Via, Civico, CAP}, Telefono (0,N), Email (0,1)
//   weak Esame by Studente: *Numero, Voto
//   isa Persona: Studente, Docente (t,e)
//   Autore (1,N) Scrive (1,N) Libro
//   Libro (1,1) Pubblica "Pubblicato da" (1,N) CasaEd: Anno
//   show schema
//   # comment   // comment

export interface Card {
  min: string;
  max: string;
}

export interface Attr {
  name: string;
  key: boolean;
  type?: string;      // SQL type, e.g. VARCHAR(50)
  card?: Card;        // (0,1) optional, (0,N)/(1,N) multivalued
  children?: Attr[];  // composite attribute: Indirizzo{Via, Civico}
}

export interface Entity {
  id: string;
  label: string;
  attrs: Attr[];
  pos?: { col: number; row: number };
  assoc?: boolean; // associative entity (drawn highlighted)
  weak?: boolean;  // weak entity (double rectangle)
  owner?: string;  // entity that identifies a weak entity
}

export interface Relation {
  id: string;
  label: string;
  a: string;
  cardA: Card;
  b: string;
  cardB: Card;
  attrs: Attr[];
}

export interface Isa {
  parent: string;
  children: string[];
  total: boolean;     // t = totale / total, p = parziale / partial
  exclusive: boolean; // e = esclusiva / exclusive, s|o = sovrapposta / overlapping
}

export type IsaStrategy = "split" | "up" | "down";

export interface Options {
  schema: boolean;        // text relational schema
  tables: boolean;        // relational schema drawn as table cards
  sql: boolean;           // CREATE TABLE statements
  diagram: boolean;       // the E-R diagram itself
  restructure: boolean;   // replace N:N with associative entities in the drawing
  attributes: boolean;    // draw attribute lollipops
  uppercase: boolean;     // ENTITY NAMES IN CAPITALS
  direction: "auto" | "down" | "right";
  theme: "auto" | "dark" | "light";
  isa: IsaStrategy;       // how generalizations become tables
}

export interface Diagram {
  entities: Entity[];
  relations: Relation[];
  isas: Isa[];
  options: Options;
  errors: string[];
}

export function defaultOptions(): Options {
  return {
    schema: false, tables: false, sql: false, diagram: true, restructure: false,
    attributes: true, uppercase: true, direction: "auto", theme: "auto", isa: "split",
  };
}

const NAME = String.raw`[\p{L}_][\p{L}\p{N}_]*`;
const CARDV = String.raw`[0-9]+|[NnMm*]`;
const CARD = String.raw`\(\s*(${CARDV})\s*,\s*(${CARDV})\s*\)`;

const ENTITY_RE = new RegExp(
  String.raw`^(entity|assoc|weak)\s+(${NAME})\s*(?:"([^"]*)")?\s*(?:by\s+(${NAME}))?\s*(?:@\s*(-?\d+)\s*,\s*(-?\d+))?\s*(?::\s*(.*))?$`,
  "u"
);

const RELATION_RE = new RegExp(
  String.raw`^(${NAME})\s*${CARD}\s*(${NAME})\s*(?:"([^"]*)")?\s*${CARD}\s*(${NAME})\s*(?::\s*(.*))?$`,
  "u"
);

const ISA_RE = new RegExp(
  String.raw`^isa\s+(${NAME})\s*:\s*(.+?)\s*(?:\(\s*([tTpP])\s*,\s*([eEsSoO])\s*\))?$`,
  "u"
);

const ATTR_RE = new RegExp(
  String.raw`^(\*)?\s*(${NAME})\s*(?:\{([^}]*)\})?\s*(?:${CARD})?\s*(.*)$`,
  "u"
);

export function prettify(id: string): string {
  return id.replace(/_/g, " ");
}

function normCard(v: string): string {
  const u = v.toUpperCase();
  return u === "*" || u === "M" ? "N" : u;
}

/** Split on commas that are not inside (), {} or "". */
export function splitTopLevel(text: string, sep = ","): string[] {
  const out: string[] = [];
  let depth = 0, quote = "", cur = "";
  for (const ch of text) {
    if (quote) { if (ch === quote) quote = ""; cur += ch; continue; }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; cur += ch; continue; }
    if (ch === "(" || ch === "{" || ch === "[") depth++;
    if (ch === ")" || ch === "}" || ch === "]") depth--;
    if (ch === sep && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter((s) => s.length > 0);
}

function parseAttrs(text: string | undefined, where: string, errors: string[]): Attr[] {
  if (!text) return [];
  const out: Attr[] = [];
  for (const part of splitTopLevel(text)) {
    const m = ATTR_RE.exec(part);
    if (!m) { errors.push(`${where}: can't understand attribute "${part}"`); continue; }
    const a: Attr = { name: m[2], key: !!m[1] };
    if (m[3] !== undefined) a.children = parseAttrs(m[3], where, errors);
    if (m[4] !== undefined) {
      a.card = { min: normCard(m[4]), max: normCard(m[5]) };
      checkCard(a.card, `${where} (${a.name})`, errors);
    }
    const type = m[6].trim();
    if (type) a.type = type.toUpperCase();
    if (a.key && a.card && a.card.max !== "1") errors.push(`${where}: key attribute ${a.name} can't be multivalued`);
    out.push(a);
  }
  return out;
}

function checkCard(c: Card, where: string, errors: string[]) {
  if (c.max !== "N" && Number(c.max) < 1) errors.push(`${where}: max cardinality must be ≥ 1 or N`);
  if (c.min !== "N" && c.max !== "N" && Number(c.min) > Number(c.max))
    errors.push(`${where}: min (${c.min}) is greater than max (${c.max})`);
  if (c.min === "N") errors.push(`${where}: min cardinality should be a number (usually 0 or 1)`);
}

export function parse(source: string, defaults: Partial<Options> = {}): Diagram {
  const d: Diagram = { entities: [], relations: [], isas: [], options: { ...defaultOptions(), ...defaults }, errors: [] };
  const byId = new Map<string, Entity>();

  const ensureEntity = (id: string): Entity => {
    let e = byId.get(id);
    if (!e) {
      e = { id, label: prettify(id), attrs: [] };
      byId.set(id, e);
      d.entities.push(e);
    }
    return e;
  };

  source.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/\s+(#|\/\/).*$/, "").trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) return;
    const where = `Line ${i + 1}`;

    if (parseOption(line, d, where)) return;

    let m = ENTITY_RE.exec(line);
    if (m) {
      const e = ensureEntity(m[2]);
      if (m[1] === "assoc") e.assoc = true;
      if (m[1] === "weak") e.weak = true;
      if (m[3] !== undefined) e.label = m[3];
      if (m[4] !== undefined) {
        if (m[1] !== "weak") d.errors.push(`${where}: "by ${m[4]}" only makes sense for a weak entity`);
        else { e.owner = m[4]; ensureEntity(m[4]); }
      }
      if (m[5] !== undefined) e.pos = { col: Number(m[5]), row: Number(m[6]) };
      e.attrs.push(...parseAttrs(m[7], where, d.errors));
      return;
    }

    m = ISA_RE.exec(line);
    if (m) {
      const children = splitTopLevel(m[2]).filter((c) => new RegExp(`^${NAME}$`, "u").test(c));
      if (children.length === 0) { d.errors.push(`${where}: isa needs at least one child entity`); return; }
      ensureEntity(m[1]);
      children.forEach((c) => ensureEntity(c));
      d.isas.push({
        parent: m[1],
        children,
        total: (m[3] || "p").toLowerCase() === "t",
        exclusive: (m[4] || "e").toLowerCase() === "e",
      });
      return;
    }

    m = RELATION_RE.exec(line);
    if (m) {
      const rel: Relation = {
        a: m[1],
        cardA: { min: normCard(m[2]), max: normCard(m[3]) },
        id: m[4],
        label: m[5] !== undefined ? m[5] : prettify(m[4]),
        cardB: { min: normCard(m[6]), max: normCard(m[7]) },
        b: m[8],
        attrs: parseAttrs(m[9], where, d.errors),
      };
      checkCard(rel.cardA, `${where} (${rel.a})`, d.errors);
      checkCard(rel.cardB, `${where} (${rel.b})`, d.errors);
      ensureEntity(rel.a);
      ensureEntity(rel.b);
      d.relations.push(rel);
      return;
    }

    d.errors.push(`${where}: can't understand "${line}"`);
  });

  // weak entities need a (1,1) relationship with their owner
  for (const e of d.entities) {
    if (!e.weak) continue;
    if (!e.owner) { d.errors.push(`Weak entity ${e.id}: say which entity identifies it, e.g. "weak ${e.id} by Owner: …"`); continue; }
    if (!identifyingRelation(d, e)) d.errors.push(`Weak entity ${e.id} needs a relationship with ${e.owner} where ${e.id} has (1,1)`);
  }
  return d;
}

/** The relationship through which a weak entity is identified by its owner. */
export function identifyingRelation(d: Diagram, e: Entity): Relation | undefined {
  if (!e.weak || !e.owner) return undefined;
  return d.relations.find((r) =>
    (r.a === e.id && r.b === e.owner && r.cardA.max === "1" && r.cardA.min === "1") ||
    (r.b === e.id && r.a === e.owner && r.cardB.max === "1" && r.cardB.min === "1"));
}

/** Option lines: `show schema`, `show tables`, `restructure`, `direction down`, `theme dark`, ... */
function parseOption(line: string, d: Diagram, where: string): boolean {
  const o = d.options;
  const l = line.toLowerCase().replace(/\s+/g, " ");
  const flags: Record<string, () => void> = {
    "show schema": () => (o.schema = true),
    "show tables": () => (o.tables = true),
    "show sql": () => (o.sql = true),
    "schema only": () => { o.schema = true; o.diagram = false; },
    "tables only": () => { o.tables = true; o.diagram = false; },
    "sql only": () => { o.sql = true; o.diagram = false; },
    "diagram off": () => (o.diagram = false),
    "restructure": () => (o.restructure = true),
    "restructure off": () => (o.restructure = false),
    "attributes off": () => (o.attributes = false),
    "attributes on": () => (o.attributes = true),
    "uppercase off": () => (o.uppercase = false),
    "uppercase on": () => (o.uppercase = true),
  };
  if (flags[l]) { flags[l](); return true; }
  let m = /^direction (auto|down|right)$/.exec(l);
  if (m) { o.direction = m[1] as Options["direction"]; return true; }
  m = /^theme (auto|dark|light)$/.exec(l);
  if (m) { o.theme = m[1] as Options["theme"]; return true; }
  m = /^isa (split|up|down)$/.exec(l);
  if (m) { o.isa = m[1] as IsaStrategy; return true; }
  if (/^(direction|theme|isa) [^:]*$/.test(l)) { d.errors.push(`${where}: unknown value in "${line}"`); return true; }
  return false;
}
