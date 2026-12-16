// Finding ```er blocks in a note's text (used by the live preview and commands).

export interface ErBlock {
  start: number;  // line of the opening fence
  end: number;    // line of the closing fence (or last line if unclosed)
  source: string; // text between the fences
}

const OPEN = /^\s*(`{3,}|~{3,})\s*er\s*$/;

export function findErBlocks(text: string): ErBlock[] {
  const lines = text.split(/\r?\n/);
  const blocks: ErBlock[] = [];
  let fence: string | null = null;
  let other: string | null = null; // inside a non-er code block
  let start = 0;
  lines.forEach((line, i) => {
    if (fence) {
      const m = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) {
        blocks.push({ start, end: i, source: lines.slice(start + 1, i).join("\n") });
        fence = null;
      }
      return;
    }
    if (other) {
      const m = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
      if (m && m[1][0] === other[0] && m[1].length >= other.length) other = null;
      return;
    }
    const m = OPEN.exec(line);
    if (m) { fence = m[1]; start = i; return; }
    const o = /^\s*(`{3,}|~{3,})/.exec(line);
    if (o) other = o[1];
  });
  if (fence) blocks.push({ start, end: lines.length - 1, source: lines.slice(start + 1).join("\n") });
  return blocks;
}

/** The ```er block that contains the given line, if any. */
export function blockAt(text: string, line: number): ErBlock | undefined {
  return findErBlocks(text).find((b) => line >= b.start && line <= b.end);
}

/** Remove ```sql fences if the user selected a whole code block. */
export function stripFences(text: string): string {
  return text.replace(/^\s*(`{3,}|~{3,})[^\n]*\n/, "").replace(/\n\s*(`{3,}|~{3,})\s*$/, "");
}

export interface FencedBlock {
  start: number; // line of the opening fence
  end: number;   // line of the closing fence (or last line if unclosed)
  lang: string;  // info string, e.g. "sql"
  content: string;
}

/** Every fenced code block in the text, whatever its language. */
export function findFencedBlocks(text: string): FencedBlock[] {
  const lines = text.split(/\r?\n/);
  const out: FencedBlock[] = [];
  let open: { fence: string; start: number; lang: string } | null = null;
  lines.forEach((line, i) => {
    if (open) {
      const m = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
      if (m && m[1][0] === open.fence[0] && m[1].length >= open.fence.length) {
        out.push({ start: open.start, end: i, lang: open.lang, content: lines.slice(open.start + 1, i).join("\n") });
        open = null;
      }
      return;
    }
    const m = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
    if (m) open = { fence: m[1], start: i, lang: m[2].toLowerCase() };
  });
  if (open) {
    const o = open as { fence: string; start: number; lang: string };
    out.push({ start: o.start, end: lines.length - 1, lang: o.lang, content: lines.slice(o.start + 1).join("\n") });
  }
  return out;
}

/** The fenced block that contains lines from..to (fences included), if any. */
export function enclosingBlock(text: string, from: number, to: number): FencedBlock | undefined {
  return findFencedBlocks(text).find((b) => b.start <= from && b.end >= to);
}
