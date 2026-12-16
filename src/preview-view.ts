// Live preview: a side panel that redraws the ```er block under the cursor while you type.
import { ItemView, WorkspaceLeaf } from "obsidian";
import type ErDiagramsPlugin from "./main";
import { renderErBlock } from "./view";

export const VIEW_TYPE_ER_PREVIEW = "relata-live-preview";

export class ErPreviewView extends ItemView {
  private last = { path: "", source: "", start: -1 };
  private body!: HTMLElement;
  private status!: HTMLElement;

  constructor(leaf: WorkspaceLeaf, private plugin: ErDiagramsPlugin) {
    super(leaf);
  }

  getViewType() { return VIEW_TYPE_ER_PREVIEW; }
  getDisplayText() { return "Relata live preview"; }
  getIcon() { return "network"; }

  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass("er-preview");
    this.status = this.contentEl.createDiv({ cls: "er-preview-status" });
    this.body = this.contentEl.createDiv({ cls: "er-preview-body" });
    this.showHint();
    this.plugin.refreshPreview();
  }

  async onClose() {
    this.contentEl.empty();
  }

  private showHint() {
    this.status.setText("");
    this.body.empty();
    this.body.createDiv({ cls: "er-preview-hint", text: "Put the cursor inside an ```er block to see it here while you type." });
  }

  /** Redraw the last diagram (e.g. after the settings changed). */
  rerender() {
    if (this.last.source || this.last.start >= 0) this.update(this.last.path, { source: this.last.source, start: this.last.start }, true);
  }

  /** Called by the plugin with the block under the cursor (or null if there is none). */
  update(path: string, block: { source: string; start: number } | null, force = false) {
    if (!block) {
      // keep showing the last diagram of this note; reset when switching notes
      if (path !== this.last.path) { this.last = { path, source: "", start: -1 }; this.showHint(); }
      return;
    }
    if (!force && path === this.last.path && block.source === this.last.source && block.start === this.last.start) return;
    this.last = { path, source: block.source, start: block.start };
    const name = path.split("/").pop()?.replace(/\.md$/, "") ?? path;
    this.status.setText(`${name} · line ${block.start + 1}`);
    // render off-screen first, then swap, so the panel doesn't flicker
    const next = createDiv({ cls: "er-preview-body" });
    try {
      renderErBlock(block.source, next, { app: this.app, settings: this.plugin.settings, sourcePath: path });
    } catch (e) {
      next.createDiv({ cls: "er-errors", text: `Could not draw this block: ${(e as Error).message}` });
    }
    this.body.replaceWith(next);
    this.body = next;
  }
}
