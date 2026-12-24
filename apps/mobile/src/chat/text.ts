// What people type, turned into something to draw. Pure functions: no React Native here, so tests can run them.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'bold' | 'italic' | 'strike'; children: Inline[] }
  | { kind: 'code'; text: string; block: boolean }
  | { kind: 'link'; text: string; url: string }
  | { kind: 'mention'; text: string; userId: number };

export type MentionTarget = { id: number; username: string; label: string };

const WORD = /[\p{L}\p{N}_]/u;
const isWord = (char: string | undefined): boolean => char !== undefined && WORD.test(char);
const isSpace = (char: string | undefined): boolean => char === undefined || /\s/.test(char);

const MARKS = { '*': 'bold', _: 'italic', '~': 'strike' } as const;
const URL_START = /(?:https?:\/\/|www\.)[^\s<>"]+|[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)+/iy;

/** A full stop or a bracket after a link belongs to the sentence, not to the link. */
function trimUrl(raw: string): string {
  let url = raw;
  while (url) {
    const last = url[url.length - 1];
    if (/[.,;:!?'"*_~»”’…]/.test(last)) url = url.slice(0, -1);
    else if (last === ')' && url.split('(').length < url.split(')').length) url = url.slice(0, -1);
    else if (last === ']' && url.split('[').length < url.split(']').length) url = url.slice(0, -1);
    else return url;
  }
  return url;
}

/** Only addresses that are safe to hand to the system. */
export function safeUrl(text: string): string | null {
  if (/^https?:\/\/[^\s/]/i.test(text)) return text;
  if (/^www\.[^\s.]+\./i.test(text)) return `https://${text}`;
  if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(text)) return `mailto:${text}`;
  return null;
}

/** Where the mark opened at `start` closes, or -1. It hugs its words and does not cross a line. */
function closing(text: string, start: number, mark: string): number {
  if (isSpace(text[start + 1]) || text[start + 1] === mark) return -1;
  for (let i = start + 2; i < text.length && text[i] !== '\n'; i++) {
    if (text[i] === mark && !isSpace(text[i - 1]) && !isWord(text[i + 1])) return i;
  }
  return -1;
}

export function parseText(text: string, mentions: readonly MentionTarget[] = [], depth = 0): Inline[] {
  const out: Inline[] = [];
  let plain = '';
  const push = (node: Inline) => {
    if (plain) out.push({ kind: 'text', text: plain });
    plain = '';
    out.push(node);
  };
  for (let i = 0; i < text.length;) {
    const char = text[i];
    const before = text[i - 1];
    if (char === '`') {
      const block = text.startsWith('```', i);
      const fence = block ? '```' : '`';
      const end = text.indexOf(fence, i + fence.length);
      const code = end > 0 ? text.slice(i + fence.length, end) : '';
      if (code.trim() && (block || !code.includes('\n'))) {
        push({ kind: 'code', text: block ? code.replace(/^\n|\n$/g, '') : code, block });
        i = end + fence.length;
        continue;
      }
    }
    if (char in MARKS && depth < 3 && !isWord(before)) {
      const end = closing(text, i, char);
      if (end > 0) {
        push({ kind: MARKS[char as keyof typeof MARKS], children: parseText(text.slice(i + 1, end), mentions, depth + 1) });
        i = end + 1;
        continue;
      }
    }
    if (char === '@' && !isWord(before)) {
      const name = /^@(\w{3,20})/.exec(text.slice(i, i + 22))?.[1];
      const target = name && mentions.find((m) => m.username.toLowerCase() === name.toLowerCase());
      if (target) {
        push({ kind: 'mention', text: `@${target.label}`, userId: target.id });
        i += name.length + 1;
        continue;
      }
    }
    if (!isWord(before)) {
      URL_START.lastIndex = i;
      const raw = URL_START.exec(text)?.[0];
      const shown = raw ? trimUrl(raw) : '';
      const url = shown ? safeUrl(shown) : null;
      if (url) {
        push({ kind: 'link', text: shown, url });
        i += shown.length;
        continue;
      }
    }
    plain += char;
    i += 1;
  }
  if (plain) out.push({ kind: 'text', text: plain });
  return out;
}

/** Text without its formatting marks, for quotes and one-line previews. */
export function plainText(text: string): string {
  const flat = (nodes: Inline[]): string => nodes.map((n) => ('children' in n ? flat(n.children) : n.text)).join('');
  return flat(parseText(text));
}

// --- Emoji -------------------------------------------------------------------------------

// Ranges instead of \p{Extended_Pictographic}: some JavaScript engines on phones reject that at start.
const RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x1f000, 0x1f1e5], [0x1f200, 0x1f3fa], [0x1f400, 0x1faff], [0x2600, 0x27bf], [0x2300, 0x23ff], [0x2b00, 0x2bff],
  [0x2190, 0x21ff], [0x25a0, 0x25ff], [0x2934, 0x2935],
];
const SINGLES = new Set([0xa9, 0xae, 0x203c, 0x2049, 0x2122, 0x2139, 0x3030, 0x303d, 0x3297, 0x3299, 0x24c2]);
const VS16 = 0xfe0f;
const JOINER = 0x200d;
const isFlagLetter = (c: number | undefined) => c !== undefined && c >= 0x1f1e6 && c <= 0x1f1ff;
const isTone = (c: number | undefined) => c !== undefined && c >= 0x1f3fb && c <= 0x1f3ff;
const isPicture = (c: number | undefined) => c !== undefined && (SINGLES.has(c) || RANGES.some(([a, b]) => c >= a && c <= b));

