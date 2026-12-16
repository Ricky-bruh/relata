import { App, PluginSettingTab, Setting } from "obsidian";
import type ErDiagramsPlugin from "./main";
import { IsaStrategy, Options } from "./parser";
import { Dialect } from "./sql";

export interface ErSettings {
  // defaults for every ```er block (a block can still override them)
  theme: Options["theme"];
  direction: Options["direction"];
  uppercase: boolean;
  attributes: boolean;
  isa: IsaStrategy;
  // restructure
  restructureA: string;
  restructureB: string;
  // SQL
  sqlDialect: Dialect;
  sqlDefaultType: string;
  sqlInferTypes: boolean;
  importRelationshipName: string;
  // interaction
  hover: boolean;
  toolbar: boolean;
}

export const DEFAULT_SETTINGS: ErSettings = {
  theme: "auto",
  direction: "auto",
  uppercase: true,
  attributes: true,
  isa: "split",
  restructureA: "Partecipa",
  restructureB: "Riguarda",
  sqlDialect: "mysql",
  sqlDefaultType: "VARCHAR(100)",
  sqlInferTypes: true,
  importRelationshipName: "Ha",
  hover: true,
  toolbar: true,
};

/** The parts of the settings that act as block defaults. */
export function blockDefaults(s: ErSettings): Partial<Options> {
  return { theme: s.theme, direction: s.direction, uppercase: s.uppercase, attributes: s.attributes, isa: s.isa };
}

export class ErSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: ErDiagramsPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    const s = this.plugin.settings;
    const save = async () => { await this.plugin.saveSettings(); };
    containerEl.empty();

    new Setting(containerEl).setName("Diagram defaults").setHeading();
    containerEl.createEl("p", { cls: "setting-item-description", text: "Used by every er block. A block can still override them, e.g. with \"theme dark\" or \"attributes off\"." });

    new Setting(containerEl).setName("Theme")
      .setDesc("Auto follows the Obsidian theme. Exports use dark or light to match.")
      .addDropdown((d) => d.addOptions({ auto: "Auto", dark: "Dark", light: "Light" }).setValue(s.theme)
        .onChange(async (v) => { s.theme = v as ErSettings["theme"]; await save(); }));

    new Setting(containerEl).setName("Direction of simple chains")
      .addDropdown((d) => d.addOptions({ auto: "Top to bottom", right: "Left to right" }).setValue(s.direction === "down" ? "auto" : s.direction)
        .onChange(async (v) => { s.direction = v as ErSettings["direction"]; await save(); }));

    new Setting(containerEl).setName("Entity names in capitals")
      .addToggle((t) => t.setValue(s.uppercase).onChange(async (v) => { s.uppercase = v; await save(); }));

    new Setting(containerEl).setName("Show attributes")
      .addToggle((t) => t.setValue(s.attributes).onChange(async (v) => { s.attributes = v; await save(); }));

    new Setting(containerEl).setName("Generalizations (isa) in the schema")
      .setDesc("Split: one table per entity. Up: everything in the parent's table. Down: only the children's tables (total generalizations only).")
      .addDropdown((d) => d.addOptions({ split: "Split (one table each)", up: "Collapse up (parent)", down: "Collapse down (children)" }).setValue(s.isa)
        .onChange(async (v) => { s.isa = v as IsaStrategy; await save(); }));

    new Setting(containerEl).setName("Restructuring").setHeading();
    new Setting(containerEl).setName("Relationship names")
      .setDesc("Names used when restructure replaces an N:N relationship: A — first — A_B — second — B.")
      .addText((t) => t.setPlaceholder("Partecipa").setValue(s.restructureA).onChange(async (v) => { s.restructureA = v || "Partecipa"; await save(); }))
      .addText((t) => t.setPlaceholder("Riguarda").setValue(s.restructureB).onChange(async (v) => { s.restructureB = v || "Riguarda"; await save(); }));

    new Setting(containerEl).setName("SQL").setHeading();
    new Setting(containerEl).setName("Dialect")
      .setDesc("Only changes how unusual names (spaces, accents) are quoted.")
      .addDropdown((d) => d.addOptions({ mysql: "MySQL / MariaDB", postgresql: "PostgreSQL", sqlite: "SQLite", standard: "Standard SQL" }).setValue(s.sqlDialect)
        .onChange(async (v) => { s.sqlDialect = v as Dialect; await save(); }));

    new Setting(containerEl).setName("Guess column types from names")
      .setDesc("ID_… → INT, Prezzo → DECIMAL(10,2), Data… → DATE, CF → CHAR(16)… A type written in the diagram always wins.")
      .addToggle((t) => t.setValue(s.sqlInferTypes).onChange(async (v) => { s.sqlInferTypes = v; await save(); }));

    new Setting(containerEl).setName("Default column type")
      .addText((t) => t.setPlaceholder("VARCHAR(100)").setValue(s.sqlDefaultType).onChange(async (v) => { s.sqlDefaultType = v.trim() || "VARCHAR(100)"; await save(); }));

    new Setting(containerEl).setName("Relationship name for SQL import")
      .setDesc("SQL has no relationship names, so imported ones get this label (rename them afterwards).")
      .addText((t) => t.setPlaceholder("Ha").setValue(s.importRelationshipName).onChange(async (v) => { s.importRelationshipName = v; await save(); }));

    new Setting(containerEl).setName("Interaction").setHeading();
    new Setting(containerEl).setName("Highlight on hover")
      .setDesc("Pointing at an entity, relationship or table highlights what it's connected to.")
      .addToggle((t) => t.setValue(s.hover).onChange(async (v) => { s.hover = v; await save(); }));
    new Setting(containerEl).setName("Show buttons under diagrams")
      .setDesc("Copy SVG, Save PNG, Copy SQL… They only appear while hovering.")
      .addToggle((t) => t.setValue(s.toolbar).onChange(async (v) => { s.toolbar = v; await save(); }));
  }
}
