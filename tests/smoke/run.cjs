// Smoke test: runs the BUILT plugin (main.js) against a stub of Obsidian's API in happy-dom.
// Checks that it loads, renders blocks, hover, buttons, live preview, settings and commands.
// Run with: npm run test:smoke
const { Window } = require("happy-dom");
const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, DOMParser: win.DOMParser });
Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: async (t) => (globalThis.__clip = t) } }, configurable: true });
// Obsidian's HTMLElement helpers
const P = win.HTMLElement.prototype;
P.createEl = function (tag, o = {}) { const e = document.createElement(tag); if (o.cls) e.className = o.cls; if (o.text) e.textContent = o.text; if (o.attr) for (const k in o.attr) e.setAttribute(k, o.attr[k]); this.appendChild(e); return e; };
P.createDiv = function (o) { return this.createEl("div", o); };
P.createSpan = function (o) { return this.createEl("span", o); };
P.setText = function (t) { this.textContent = t; }; P.addClass = function (c) { this.classList.add(c); };
P.appendText = function (t) { this.appendChild(document.createTextNode(t)); }; P.empty = function () { this.innerHTML = ""; };
P.setAttr = function (k, v) { this.setAttribute(k, v); };
globalThis.activeDocument = document;
globalThis.createEl = (tag, o) => document.body.createEl(tag, o);
globalThis.createDiv = (o) => { const e = document.createElement("div"); if (o?.cls) e.className = o.cls; return e; };

// Load the built main.js with Obsidian's API replaced by small stubs
const Module = require("module");
const path = require("path");
const fs = require("fs");
const stubs = { obsidian: "./obsidian-stub.cjs", "@codemirror/view": "./codemirror-stub.cjs" };
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  if (stubs[req]) return origLoad.call(this, path.join(__dirname, stubs[req]), parent, isMain);
  return origLoad.call(this, req, parent, isMain);
};
const mainPath = path.join(__dirname, "../../main.js");
if (!fs.existsSync(mainPath)) { console.error("main.js not found: run npm run build first"); process.exit(1); }
const m = new Module(mainPath, module);
m.filename = mainPath;
m.paths = Module._nodeModulePaths(path.dirname(mainPath));
m._compile(fs.readFileSync(mainPath, "utf8"), mainPath);
const obs = require("obsidian");
const Plugin = m.exports.default;
const check = (ok, msg) => { console.log((ok ? "PASS " : "FAIL ") + msg); if (!ok) process.exitCode = 1; };

