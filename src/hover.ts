// Hover highlighting: pointing at an entity, relationship or table card
// highlights it and everything connected to it, and dims the rest.
//
// The SVG marks every drawn element with data-er-ids="<shape ids it belongs to>",
// and every shape group with data-er-id / data-er-nbr (its neighbours).

export function attachHover(svg: SVGElement) {
  const parts = Array.from(svg.querySelectorAll<SVGElement>("[data-er-ids]"));
  const idsOf = new Map(parts.map((el) => [el, (el.getAttribute("data-er-ids") || "").split(" ").filter(Boolean)]));

  const highlight = (id: string, nbr: string[]) => {
    const set = new Set([id, ...nbr]);
    svg.classList.add("er-hovering");
    for (const el of parts) {
      const ids = idsOf.get(el)!;
      // everything touching the hovered shape, plus the neighbours themselves
      const on = ids.includes(id) || ids.every((x) => set.has(x));
      el.classList.toggle("er-hl", on);
    }
  };
  const clear = () => {
    svg.classList.remove("er-hovering");
    for (const el of parts) el.classList.remove("er-hl");
  };

  for (const node of Array.from(svg.querySelectorAll<SVGElement>("[data-er-id]"))) {
    const id = node.getAttribute("data-er-id")!;
    const nbr = (node.getAttribute("data-er-nbr") || "").split(" ").filter(Boolean);
    node.addEventListener("mouseenter", () => highlight(id, nbr));
    node.addEventListener("mouseleave", clear);
  }
}
