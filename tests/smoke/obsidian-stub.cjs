// Minimal stand-in for Obsidian's API, enough to run the plugin.
const log = (globalThis.__log = []);
class Component { registerEvent() {} registerDomEvent() {} register() {} }
class Plugin extends Component {
  constructor(app) { super(); this.app = app; this.processors = {}; this.commands = []; this.views = {}; this.extensions = []; }
  async loadData() { return globalThis.__saved || null; }
  async saveData(d) { globalThis.__saved = d; }
  addSettingTab(t) { this.tab = t; }
  registerMarkdownCodeBlockProcessor(lang, fn) { this.processors[lang] = fn; }
  registerView(type, fn) { this.views[type] = fn; }
  addRibbonIcon() {}
  addCommand(c) { this.commands.push(c); }
  registerEditorExtension(e) { this.extensions.push(e); }
}
class ItemView extends Component { constructor(leaf) { super(); this.leaf = leaf; this.contentEl = document.createElement("div"); this.app = leaf.app; } }
class MarkdownView {}
class Notice { constructor(m) { log.push("notice: " + m); } }
class Modal { constructor(app) { this.app = app; this.contentEl = document.createElement("div"); this.titleEl = document.createElement("div"); } open() { this.onOpen(); } close() { this.onClose && this.onClose(); } }
class PluginSettingTab { constructor(app, plugin) { this.app = app; this.plugin = plugin; this.containerEl = document.createElement("div"); } }
class Setting {
  constructor(el) { this.el = el.createDiv(); }
  setName(n) { this.el.createDiv({ text: n }); return this; } setDesc() { return this; } setHeading() { return this; }
  _ctl() { const c = { setValue: () => c, onChange: (f) => { c.f = f; return c; }, addOptions: () => c, setPlaceholder: () => c, setButtonText: () => c, setCta: () => c, onClick: () => c }; return c; }
  addDropdown(f) { f(this._ctl()); return this; } addToggle(f) { f(this._ctl()); return this; } addText(f) { f(this._ctl()); return this; } addButton(f) { f(this._ctl()); return this; }
}
function debounce(fn) { const d = (...a) => fn(...a); d.cancel = () => {}; return d; }
module.exports = { Plugin, ItemView, MarkdownView, Notice, Modal, PluginSettingTab, Setting, debounce };
