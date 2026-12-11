/**
 * A small Markdown reader for AI replies (the same file lives on the web: FrontDS/src/lib/markdown.ts).
 * Handles what assistants actually write: headings, paragraphs, bullet / numbered lists, quotes, rules, tables,
 * fenced code, and inline **bold**, *italic*, ~~strike~~, `code` and links. Safe while a reply is still streaming:
 * an unfinished code fence is shown as code until it closes. Produces plain data — no HTML is ever injected.
 */

export type Inline =
  | { t: "text"; v: string }
  | { t: "bold"; c: Inline[] }
  | { t: "italic"; c: Inline[] }
  | { t: "strike"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; c: Inline[] };

export type Block =
  | { t: "heading"; level: 1 | 2 | 3 | 4; c: Inline[] }
  | { t: "para"; c: Inline[] }
  | { t: "list"; ordered: boolean; start: number; items: Inline[][] }
  | { t: "quote"; c: Inline[] }
  | { t: "hr" }
  | { t: "code"; lang: string; v: string; open: boolean }
  | { t: "table"; head: Inline[][]; rows: Inline[][][] };

const FENCE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*[-*+•]\s+(.*)$/;
const NUMBERED = /^\s*(\d{1,4})[.)]\s+(.*)$/;
const HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => inline(c.trim()));

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ t: "para", c: inline(para.join("\n")) });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(FENCE);
    if (fence) {
      flush();
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && !new RegExp(`^\\s*${fence[1]}\\s*$`).test(lines[j])) body.push(lines[j++]);
      out.push({ t: "code", lang: fence[2].toLowerCase(), v: body.join("\n"), open: j >= lines.length });
      i = j;
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const h = line.match(HEADING);
    if (h) { flush(); out.push({ t: "heading", level: Math.min(4, h[1].length) as 1 | 2 | 3 | 4, c: inline(h[2]) }); continue; }
    if (HR.test(line)) { flush(); out.push({ t: "hr" }); continue; }
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      flush();
      const head = cells(line);
      const rows: Inline[][][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].includes("|") && lines[j].trim()) rows.push(cells(lines[j++]));
      out.push({ t: "table", head, rows });
      i = j - 1;
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const body: string[] = [];
      let j = i;
      while (j < lines.length && /^\s*>/.test(lines[j])) body.push(lines[j++].replace(/^\s*>\s?/, ""));
      out.push({ t: "quote", c: inline(body.join("\n")) });
      i = j - 1;
      continue;
    }
    const b = line.match(BULLET);
    const n = !b && line.match(NUMBERED);
    if (b || n) {
      flush();
      const ordered = !!n;
      const items: string[] = [];
      let j = i;
      while (j < lines.length) {
        const m = ordered ? lines[j].match(NUMBERED) : lines[j].match(BULLET);
        if (m) { items.push(ordered ? m[2] : m[1]); j++; continue; }
        // an indented line continues the previous item; a blank line followed by another item keeps the list going
        if (items.length && /^\s{2,}\S/.test(lines[j])) { items[items.length - 1] += "\n" + lines[j].trim(); j++; continue; }
        if (!lines[j].trim() && j + 1 < lines.length && (ordered ? NUMBERED : BULLET).test(lines[j + 1])) { j++; continue; }
        break;
      }
      out.push({ t: "list", ordered, start: n ? Number(n[1]) : 1, items: items.map((s) => inline(s)) });
      i = j - 1;
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

// Inline: `code` first (nothing inside it is formatted), then links, bold, strike, italic, bare URLs.
const INLINE = /(`+)([^`]+?)\1|\[([^\]\n]+)\]\(\s*(https?:\/\/[^\s)]+|mailto:[^\s)]+)\s*\)|\*\*([^*\n](?:[^*]|\*(?!\*))*?)\*\*|__([^_\n]+?)__|~~([^~\n]+?)~~|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\*)|(?<![\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

export function inline(src: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of src.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: "text", v: src.slice(last, at) });
    if (m[2] !== undefined) out.push({ t: "code", v: m[2] });
    else if (m[3] !== undefined) out.push({ t: "link", href: m[4], c: inline(m[3]) });
    else if (m[5] !== undefined || m[6] !== undefined) out.push({ t: "bold", c: inline(m[5] ?? m[6]) });
    else if (m[7] !== undefined) out.push({ t: "strike", c: inline(m[7]) });
    else if (m[8] !== undefined || m[9] !== undefined) out.push({ t: "italic", c: inline(m[8] ?? m[9]) });
    else if (m[10] !== undefined) out.push({ t: "link", href: m[10], c: [{ t: "text", v: m[10] }] });
    last = at + m[0].length;
  }
  if (last < src.length) out.push({ t: "text", v: src.slice(last) });
  return out;
}

/** Plain text of a reply (for copying without the Markdown marks). */
export function plainText(src: string): string {
  return src.replace(/^```.*$/gm, "").replace(/\*\*|__|~~|`/g, "").trim();
}
