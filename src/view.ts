// Renders one ```er block into an element. Shared by the code block
// processor and the live preview panel.
import { App, Notice } from "obsidian";
import { Diagram, parse } from "./parser";
import { layout } from "./layout";
import { renderSvg } from "./render";
import { deriveSchema, schemaToText, Schema } from "./schema";
import { restructure } from "./restructure";
import { renderTables } from "./tables";
import { schemaToSql } from "./sql";
import { pick } from "./theme";
import { attachHover } from "./hover";
import { blockDefaults, ErSettings } from "./settings";

export interface RenderContext {
  app: App;
  settings: ErSettings;
  sourcePath: string;
}

export function sqlFor(schema: Schema, s: ErSettings): string {
  return schemaToSql(schema, { dialect: s.sqlDialect, defaultType: s.sqlDefaultType, inferTypes: s.sqlInferTypes });
}

export function renderErBlock(src: string, el: HTMLElement, ctx: RenderContext) {
  const diagram = parse(src, blockDefaults(ctx.settings));
  const o = diagram.options;
  const root = el.createDiv({ cls: "er-diagram" });

  if (diagram.errors.length) {
    const box = root.createDiv({ cls: "er-errors" });
    diagram.errors.forEach((e) => box.createDiv({ text: e }));
  }

  const schema = deriveSchema(diagram);
  const sql = () => sqlFor(schema, ctx.settings);

  if (o.diagram) {
    const names = { a: ctx.settings.restructureA, b: ctx.settings.restructureB };
    const drawn: Diagram = o.restructure ? restructure(diagram, names) : diagram;
    const l = layout(drawn);
    figure(root, renderSvg(l, pick(o.theme, false)), () => renderSvg(l, pick(o.theme, true)), "er-diagram", ctx, sql);
  }
  if (o.tables) {
    figure(root, renderTables(schema, pick(o.theme, false)), () => renderTables(schema, pick(o.theme, true)), "er-tables", ctx, sql);
  }
  if (o.schema) renderSchema(root, schema, ctx);
  if (o.sql) renderSql(root, sql(), ctx);
  if (!o.schema) schema.warnings.forEach((w) => root.createDiv({ cls: "er-errors", text: w }));
}

/** One SVG figure with its own Copy / Save buttons. */
function figure(root: HTMLElement, svgText: string, exportSvg: () => string, name: string, ctx: RenderContext, sql: () => string) {
  const fig = root.createDiv({ cls: "er-figure" });
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const svg = activeDocument.importNode(doc.documentElement, true) as unknown as SVGElement;
  fig.createDiv({ cls: "er-canvas" }).appendChild(svg);
  if (ctx.settings.hover) attachHover(svg);
  if (!ctx.settings.toolbar) return;

  const bar = fig.createDiv({ cls: "er-toolbar" });
  button(bar, "Copy SVG", async () => {
    await navigator.clipboard.writeText(exportSvg());
    new Notice("Copied as SVG");
  });
  button(bar, "Save SVG", async () => {
    const path = await ctx.app.fileManager.getAvailablePathForAttachment(`${name}.svg`, ctx.sourcePath);
    await ctx.app.vault.create(path, exportSvg());
    new Notice(`Saved ${path}`);
  });
  button(bar, "Save PNG", async () => {
    const png = await svgToPng(exportSvg(), 2);
    const path = await ctx.app.fileManager.getAvailablePathForAttachment(`${name}.png`, ctx.sourcePath);
    await ctx.app.vault.createBinary(path, png);
    new Notice(`Saved ${path}`);
  });
  button(bar, "Copy SQL", async () => {
    await navigator.clipboard.writeText(sql());
    new Notice("CREATE TABLE statements copied");
  });
}

function renderSchema(root: HTMLElement, s: Schema, ctx: RenderContext) {
  const wrap = root.createDiv({ cls: "er-schema" });
  wrap.createDiv({ cls: "er-schema-title", text: "Schema logico" });
  for (const t of s.tables) {
    const line = wrap.createDiv({ cls: "er-schema-row" });
    line.createSpan({ cls: "er-schema-table", text: t.name });
    line.appendText(" (");
    t.columns.forEach((c, i) => {
      if (i > 0) line.appendText(", ");
      const span = line.createSpan({ text: c.name });
      if (c.pk) span.addClass("er-pk");
      if (c.fk) {
        span.addClass("er-fk");
        span.setAttr("title", `FK → ${c.fk}`);
      }
    });
    line.appendText(")");
  }
  const legend = wrap.createDiv({ cls: "er-schema-legend" });
  legend.createSpan({ cls: "er-pk", text: "sottolineato" });
  legend.appendText(" = chiave primaria   ");
  legend.createSpan({ cls: "er-fk", text: "corsivo" });
  legend.appendText(" = chiave esterna");
  const fks = s.tables.flatMap((t) => t.columns.filter((c) => c.fk).map((c) => `${t.name}.${c.name} → ${c.fk}`));
  if (fks.length) wrap.createDiv({ cls: "er-schema-fks", text: "FK: " + fks.join(";  ") });
  s.warnings.forEach((w) => wrap.createDiv({ cls: "er-errors", text: w }));
  if (!ctx.settings.toolbar) return;
  const bar = wrap.createDiv({ cls: "er-toolbar" });
  button(bar, "Copy schema", async () => {
    await navigator.clipboard.writeText(schemaToText(s));
    new Notice("Relational schema copied");
  });
}

function renderSql(root: HTMLElement, sql: string, ctx: RenderContext) {
  const wrap = root.createDiv({ cls: "er-sql" });
  wrap.createEl("pre").createEl("code", { cls: "language-sql", text: sql });
  if (!ctx.settings.toolbar) return;
  const bar = wrap.createDiv({ cls: "er-toolbar" });
  button(bar, "Copy SQL", async () => {
    await navigator.clipboard.writeText(sql);
    new Notice("CREATE TABLE statements copied");
  });
}

function button(parent: HTMLElement, label: string, onClick: () => Promise<void>) {
  const b = parent.createEl("button", { text: label });
  b.addEventListener("click", () => {
    onClick().catch((e: unknown) => new Notice(`Relata: ${e instanceof Error ? e.message : String(e)}`));
  });
}

function svgToPng(svg: string, scale: number): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    img.onload = () => {
      const canvas = createEl("canvas");
      canvas.width = Math.ceil(img.width * scale);
      canvas.height = Math.ceil(img.height * scale);
      const g = canvas.getContext("2d")!;
      g.scale(scale, scale);
      g.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => {
        if (b) void b.arrayBuffer().then(resolve, reject);
        else reject(new Error("PNG export failed"));
      }, "image/png");
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not render SVG")); };
    img.src = url;
  });
}