/** How many emoji the text is made of, or 0 when there is anything else in it. */
export function countEmojiOnly(text: string): number {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 120) return 0;
  const codes = [...trimmed].map((c) => c.codePointAt(0) as number);
  let count = 0;
  for (let i = 0; i < codes.length;) {
    if (codes[i] === 0x20 || codes[i] === 0x0a) {
      i += 1;
      continue;
    }
    if (isFlagLetter(codes[i]) && isFlagLetter(codes[i + 1])) i += 2;
    else if (/[0-9#*]/.test(String.fromCodePoint(codes[i])) && (codes[i + 1] === 0x20e3 || (codes[i + 1] === VS16 && codes[i + 2] === 0x20e3))) {
      i += codes[i + 1] === VS16 ? 3 : 2;
    } else {
      for (;;) {
        if (!isPicture(codes[i])) return 0;
        i += 1;
        while (codes[i] === VS16 || isTone(codes[i]) || (codes[i] >= 0xe0020 && codes[i] <= 0xe007f)) i += 1;
        if (codes[i] !== JOINER) break;
        i += 1;
      }
    }
    count += 1;
  }
  return count;
}

// --- Long texts ------------------------------------------------------------------------------

/** The counter shows this many letters before the limit. */
export const COUNT_FROM = 300;

/** Cuts a text into messages of at most `max`, between paragraphs, lines or words where it can. Nothing is lost. */
export function splitMessage(text: string, max: number): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const cuts = ['\n\n', '\n', ' '].map((gap) => rest.lastIndexOf(gap, max));
    let cut = cuts.find((at) => at >= max / 2) ?? max;
    // Never through the middle of an emoji.
    if (cut === max && /[\uD800-\uDBFF]/.test(rest[cut - 1])) cut -= 1;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return [...parts, rest];
}

// --- Mentions while typing ------------------------------------------------------------------

/** The "@gi" being typed just before the cursor, if any. */
export function mentionQuery(text: string, cursor: number): { start: number; query: string } | null {
  const match = /(?:^|[^\p{L}\p{N}_@])@([\w]{0,20})$/u.exec(text.slice(0, cursor));
  return match ? { start: cursor - match[1].length - 1, query: match[1].toLowerCase() } : null;
}

/** Ids of the members named in a text. */
export function mentionedIds(text: string, members: readonly MentionTarget[]): number[] {
  const names = new Set([...text.matchAll(/(?:^|[^\w@])@(\w{3,20})/g)].map((m) => m[1].toLowerCase()));
  return members.filter((m) => names.has(m.username.toLowerCase())).map((m) => m.id);
}

/** Puts something at the cursor and says where the cursor goes. */
export function insertAt(text: string, selection: { start: number; end: number }, piece: string): { text: string; cursor: number } {
  const start = Math.min(selection.start, text.length);
  const end = Math.min(Math.max(selection.end, start), text.length);
  return { text: text.slice(0, start) + piece + text.slice(end), cursor: start + piece.length };
}

/** Backspace that takes away a whole emoji, not half of it. */
export function deleteBefore(text: string, selection: { start: number; end: number }): { text: string; cursor: number } {
  if (selection.end > selection.start) return insertAt(text, selection, '');
  const chars = [...text.slice(0, selection.start)];
  const last = () => chars[chars.length - 1]?.codePointAt(0);
  const pop = () => {
    while (last() === VS16 || isTone(last()) || last() === 0x20e3) chars.pop();
    return chars.pop();
  };
  const gone = pop()?.codePointAt(0);
  if (isFlagLetter(gone) && isFlagLetter(last())) chars.pop();
  while (last() === JOINER) {
    chars.pop();
    pop();
  }
  const head = chars.join('');
  return { text: head + text.slice(selection.start), cursor: head.length };
}
