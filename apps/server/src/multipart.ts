// Streaming multipart/form-data reader. Hono's parseBody keeps whole files in memory,
// which a small VPS cannot afford for 64 MB videos.
import { badRequest } from './errors';

export type PartInfo = { name: string; fileName: string | null };
/** Receives the bytes of one part. Throwing aborts the upload. */
export type PartSink = { write: (chunk: Buffer) => Promise<void>; end: () => Promise<void> };

const MAX_HEADER_BYTES = 8 * 1024;
const MAX_PARTS = 12;
const HEADERS_END = Buffer.from('\r\n\r\n');

export function boundaryOf(contentType: string | undefined): string {
  const match = /^multipart\/form-data\s*;.*?boundary=(?:"([^"]{1,200})"|([^\s;]{1,200}))/i.exec(contentType ?? '');
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary) throw badRequest('media.invalid', 'multipart/form-data expected');
  return boundary;
}

function parsePartHeaders(raw: string): PartInfo {
  const line = raw.split('\r\n').find((entry) => /^content-disposition:/i.test(entry)) ?? '';
  const name = /[;\s]name="([^"]*)"/i.exec(line)?.[1] ?? /[;\s]name=([^\s;"]+)/i.exec(line)?.[1];
  if (name === undefined) throw badRequest('media.invalid', 'part without a name');
  let fileName = /[;\s]filename="([^"]*)"/i.exec(line)?.[1] ?? null;
  const extended = /[;\s]filename\*=UTF-8''([^;\s]+)/i.exec(line)?.[1];
  if (extended) {
    try {
      fileName = decodeURIComponent(extended);
    } catch {
      // keep the plain file name
    }
  } else if (fileName !== null) {
    // Browsers percent-escape only quotes and line breaks.
    fileName = fileName.replace(/%22/g, '"').replace(/%0[DA]/gi, '');
  }
  return { name, fileName };
}

export async function readMultipart(
  body: AsyncIterable<Uint8Array>,
  boundary: string,
  openPart: (info: PartInfo) => Promise<PartSink>,
): Promise<void> {
  const delimiter = Buffer.from(`\r\n--${boundary}`);
  // Prefixing CRLF makes the very first boundary look like all the others.
  let buffer: Buffer = Buffer.from('\r\n');
  let state: 'content' | 'after-boundary' | 'headers' = 'content';
  let sink: PartSink | null = null; // null while skipping the preamble
  let parts = 0;

  for await (const chunk of body) {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (state === 'content') {
        const at = buffer.indexOf(delimiter);
        // Without a full delimiter, everything except a possible partial one is content.
        const length = at >= 0 ? at : Math.max(0, buffer.length - delimiter.length + 1);
        if (sink && length > 0) await sink.write(buffer.subarray(0, length));
        if (at < 0) {
          buffer = buffer.subarray(length);
          break;
        }
        if (sink) await sink.end();
        sink = null;
        buffer = buffer.subarray(at + delimiter.length);
        state = 'after-boundary';
      } else if (state === 'after-boundary') {
        if (buffer.length < 2) break;
        const next = buffer.toString('latin1', 0, 2);
        if (next === '--') return;
        if (next !== '\r\n') throw badRequest('media.invalid', 'malformed multipart body');
        buffer = buffer.subarray(2);
        state = 'headers';
      } else {
        const at = buffer.indexOf(HEADERS_END);
        if (at > MAX_HEADER_BYTES || (at < 0 && buffer.length > MAX_HEADER_BYTES)) {
          throw badRequest('media.invalid', 'part headers too long');
        }
        if (at < 0) break;
        parts += 1;
        if (parts > MAX_PARTS) throw badRequest('media.invalid', 'too many parts');
        sink = await openPart(parsePartHeaders(buffer.toString('utf8', 0, at)));
        buffer = buffer.subarray(at + HEADERS_END.length);
        state = 'content';
      }
    }
  }
  throw badRequest('media.invalid', 'upload was cut short');
}
