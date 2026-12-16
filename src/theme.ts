// Colour palettes. "obsidian" uses theme variables so the diagram follows the
// app theme live; "dark" / "light" are fixed colours used for exports and
// when a block sets `theme dark` / `theme light`.

export interface Palette {
  background: string | null; // null = transparent
  fill: string;              // entity / diamond / table body
  header: string;            // table header band
  assoc: string;             // associative entity fill
  stroke: string;            // E-R outlines and lines
  border: string;            // table card borders
  text: string;
  muted: string;
  font: string;
}

const MONO = `"JetBrains Mono", "Fira Code", "Cascadia Code", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`;

export const DARK: Palette = {
  background: "#000000",
  fill: "#0d1117",
  header: "#1b1f24",
  assoc: "#04170d",
  stroke: "#e6edf3",
  border: "#8b949e",
  text: "#e6edf3",
  muted: "#c9d1d9",
  font: MONO,
};

export const LIGHT: Palette = {
  background: "#ffffff",
  fill: "#ffffff",
  header: "#eef1f4",
  assoc: "#e3f4e8",
  stroke: "#1f2328",
  border: "#57606a",
  text: "#1f2328",
  muted: "#30363d",
  font: MONO,
};

export const OBSIDIAN: Palette = {
  background: null,
  fill: "var(--background-secondary, #0d1117)",
  header: "var(--background-modifier-border, #1b1f24)",
  assoc: "rgba(var(--color-green-rgb, 46, 160, 67), 0.14)",
  stroke: "var(--text-normal, #e6edf3)",
  border: "var(--text-faint, #8b949e)",
  text: "var(--text-normal, #e6edf3)",
  muted: "var(--text-muted, #c9d1d9)",
  font: `var(--font-monospace, ${MONO})`,
};

export function pick(theme: "auto" | "dark" | "light", forExport: boolean): Palette {
  if (theme === "dark") return DARK;
  if (theme === "light") return LIGHT;
  if (!forExport) return OBSIDIAN;
  const doc = typeof activeDocument !== "undefined" ? activeDocument : typeof document !== "undefined" ? document : undefined;
  const dark = !!doc && doc.body.classList.contains("theme-dark");
  return dark ? DARK : LIGHT;
}
