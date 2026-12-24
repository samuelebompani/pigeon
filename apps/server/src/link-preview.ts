import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { lookup as lookupCallback } from 'node:dns';
import type { LinkPreview } from '@pigeon/shared';

const MAX_BYTES = 300_000;
const TIMEOUT_MS = 4_000;
const MAX_REDIRECTS = 3;

/** First http(s) URL in a message, without trailing punctuation. */
export function extractFirstUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  const cleaned = match[0].replace(/[.,;:!?)\]]+$/, '');
  try {
    const url = new URL(cleaned);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

const PRIVATE = new net.BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) PRIVATE.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 127], ['64:ff9b::', 96], ['100::', 64], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) PRIVATE.addSubnet(network, prefix, 'ipv6');

/** True for addresses a server may safely fetch from (no LAN, loopback, link-local, metadata...). */
export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 0) return false;
  // BlockList also matches IPv4-mapped IPv6 addresses against the IPv4 rules.
  return !PRIVATE.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

/**
 * DNS lookup that refuses private addresses. Used by the socket itself, so the address that
 * was checked is the address that gets connected (no DNS rebinding in between).
 */
export const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  lookupCallback(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    if (addresses.length === 0 || addresses.some((entry) => !isPublicAddress(entry.address))) {
      return callback(new Error('private address'), '', 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

/** Sockets skip the lookup for IP literals, so those are checked here. */
export function assertPublicHost(url: URL): void {
  if (url.username || url.password) throw new Error('credentials in url');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isPublicAddress(host)) throw new Error('private address');
}

function get(url: URL): Promise<http.IncomingMessage> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('unsupported protocol');
  assertPublicHost(url);
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? https : http).get(url, {
      lookup: publicLookup,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'text/html,application/xhtml+xml', 'accept-encoding': 'identity', 'user-agent': 'Pigeon Link Preview' },
    }, resolve);
    request.on('error', reject);
  });
}

async function readCapped(res: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res as AsyncIterable<Buffer>) {
    chunks.push(chunk);
    total += chunk.length;
    if (total >= MAX_BYTES) break; // leaving the loop destroys the response
  }
  return Buffer.concat(chunks).subarray(0, MAX_BYTES).toString('utf8');
}

function decodeEntities(value: string): string {
  const named: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'",
  };
  return value
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, entity: string) => {
      const key = entity.toLowerCase();
      if (key.startsWith('#x')) {
        const code = Number.parseInt(key.slice(2), 16);
        return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
      }
      if (key.startsWith('#')) {
        const code = Number.parseInt(key.slice(1), 10);
        return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
      }
      return named[key] ?? whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Pure HTML → preview parser (exported for tests). */
export function parseLinkPreview(
  html: string,
  pageUrl: string,
): Omit<LinkPreview, 'url'> | null {
  // The page comes from a stranger and this runs on the only thread, so every step here must stay linear:
  // no pattern may look for something far away again and again.
  const found = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^<>]{0,4000}>/gi)) {
    let key = '';
    let content = '';
    for (const [, name, double, single] of tag.matchAll(/\b(property|name|content)\s{0,5}=\s{0,5}(?:"([^"]*)"|'([^']*)')/gi)) {
      if (name.toLowerCase() === 'content') content = double ?? single ?? '';
      else key ||= (double ?? single ?? '').toLowerCase();
    }
    if (key && content && !found.has(key)) found.set(key, content);
  }
  const meta = (property: string): string | null => {
    const content = found.get(property);
    return content ? decodeEntities(content.slice(0, 2000)) || null : null;
  };

  const titleTag = /<title(?=[\s>])[^<>]{0,1000}>/i.exec(html);
  const afterTitle = titleTag ? html.slice(titleTag.index + titleTag[0].length, titleTag.index + titleTag[0].length + 2000) : '';
  const titleEnd = afterTitle.search(/<\/title/i);
  const rawTitle = titleEnd > 0 ? afterTitle.slice(0, titleEnd) : null;
  const title = meta('og:title') ?? (rawTitle ? decodeEntities(rawTitle) : null);
  const description = meta('og:description') ?? meta('description');
  const siteName = meta('og:site_name');
  let image = meta('og:image') ?? meta('twitter:image');
  if (image) {
    try {
      image = new URL(image, pageUrl).toString();
    } catch {
      image = null;
    }
  }
  if (!title && !description && !image) return null;
  return {
    title: title?.slice(0, 200) ?? null,
    description: description?.slice(0, 300) ?? null,
    image: image?.slice(0, 500) ?? null,
    siteName: siteName?.slice(0, 80) ?? null,
  };
}

/** Fetches og: metadata for a URL, refusing private networks (SSRF protection). */
export async function fetchLinkPreview(rawUrl: string): Promise<LinkPreview | null> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const res = await get(url);
    const status = res.statusCode ?? 0;
    const contentType = res.headers['content-type'] ?? '';
    const isHtml = contentType.includes('text/html') || contentType.includes('application/xhtml');
    if (status < 200 || status >= 300 || !isHtml) {
      res.destroy();
      const location = status >= 300 && status < 400 ? res.headers.location : undefined;
      if (!location) return null;
      url = new URL(location, url);
      continue;
    }
    const html = await readCapped(res);
    const parsed = parseLinkPreview(html, url.toString());
    return parsed ? { url: url.toString(), ...parsed } : null;
  }
  return null;
}
