// UTF-8 in plain JavaScript. Expo no longer brings TextDecoder and phones were never checked, and a letter must read
// the same everywhere. Same results as TextEncoder and TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).

/** The code point at `i`; half of a surrogate pair alone becomes U+FFFD. */
function pointAt(text: string, i: number): number {
  const point = text.codePointAt(i) as number;
  return point >= 0xd800 && point <= 0xdfff ? 0xfffd : point;
}
const width = (point: number) => (point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4);

export function encodeUtf8(text: string): Uint8Array<ArrayBuffer> {
  let size = 0;
  for (let i = 0; i < text.length; i += 1) {
    const point = pointAt(text, i);
    size += width(point);
    if (point > 0xffff) i += 1;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i < text.length; i += 1) {
    const point = pointAt(text, i);
    const bytes = width(point);
    if (bytes === 1) out[at] = point;
    else {
      out[at] = [0, 0, 0xc0, 0xe0, 0xf0][bytes] | (point >> (6 * (bytes - 1)));
      for (let k = 1; k < bytes; k += 1) out[at + k] = 0x80 | ((point >> (6 * (bytes - 1 - k))) & 0x3f);
    }
    at += bytes;
    if (point > 0xffff) i += 1;
  }
  return out;
}

/** Throws on anything that is not perfect UTF-8: broken or overlong sequences, surrogates, beyond U+10FFFF. */
export function decodeUtf8(bytes: Uint8Array): string {
  const bad = () => new TypeError('Not UTF-8'); // never quotes the content
  const parts: string[] = [];
  let units: number[] = [];
  for (let i = 0; i < bytes.length;) {
    const lead = bytes[i];
    const size = lead < 0x80 ? 1 : lead >= 0xc2 && lead <= 0xdf ? 2 : lead >= 0xe0 && lead <= 0xef ? 3 : lead >= 0xf0 && lead <= 0xf4 ? 4 : 0;
    if (size === 0 || i + size > bytes.length) throw bad();
    let point = size === 1 ? lead : lead & (0x7f >> size);
    for (let k = 1; k < size; k += 1) {
      const next = bytes[i + k];
      if ((next & 0xc0) !== 0x80) throw bad();
      point = (point << 6) | (next & 0x3f);
    }
    if (width(point) !== size || (point >= 0xd800 && point <= 0xdfff) || point > 0x10ffff) throw bad();
    if (point > 0xffff) units.push(0xd800 + ((point - 0x10000) >> 10), 0xdc00 + ((point - 0x10000) & 0x3ff));
    else units.push(point);
    i += size;
    if (units.length >= 4096) { // a call with too many arguments would overflow the stack
      parts.push(String.fromCharCode(...units));
      units = [];
    }
  }
  parts.push(String.fromCharCode(...units));
  return parts.join('');
}
