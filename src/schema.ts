// Derives the relational (logical) schema from the E-R diagram,
// following the usual school rules:
//   - every entity becomes a table, *attributes form the primary key;
//   - 1:N  -> the table on the "max 1" side gets a foreign key to the other;
//   - N:N  -> a new associative table with a composite primary key;
//   - 1:1  -> foreign key on the side with mandatory participation (min 1), UNIQUE;
//   - weak entity -> its key plus the owner's key form the primary key;
//   - composite attribute -> one column per component;
//   - multivalued attribute (x,N) -> its own table;
//   - generalization (isa) -> "split" (one table per entity, children reuse the parent key),
//     "up" (one table for the parent with a Tipo column) or "down" (only the children, total only).
import { Attr, Diagram, Entity, Isa, identifyingRelation } from "./parser";

export interface Column {
  name: string;
  pk: boolean;
  fk?: string;        // referenced table
  ref?: string;       // referenced column
  group?: string;     // columns with the same group form one (composite) foreign key
  oneToOne?: boolean; // FK coming from a 1:1 relationship
  notNull?: boolean;
  unique?: boolean;
  type?: string;      // explicit SQL type, if given in the diagram
}

export interface Table {
  name: string;
  columns: Column[];
}

export interface Schema {
  tables: Table[];
  warnings: string[];
}

/** Composite attributes become one column per component; multivalued ones are left out (own table). */
function flatten(attrs: Attr[], forceNullable = false): Column[] {
  const out: Column[] = [];
  for (const a of attrs) {
    if (a.card && a.card.max !== "1") continue;
    const optional = forceNullable || (a.card?.min === "0");
    if (a.children?.length) {
      out.push(...flatten(a.children, optional).map((c) => ({ ...c, pk: c.pk || a.key, notNull: c.notNull || (a.key && !optional) })));
      continue;
    }
    out.push({
      name: a.name,
      pk: a.key,
      notNull: !optional && (a.key || a.card?.min === "1"),
      type: a.type,
    });
  }
  return out;
}

const multivalued = (attrs: Attr[]) => attrs.filter((a) => a.card && a.card.max !== "1");

