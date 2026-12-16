// Restructuring step (textbook "fase 4"): every N:N relationship A—R—B is
// replaced by an associative entity A_B linked with two 1:N relationships:
//   A (cardA) Partecipa (1,1) A_B (1,1) Riguarda (cardB) B
import { Diagram, Entity, Relation } from "./parser";

export interface RestructureNames { a: string; b: string; }

export function restructure(d: Diagram, names: RestructureNames = { a: "Partecipa", b: "Riguarda" }): Diagram {
  const entities: Entity[] = d.entities.map((e) => ({ ...e, attrs: [...e.attrs] }));
  const byId = new Map(entities.map((e) => [e.id, e]));
  const relations: Relation[] = [];
  const used = new Set(entities.map((e) => e.id));

  for (const r of d.relations) {
    const many = r.cardA.max !== "1" && r.cardB.max !== "1";
    if (!many) { relations.push(r); continue; }

    let id = r.a === r.b ? `${r.a}_${r.id}` : `${r.a}_${r.b}`;
    while (used.has(id)) id += "_";
    used.add(id);
    const A = byId.get(r.a)!;
    const B = byId.get(r.b)!;
    const keyA = A.attrs.filter((a) => a.key).map((a) => ({ name: r.a === r.b ? `${a.name}_1` : a.name, key: true }));
    const keyB = B.attrs.filter((a) => a.key).map((a) => ({ name: r.a === r.b ? `${a.name}_2` : a.name, key: true }));
    const assoc: Entity = {
      id,
      label: `${A.label}_${B.label}`.replace(/ /g, "_"),
      attrs: [...keyA, ...keyB.filter((k) => !keyA.some((x) => x.name === k.name)), ...r.attrs],
      assoc: true,
    };
    entities.push(assoc);
    byId.set(id, assoc);
    relations.push({ id: `${r.id}_a`, label: names.a, a: r.a, cardA: r.cardA, b: id, cardB: { min: "1", max: "1" }, attrs: [] });
    relations.push({ id: `${r.id}_b`, label: names.b, a: id, cardA: { min: "1", max: "1" }, b: r.b, cardB: r.cardB, attrs: [] });
  }

  // keep the associative entity between the two it links (helps chain layout)
  return { ...d, entities, relations };
}