(async () => {
  // fake workspace with one markdown editor
  let text = "# note\n```er\nentity A: *id, nome\nentity B: *id\nA (1,1) R (0,N) B\n```\n";
  let cursorLine = 2;
  const editor = { getValue: () => text, getCursor: () => ({ line: cursorLine, ch: 0 }), getSelection: () => "", replaceSelection: (t) => (text += t), replaceRange: (t) => (text += t) };
  const md = Object.assign(new obs.MarkdownView(), { editor, file: { path: "folder/Note.md" } });
  const leaves = [];
  const app = {
    workspace: {
      getActiveViewOfType: () => md, getLeavesOfType: (t) => leaves.filter((l) => l.type === t),
      getRightLeaf: () => { const leaf = { app, type: null, async setViewState(s) { this.type = s.type; this.view = plugin.views[s.type](this); await this.view.onOpen(); } }; leaves.push(leaf); return leaf; },
      revealLeaf() {}, on: () => ({}),
    },
    fileManager: { getAvailablePathForAttachment: async (n) => "att/" + n },
    vault: { create: async (p, d) => (globalThis.__file = [p, d]), createBinary: async () => {} },
  };
  const plugin = new Plugin(app);
  await plugin.onload();
  check(typeof plugin.processors.er === "function", "registers the er code block processor");
  check(plugin.commands.map((c) => c.id).join() === "open-live-preview,insert-er-template,import-sql,copy-sql", "registers commands: " + plugin.commands.map((c) => c.id).join(", "));
  check(plugin.extensions.length === 1, "registers the editor listener for the live preview");

  // render a block
  const el = document.createElement("div");
  plugin.processors.er("entity Autori: *ID\nentity Titoli: *ID_T\nentity Case: *ID_C\nAutori (1,N) Scrive (1,N) Titoli\nTitoli (1,1) Pubblica (0,N) Case\nshow tables\nshow schema\nshow sql", el, { sourcePath: "Note.md" });
  check(el.querySelectorAll("svg").length === 2, "renders E-R diagram + table view as SVG");
  check(!!el.querySelector(".er-schema") && !!el.querySelector(".er-sql code"), "renders text schema and SQL");
  check(el.querySelector(".er-sql code").textContent.includes("CREATE TABLE Autori_Titoli"), "SQL contains the N:N table");
  const buttons = [...el.querySelectorAll(".er-toolbar button")].map((b) => b.textContent);
  check(buttons.includes("Copy SQL") && buttons.includes("Save PNG"), "toolbar buttons: " + [...new Set(buttons)].join(", "));

  // hover
  const svg = el.querySelector("svg");
  const node = svg.querySelector('[data-er-id="e:Autori"]');
  node.dispatchEvent(new win.Event("mouseenter"));
  const hl = svg.querySelectorAll(".er-hl").length, dim = svg.querySelectorAll("[data-er-ids]:not(.er-hl)").length;
  check(svg.classList.contains("er-hovering") && hl > 0 && dim > 0, `hover highlights ${hl} parts and dims ${dim}`);
  node.dispatchEvent(new win.Event("mouseleave"));
  check(!svg.classList.contains("er-hovering") && svg.querySelectorAll(".er-hl").length === 0, "hover clears on leave");

  // copy SQL button
  [...el.querySelectorAll(".er-toolbar button")].find((b) => b.textContent === "Copy SQL").click();
  await new Promise((r) => setTimeout(r, 10));
  check((globalThis.__clip || "").startsWith("-- Generated by Relata"), "Copy SQL puts CREATE TABLE on the clipboard");

  // errors still render
  const bad = document.createElement("div");
  plugin.processors.er("nonsense here\nentity A: *id", bad, { sourcePath: "x.md" });
  check(bad.querySelector(".er-errors")?.textContent.includes("can't understand"), "shows parse errors");

  // live preview
  await plugin.openPreview();
  const view = leaves[0].view;
  check(view.getDisplayText() === "Relata live preview", "opens the live preview panel");
  plugin.refreshPreview();
  check(view.contentEl.querySelector("svg") && view.contentEl.textContent.includes("Note · line 2"), "preview draws the block under the cursor");
  text = text.replace("entity B: *id", "entity B: *id, extra_attr");
  plugin.extensions[0].listener({ docChanged: true, selectionSet: false });
  check(view.contentEl.textContent.includes("extra_attr"), "preview updates while typing");
  cursorLine = 0;
  plugin.refreshPreview();
  check(view.contentEl.querySelector("svg"), "keeps the last diagram when the cursor leaves the block");

  // settings change redraws the preview (with the active view NOT being the note)
  {
    cursorLine = 2;
    plugin.refreshPreview();
    const before = view.contentEl.querySelectorAll("circle").length;
    const activeBefore = app.workspace.getActiveViewOfType;
    app.workspace.getActiveViewOfType = () => null; // e.g. focus in the settings window
    plugin.settings.attributes = false;
    await plugin.saveSettings();
    const after = view.contentEl.querySelectorAll("circle").length;
    check(before > 0 && after === 0, `settings change redraws the preview (attribute dots ${before} → ${after})`);
    plugin.settings.attributes = true;
    await plugin.saveSettings();
    app.workspace.getActiveViewOfType = activeBefore;
  }

  // settings
  plugin.tab.display();
  check(plugin.tab.containerEl.textContent.includes("Highlight on hover"), "settings tab renders");
  plugin.settings.hover = false; plugin.settings.toolbar = false;
  const plain = document.createElement("div");
  plugin.processors.er("entity A: *id", plain, { sourcePath: "x.md" });
  check(!plain.querySelector(".er-toolbar"), "toolbar setting hides the buttons");

  // import command: the cursor/selection is INSIDE a ```sql block (fences not selected)
  {
    let doc = ["intro", "```sql", "CREATE TABLE A (id INT PRIMARY KEY);", "CREATE TABLE B (id INT PRIMARY KEY, a INT NOT NULL REFERENCES A(id));", "```", "## next section"].join("\n");
    const lines = () => doc.split("\n");
    const offset = (p) => lines().slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.ch;
    const ed = {
      getValue: () => doc, getLine: (n) => lines()[n],
      getSelection: () => lines().slice(2, 4).join("\n"),
      getCursor: (w) => (w === "to" ? { line: 3, ch: lines()[3].length } : { line: 2, ch: 0 }),
      replaceRange: (t, from, to) => { doc = doc.slice(0, offset(from)) + t + doc.slice(offset(to)); },
      replaceSelection: () => { throw new Error("should replace the whole block"); },
    };
    plugin.commands.find((c) => c.id === "import-sql").editorCallback(ed);
    const fences = doc.split("\n").filter((l) => /^```/.test(l));
    check(!doc.includes("```sql") && fences.length === 2 && fences[0] === "```er", "import inside a sql block replaces the block, fences included");
    check(doc.endsWith("```\n## next section"), "the text after the block is left outside it");

    // only part of the block selected (e.g. left over from a search): the whole block is still converted
    doc = ["```sql", "CREATE TABLE A (id INT PRIMARY KEY);", "CREATE TABLE B (id INT PRIMARY KEY, a INT NOT NULL REFERENCES A(id));", "```"].join("\n");
    ed.getSelection = () => "CREATE TABLE A";
    ed.getCursor = (w) => (w === "to" ? { line: 1, ch: 14 } : { line: 1, ch: 0 });
    plugin.commands.find((c) => c.id === "import-sql").editorCallback(ed);
    check(doc.includes("entity A: *id INT") && doc.includes("entity B:") && doc.includes("B (1,1) R1"), "a partial selection inside a sql block still converts the whole block");

    // same block, nothing selected, cursor inside
    doc = ["```sql", "CREATE TABLE A (id INT PRIMARY KEY);", "```"].join("\n");
    ed.getSelection = () => "";
    ed.getCursor = () => ({ line: 1, ch: 3 });
    plugin.commands.find((c) => c.id === "import-sql").editorCallback(ed);
    check(doc.startsWith("```er\n") && doc.includes("entity A: *id INT") && !doc.includes("```sql"), "cursor in a sql block with no selection imports that block");
  }

  // import command with a selection
  editor.getLine = (n) => text.split("\n")[n] ?? "";
  editor.getSelection = () => "```sql\nCREATE TABLE A (id INT PRIMARY KEY);\nCREATE TABLE B (id INT PRIMARY KEY, a INT NOT NULL REFERENCES A(id));\n```";
  let replaced = "";
  editor.replaceSelection = (t) => (replaced = t);
  plugin.commands.find((c) => c.id === "import-sql").editorCallback(editor);
  check(replaced.startsWith("```er\n") && replaced.includes('B (1,1) R1 "Ha" (0,N) A'), "Import SQL replaces the selection with an er block");

  // copy-sql command availability
  cursorLine = 2;
  const cmd = plugin.commands.find((c) => c.id === "copy-sql");
  check(cmd.editorCheckCallback(true, editor) === true, "Copy SQL command is available inside a block");
  cursorLine = 0;
  check(cmd.editorCheckCallback(true, editor) === false, "…and hidden outside one");
})().catch((e) => { console.error("CRASH", e); process.exitCode = 1; });