export function deriveSchema(d: Diagram): Schema {
  const warnings: string[] = [];
  const entities = new Map<string, Entity>(d.entities.map((e) => [e.id, e]));
  const tables = new Map<string, Table>();
  const order: string[] = [];
  const addTable = (t: Table) => { if (!tables.has(t.name)) order.push(t.name); tables.set(t.name, t); };

  // ---- generalizations ----
  const parentIsa = new Map<string, Isa>(); // child -> hierarchy
  const childIsa = new Map<string, Isa>();  // parent -> hierarchy
  const mode = new Map<Isa, Diagram["options"]["isa"]>();
  for (const h of d.isas) {
    let m = d.options.isa;
    if (m === "down" && !h.total) {
      warnings.push(`isa ${h.parent}: "down" needs a total generalization (t,…), using "split" instead`);
      m = "split";
    }
    mode.set(h, m);
    childIsa.set(h.parent, h);
    for (const c of h.children) {
      if (parentIsa.has(c)) warnings.push(`${c} is a child in more than one generalization; only the first is used`);
      else parentIsa.set(c, h);
    }
  }

  /** Tables that represent an entity (several for a parent pushed "down", none if unknown). */
  const tablesOf = (id: string): string[] => {
    const up = parentIsa.get(id);
    if (up && mode.get(up) === "up") return tablesOf(up.parent);
    const down = childIsa.get(id);
    if (down && mode.get(down) === "down") return down.children.flatMap(tablesOf);
    return [id];
  };
  const singleTable = (id: string, why: string): Table | undefined => {
    const ts = tablesOf(id);
    if (ts.length !== 1) {
      warnings.push(`${why}: ${id} has no single table with isa "down", so it can't be referenced`);
      return undefined;
    }
    return built(ts[0]);
  };

  const addColumn = (t: Table, c: Column, suffix: string) => {
    let name = c.name;
    while (t.columns.some((x) => x.name === name)) name = `${name}_${suffix}`;
    t.columns.push({ ...c, name });
  };

  /** Foreign key columns pointing at the primary key of `target`. */
  const fkTo = (target: Table, group: string, opts: { pk?: boolean; notNull?: boolean; unique?: boolean; oneToOne?: boolean; rename?: (n: string) => string }) =>
    target.columns.filter((c) => c.pk).map((c) => ({
      name: opts.rename ? opts.rename(c.name) : c.name,
      pk: !!opts.pk,
      fk: target.name,
      ref: c.name,
      group,
      type: c.type,
      notNull: opts.pk || opts.notNull,
      unique: opts.unique,
      oneToOne: opts.oneToOne,
    }));

  // ---- entity tables (built lazily: weak entities and children need their parent's key first) ----
  const building = new Set<string>();
  function built(name: string): Table | undefined {
    if (tables.has(name)) return tables.get(name);
    const e = entities.get(name);
    if (!e) return undefined;
    if (building.has(name)) { warnings.push(`${name}: circular identification`); return undefined; }
    building.add(name);
    const t: Table = { name, columns: [] };
    const up = parentIsa.get(name);
    const upMode = up && mode.get(up);

    if (up && upMode === "split") {
      const p = built(tablesOf(up.parent)[0]);
      if (p) t.columns.push(...fkTo(p, `isa:${name}`, { pk: true }));
      if (e.attrs.some((a) => a.key)) warnings.push(`${name}: a child entity is identified by its parent's key; its * attributes are ignored`);
      flatten(e.attrs).forEach((c) => addColumn(t, { ...c, pk: false }, name));
    } else if (up && upMode === "down") {
      const pe = entities.get(up.parent)!;
      flatten(pe.attrs).forEach((c) => addColumn(t, c, up.parent));
      flatten(e.attrs).forEach((c) => addColumn(t, { ...c, pk: false }, name));
    } else {
      flatten(e.attrs).forEach((c) => addColumn(t, c, name));
      if (e.weak && e.owner) {
        const o = singleTable(e.owner, `Weak entity ${name}`);
        if (o) fkTo(o, `id:${name}`, { pk: true }).forEach((c) => addColumn(t, c, e.owner!));
      }
      const down = childIsa.get(name);
      if (down && mode.get(down) === "up") {
        // collapse the children into this table
        if (down.exclusive) addColumn(t, { name: "Tipo", pk: false, notNull: down.total, type: "VARCHAR(30)" }, name);
        for (const c of down.children) {
          if (!down.exclusive) addColumn(t, { name: `E_${c}`, pk: false, notNull: true, type: "BOOLEAN" }, name);
          const ce = entities.get(c);
          if (ce) flatten(ce.attrs, true).forEach((col) => addColumn(t, { ...col, pk: false, notNull: false }, c));
        }
      }
    }
    if (!t.columns.some((c) => c.pk)) warnings.push(`${name} has no identifier: mark its key attribute(s) with *`);
    building.delete(name);
    addTable(t);
    return t;
  }

  for (const e of d.entities) for (const t of tablesOf(e.id)) built(t);

  // ---- multivalued attributes ----
  const mvTables: Table[] = [];
  for (const e of d.entities) {
    for (const a of multivalued(e.attrs)) {
      for (const tn of tablesOf(e.id)) {
        const owner = tables.get(tn);
        if (!owner) continue;
        const t: Table = { name: `${tn}_${a.name}`, columns: fkTo(owner, `mv:${a.name}`, { pk: true }) };
        const cols = a.children?.length ? flatten(a.children) : [{ name: a.name, pk: true, notNull: true, type: a.type }];
        cols.forEach((c) => addColumn(t, { ...c, pk: true, notNull: true }, a.name));
        mvTables.push(t);
      }
    }
  }

  // ---- relationships ----
  const assocTables: Table[] = [];
  const identifying = new Set(d.entities.map((e) => identifyingRelation(d, e)).filter(Boolean));
  for (const r of d.relations) {
    if (identifying.has(r)) {
      const weak = entities.get(r.a)?.owner === r.b ? r.a : r.b;
      const t = tables.get(weak);
      if (t) flatten(r.attrs).forEach((c) => addColumn(t, { ...c, pk: false }, r.id));
      continue;
    }
    const manyA = r.cardA.max !== "1";
    const manyB = r.cardB.max !== "1";
    const relCols = flatten(r.attrs).map((c) => ({ ...c, pk: false }));
    if (multivalued(r.attrs).length) warnings.push(`${r.id}: multivalued relationship attributes aren't supported, skipped`);

    if (manyA && manyB) {
      const A = singleTable(r.a, r.id), B = singleTable(r.b, r.id);
      if (!A || !B) continue;
      const self = A === B;
      // associative table named after the two entities (Autori_Titoli), or the relationship for recursive ones
      let name = self ? r.id : `${A.name}_${B.name}`;
      if (tables.has(name) || assocTables.some((t) => t.name === name)) name = r.id;
      if (tables.has(name) || assocTables.some((t) => t.name === name)) {
        warnings.push(`${r.id}: a table with this name already exists, renamed to ${name}_${r.id}`);
        name = `${name}_${r.id}`;
      }
      const t: Table = { name, columns: [] };
      fkTo(A, `${r.id}:a`, { pk: true, rename: self ? (n) => `${n}_1` : undefined }).forEach((c) => addColumn(t, c, A.name));
      fkTo(B, `${r.id}:b`, { pk: true, rename: self ? (n) => `${n}_2` : undefined }).forEach((c) => addColumn(t, c, B.name));
      relCols.forEach((c) => addColumn(t, c, r.id));
      assocTables.push(t);
      continue;
    }

    // 1:N or 1:1 — FK goes on the side with max 1 (for 1:1, the side that must participate)
    let holder: string, ref: string, holderMin: string;
    const oneToOne = !manyA && !manyB;
    if (!manyA && manyB) { holder = r.a; ref = r.b; holderMin = r.cardA.min; }
    else if (manyA && !manyB) { holder = r.b; ref = r.a; holderMin = r.cardB.min; }
    else if (r.cardA.min === "0" && r.cardB.min !== "0") { holder = r.b; ref = r.a; holderMin = r.cardB.min; }
    else { holder = r.a; ref = r.b; holderMin = r.cardA.min; }

    const target = singleTable(ref, r.id);
    if (!target) continue;
    if (!target.columns.some((c) => c.pk)) warnings.push(`${r.id}: can't add a foreign key to ${ref} because it has no identifier`);
    for (const hn of tablesOf(holder)) {
      const h = tables.get(hn);
      if (!h) continue;
      const self = h === target;
      // recursive relationships: always suffix so the FK is distinguishable from the PK
      fkTo(target, `${r.id}:${hn}`, { notNull: holderMin !== "0", unique: oneToOne, oneToOne, rename: self ? (n) => `${n}_${r.id}` : undefined })
        .forEach((c) => addColumn(h, c, target.name));
      relCols.forEach((c) => addColumn(h, { ...c, notNull: false }, r.id));
    }
  }

  return { tables: [...order.map((n) => tables.get(n)!), ...mvTables, ...assocTables], warnings };
}

/** Plain-text version: Table (ID [PK], Name, Other_ID [FK -> Other]) */
export function schemaToText(s: Schema): string {
  return s.tables
    .map((t) => {
      const cols = t.columns.map((c) => {
        const tags = [c.pk ? "PK" : "", c.fk ? `FK -> ${c.fk}` : ""].filter(Boolean).join(", ");
        return tags ? `${c.name} [${tags}]` : c.name;
      });
      return `${t.name} (${cols.join(", ")})`;
    })
    .join("\n");
}
