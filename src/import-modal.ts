// Modal to paste CREATE TABLE statements and turn them into an ```er block.
import { App, Modal, Notice, Setting } from "obsidian";

export class SqlImportModal extends Modal {
  private sql = "";

  constructor(app: App, private onImport: (sql: string) => void) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    this.titleEl.setText("Import SQL as ER diagram");
    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: "Paste CREATE TABLE (and ALTER TABLE … ADD FOREIGN KEY) statements. Primary and foreign keys become entities, relationships, weak entities and generalizations.",
    });
    const area = contentEl.createEl("textarea", { cls: "er-import-sql", attr: { rows: "14", spellcheck: "false", placeholder: "CREATE TABLE Autori (\n  ID_Autore INT PRIMARY KEY,\n  Cognome VARCHAR(50)\n);" } });
    area.addEventListener("input", () => (this.sql = area.value));
    area.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.submit(); }
    });
    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) => b.setButtonText("Import").setCta().onClick(() => this.submit()));
    window.setTimeout(() => area.focus(), 0);
  }

  private submit() {
    if (!this.sql.trim()) { new Notice("Paste some SQL first"); return; }
    this.onImport(this.sql);
    this.close();
  }

  onClose() {
    this.contentEl.empty();
  }
}
