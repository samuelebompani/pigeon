import test from 'node:test';
import assert from 'node:assert/strict';

const { extractFirstUrl, isPublicAddress, parseLinkPreview } = await import('./link-preview');

test('extractFirstUrl finds the first http(s) link and trims punctuation', () => {
  assert.equal(extractFirstUrl('guarda https://example.com/page.'), 'https://example.com/page');
  assert.equal(extractFirstUrl('(http://example.com/a?b=1&c=2)'), 'http://example.com/a?b=1&c=2');
  assert.equal(extractFirstUrl('prima https://a.example poi https://b.example'), 'https://a.example/');
  assert.equal(extractFirstUrl('nessun link qui'), null);
  assert.equal(extractFirstUrl('ftp://example.com/file'), null);
  assert.equal(extractFirstUrl('javascript:alert(1)'), null);
});

test('isPublicAddress blocks private, loopback and link-local ranges', () => {
  for (const blocked of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicAddress(blocked), false, blocked);
  }
  for (const allowed of ['1.1.1.1', '93.184.216.34', '2606:4700:4700::1111']) {
    assert.equal(isPublicAddress(allowed), true, allowed);
  }
});

test('parseLinkPreview reads OpenGraph tags with either attribute order', () => {
  const html = `<!doctype html><html><head>
    <title>Fallback title</title>
    <meta property="og:title" content="Titolo &amp; OG">
    <meta content="Descrizione card" name="og:description">
    <meta name="og:site_name" content="Esempio">
    <meta property="og:image" content="/img/card.png">
  </head><body></body></html>`;
  const preview = parseLinkPreview(html, 'https://example.com/post/1');
  assert.ok(preview);
  assert.equal(preview?.title, 'Titolo & OG');
  assert.equal(preview?.description, 'Descrizione card');
  assert.equal(preview?.siteName, 'Esempio');
  assert.equal(preview?.image, 'https://example.com/img/card.png');
});

test('parseLinkPreview falls back to <title> and returns null for empty pages', () => {
  const preview = parseLinkPreview('<html><head><title>Solo titolo</title></head></html>', 'https://example.com');
  assert.equal(preview?.title, 'Solo titolo');
  assert.equal(preview?.description, null);
  assert.equal(parseLinkPreview('<html><body>niente</body></html>', 'https://example.com'), null);
});

test('a hostile page cannot keep the server busy', () => {
  const size = 300_000;
  const fill = (piece: string) => piece.repeat(Math.ceil(size / piece.length)).slice(0, size);
  for (const piece of ['<meta name="og:title"', '<meta ', '<meta name="og:title" ', '<title>', '<title', '<meta name=\'', 'content="', '<meta content = "a" ', '&#x', '<meta property=   ']) {
    const start = performance.now();
    parseLinkPreview(fill(piece), 'https://example.com');
    parseLinkPreview(`<meta ${fill(piece)}`, 'https://example.com');
    const ms = performance.now() - start;
    assert.ok(ms < 500, `${piece}: ${Math.round(ms)} ms`);
  }
});

test('parseLinkPreview keeps apostrophes inside double quotes', () => {
  assert.equal(parseLinkPreview('<meta property="og:title" content="L\'uovo di piccione">', 'https://example.com')?.title, "L'uovo di piccione");
});
