import { Editor, EditorPosition, MarkdownView, Notice, Plugin, WorkspaceLeaf, debounce } from "obsidian";
import { EditorView } from "@codemirror/view";
import { parse } from "./parser";
import { deriveSchema } from "./schema";
import { sqlToEr } from "./sql";
import { blockAt, enclosingBlock, stripFences } from "./blocks";
import { DEFAULT_SETTINGS, ErSettingTab, ErSettings, blockDefaults } from "./settings";
import { renderErBlock, sqlFor } from "./view";
import { ErPreviewView, VIEW_TYPE_ER_PREVIEW } from "./preview-view";
import { SqlImportModal } from "./import-modal";

const TEMPLATE = [
  "```er",
  "entity Autore: *ID_Autore, Cognome, Nome",
  "entity Libro: *ID_Titolo, Titolo, Prezzo DECIMAL(8,2)",
  'entity CasaEd "Casa editrice": *ID_CasaEd, Ragione_Sociale',
  "Autore (1,N) Scrive (1,N) Libro",
  "Libro (1,1) Pubblica (0,N) CasaEd",
  "",
  "# weak Esame by Studente: *Numero      # weak entity",
  "# isa Persona: Studente, Docente (t,e)  # generalization",
  "# Indirizzo{Via, CAP}, Telefono (0,N)   # composite / multivalued attributes",
  "# restructure / show tables / show schema / show sql",
  "# attributes off / direction right / theme dark / theme light",
  "```",
  "",
].join("\n");

export default class ErDiagramsPlugin extends Plugin {
  settings: ErSettings = { ...DEFAULT_SETTINGS };

  async onload() {
    await this.loadSettings();
    this.addSettingTab(new ErSettingTab(this.app, this));

    this.registerMarkdownCodeBlockProcessor("er", (src, el, ctx) =>
      renderErBlock(src, el, { app: this.app, settings: this.settings, sourcePath: ctx.sourcePath }));

    // ---- live preview ----
    this.registerView(VIEW_TYPE_ER_PREVIEW, (leaf) => new ErPreviewView(leaf, this));
    this.addRibbonIcon("network", "Open Relata live preview", () => void this.openPreview());
    this.addCommand({ id: "open-live-preview", name: "Open live preview", callback: () => void this.openPreview() });
    this.registerEditorExtension(EditorView.updateListener.of((u) => {
      if (u.docChanged || u.selectionSet) this.refreshPreview();
    }));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.refreshPreview()));

    // ---- commands ----
    this.addCommand({
      id: "insert-er-template",
      name: "Insert ER diagram template",
      editorCallback: (editor: Editor) => editor.replaceSelection(TEMPLATE),
    });
    this.addCommand({
      id: "import-sql",
      name: "Import SQL as ER diagram",
      editorCallback: (editor: Editor) => {
        const selected = editor.getSelection();
        const from = editor.getCursor("from").line, to = editor.getCursor("to").line;
        // the cursor or a selection inside a ```sql block converts the WHOLE block and replaces it,
        // fences included (a partial selection, e.g. left by search, would lose the rest of the SQL)
        const block = enclosingBlock(editor.getValue(), from, to);
        const inSql = block && block.lang !== "er" && (selected.trim() || block.lang === "sql");
        if (inSql) {
          this.insertImported(editor, block.content, { from: { line: block.start, ch: 0 }, to: { line: block.end, ch: editor.getLine(block.end).length } });
        } else if (selected.trim()) this.insertImported(editor, selected, "selection");
        else new SqlImportModal(this.app, (sql) => this.insertImported(editor, sql, "cursor")).open();
      },
    });
    this.addCommand({
      id: "copy-sql",
      name: "Copy SQL of the ER block at the cursor",
      editorCheckCallback: (checking, editor: Editor) => {
        const block = blockAt(editor.getValue(), editor.getCursor().line);
        if (!block) return false;
        if (!checking) {
          const sql = sqlFor(deriveSchema(parse(block.source, blockDefaults(this.settings))), this.settings);
          void navigator.clipboard.writeText(sql).then(() => new Notice("CREATE TABLE statements copied"));
        }
        return true;
      },
    });
  }

  onunload() {
    // Obsidian closes our views itself
  }

  private insertImported(editor: Editor, sql: string, where: "selection" | "cursor" | { from: EditorPosition; to: EditorPosition }) {
    const { text, warnings } = sqlToEr(stripFences(sql), { relationshipName: this.settings.importRelationshipName });
    const block = "```er\n" + text + "```";
    if (where === "selection") editor.replaceSelection(block + "\n");
    else if (where === "cursor") editor.replaceRange(block + "\n", editor.getCursor());
    else editor.replaceRange(block, where.from, where.to);
    if (warnings.length) new Notice(`Imported with ${warnings.length} warning(s):\n` + warnings.slice(0, 5).join("\n"), 8000);
    else new Notice("SQL imported");
  }

  // ---- live preview plumbing ----

  async openPreview() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_ER_PREVIEW)[0];
    if (existing) { await this.app.workspace.revealLeaf(existing); return; }
    const leaf: WorkspaceLeaf | null = this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    await leaf.setViewState({ type: VIEW_TYPE_ER_PREVIEW, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  private previewViews(): ErPreviewView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE_ER_PREVIEW)
      .map((l) => l.view).filter((v): v is ErPreviewView => v instanceof ErPreviewView);
  }

  /** Redraws the preview from the block under the cursor (debounced while typing). */
  refreshPreview = debounce((force: boolean = false) => {
    const views = this.previewViews();
    if (views.length === 0) return;
    const md = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!md || !md.file) return; // focus is in the preview itself or another view: keep what's shown
    const block = blockAt(md.editor.getValue(), md.editor.getCursor().line);
    for (const v of views) v.update(md.file.path, block ? { source: block.source, start: block.start } : null, force);
  }, 120, true);

  // ---- settings ----

  async loadSettings() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<ErSettings> | null) };
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.redrawAll();
  }

  /** Redraw every diagram after a settings change (debounced: text fields save on each key). */
  private redrawAll = debounce(() => {
    for (const v of this.previewViews()) v.rerender();
    // Live Preview caches rendered code blocks, so rebuild the open notes' views
    this.app.workspace.getLeavesOfType("markdown").forEach((leaf) => {
      const l = leaf as WorkspaceLeaf & { rebuildView?: () => void };
      if (typeof l.rebuildView === "function") l.rebuildView();
      else if (leaf.view instanceof MarkdownView) leaf.view.previewMode?.rerender(true);
    });
  }, 400, true);
}
