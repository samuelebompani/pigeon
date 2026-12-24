import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  countEmojiOnly, deleteBefore, insertAt, mentionedIds, mentionQuery, parseText, plainText, safeUrl, splitMessage, type Inline,
} from './text';
import { albumLayout, buildRows, formatBytes, formatLeft, photoSize, waveform } from './rows';

const show = (nodes: Inline[]): string => nodes.map((n) => {
  if ('children' in n) return `<${n.kind}>${show(n.children)}</>`;
  return n.kind === 'text' ? n.text : `<${n.kind}:${n.text}>`;
}).join('');
const gina = { id: 7, username: 'gina', label: 'Gina Rossi' };

test('formatting marks work around words and leave everything else alone', () => {
  assert.equal(show(parseText('ciao *bella* _gente_ ~no~')), 'ciao <bold>bella</> <italic>gente</> <strike>no</>');
  assert.equal(show(parseText('*tutto _insieme_*')), '<bold>tutto <italic>insieme</></>');
  assert.equal(show(parseText('2*3*4 e snake_case_name')), '2*3*4 e snake_case_name');
  assert.equal(show(parseText('* lista\n* altra')), '* lista\n* altra');
  assert.equal(show(parseText('*a\nb*')), '*a\nb*');
  assert.equal(show(parseText('** e __')), '** e __');
  assert.equal(show(parseText('usa `*npm*` qui')), 'usa <code:*npm*> qui');
  assert.equal(show(parseText('```\nuna\ndue\n```')), '<code:una\ndue>');
  assert.equal(plainText('*ciao* `x` _y_'), 'ciao x y');
});

test('links lose the punctuation of the sentence and only safe schemes open', () => {
  assert.equal(show(parseText('vedi https://a.it/b?c=1.')), 'vedi <link:https://a.it/b?c=1>.');
  assert.equal(show(parseText('(https://it.wikipedia.org/wiki/Piccione_(uccello))')), '(<link:https://it.wikipedia.org/wiki/Piccione_(uccello)>)');
  assert.equal(show(parseText('www.pigeon.it, scrivi a io@pigeon.it!')), '<link:www.pigeon.it>, scrivi a <link:io@pigeon.it>!');
  assert.equal(show(parseText('*https://a.it*')), '<bold><link:https://a.it></>');
  assert.equal(safeUrl('www.a.it'), 'https://www.a.it');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(show(parseText('javascript:alert(1)')), 'javascript:alert(1)');
});

test('only members that were really mentioned are highlighted', () => {
  assert.equal(show(parseText('ciao @GINA e @luca', [gina])), 'ciao <mention:@Gina Rossi> e @luca');
  assert.equal(show(parseText('a@gina.it', [gina])), '<link:a@gina.it>');
  assert.deepEqual(mentionQuery('ciao @gi', 8), { start: 5, query: 'gi' });
  assert.equal(mentionQuery('mail a@gi', 9), null);
  assert.equal(mentionQuery('ciao @gina ok', 13), null);
  assert.deepEqual(mentionedIds('@gina @Gina @ginaa x@gina', [gina]), [7]);
});

test('hostile text is parsed quickly', () => {
  const started = Date.now();
  for (const piece of ['*a ', '_', '`', '@', 'www.', '(', '*_~']) parseText(piece.repeat(4000 / piece.length));
  assert.ok(Date.now() - started < 1500, `${Date.now() - started} ms`);
});

test('messages made only of emoji are recognised', () => {
  for (const [text, count] of [
    ['😀', 1], ['❤️', 1], ['👍🏽', 1], ['👨‍👩‍👧‍👦', 1], ['🇮🇹', 1], ['1️⃣', 1], ['🏴󠁧󠁢󠁳󠁣󠁴󠁿', 1], ['🐦 🐦\n🐦', 3], ['🏳️‍🌈🇮🇹', 2],
    ['ciao 😀', 0], ['12', 0], ['', 0], ['#', 0], ['—', 0], ['a', 0],
  ] as const) assert.equal(countEmojiOnly(text), count, JSON.stringify(text));
});

test('backspace removes a whole emoji', () => {
  const del = (text: string) => deleteBefore(text, { start: text.length, end: text.length }).text;
  assert.deepEqual(['a👨‍👩‍👧', 'a👍🏽', 'a🇮🇹', 'a❤️', 'a1️⃣', 'ab', ''].map(del), ['a', 'a', 'a', 'a', 'a', 'a', '']);
  assert.deepEqual(insertAt('ab', { start: 1, end: 1 }, '😀'), { text: 'a😀b', cursor: 3 });
});

const at = (s: number) => new Date(Date.UTC(2026, 11, 20, 12, 0, s)).toISOString();
const message = (id: number, userId: number | null, seconds: number, extra: object = {}) => ({
  key: `m${id}`, id, userId, authorKind: 'user' as const, createdAt: at(seconds), media: null, content: 'x', replyToId: null,
  deletedAt: null, forwarded: false, ...extra,
}) as Parameters<typeof buildRows>[0][number];
const photo = (id: number, seconds: number, extra: object = {}) => message(id, 1, seconds, { media: { kind: 'image' }, content: '', ...extra });

test('messages by the same person in the same minute stand together', () => {
  const rows = buildRows([message(1, 1, 0), message(2, 1, 20), message(3, 1, 70), message(4, 2, 75), message(5, 1, 86400)], null);
  assert.deepEqual(rows.map((r) => [r.first, r.last]), [[true, false], [false, true], [true, true], [true, true], [true, true]]);
  assert.deepEqual(rows.map((r) => r.day !== null), [true, false, false, false, true]);
});

test('photos sent together become one album, up to ten', () => {
  const keys = (list: Parameters<typeof buildRows>[0]) => buildRows(list, null).map((r) => r.keys.length);
  assert.deepEqual(keys([photo(1, 0, { content: 'guarda' }), photo(2, 1), photo(3, 2)]), [3]);
  assert.deepEqual(keys([photo(1, 0), photo(2, 1, { content: 'didascalia' }), photo(3, 2)]), [1, 2]);
  assert.deepEqual(keys([photo(1, 0), message(2, 1, 1), photo(3, 2)]), [1, 1, 1]);
  assert.deepEqual(keys([photo(1, 0), photo(2, 1, { deletedAt: at(9) }), photo(3, 2)]), [1, 1, 1]);
  assert.deepEqual(keys(Array.from({ length: 12 }, (_, i) => photo(i + 1, i))), [10, 2]);
});

test('unchanged rows and lists keep their identity', () => {
  const list = [message(1, 1, 0), message(2, 2, 70)];
  const before = buildRows(list, null);
  assert.equal(buildRows(list.map((m) => ({ ...m })), null, before), before);
  const after = buildRows([...list, message(3, 2, 75)], null, before);
  assert.equal(after[0], before[0]);
  assert.notEqual(after[1], before[1]); // no longer the last of its run
});

test('the unread line sits above the first unread message', () => {
  const rows = buildRows([message(1, 2, 0), message(2, 2, 5), message(3, 2, 8)], 2);
  assert.deepEqual(rows.map((r) => r.unread), [false, true, false]);
  assert.equal(rows[1].first, true);
});

test('albums fill their width without overlaps', () => {
  for (let count = 1; count <= 10; count++) {
    const { tiles, height } = albumLayout(count, 280);
    assert.equal(tiles.length, count);
    for (const t of tiles) assert.ok(t.x >= 0 && t.x + t.width <= 281 && t.y + t.height <= height + 1, `${count}`);
    for (const [i, a] of tiles.entries()) {
      for (const b of tiles.slice(i + 1)) {
        assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${count} overlaps`);
      }
    }
  }
  assert.deepEqual(photoSize({ width: 1000, height: 500 }, 280), { width: 280, height: 140 });
  assert.ok(photoSize({ width: 100, height: 5000 }, 280).height <= 364);
});

test('small texts', () => {
  assert.equal(formatBytes(1_234_000, 'it'), '1,2 MB');
  assert.equal(formatBytes(900, 'en'), '900 B');
  assert.equal(formatLeft(0), '1 s');
  assert.equal(formatLeft(3600_000), '1 h');
  assert.equal(formatLeft(4000_000), '1 h 7 min');
  assert.deepEqual(waveform(5, 30), waveform(5, 30));
  assert.ok(waveform(5, 30).every((v) => v > 0 && v <= 1));
});

test('a long text is cut between words and nothing gets lost', () => {
  assert.deepEqual(splitMessage(' ciao ', 10), ['ciao']);
  assert.deepEqual(splitMessage('uno due tre quattro', 11), ['uno due tre', 'quattro']);
  assert.deepEqual(splitMessage('prima riga\nseconda riga', 14), ['prima riga', 'seconda riga']);
  const words = Array.from({ length: 3000 }, (_, i) => `parola${i}`).join(' ');
  const parts = splitMessage(words, 4000);
  assert.ok(parts.every((p) => p.length <= 4000));
  assert.equal(parts.join(' '), words);
  const birds = '🐦'.repeat(15);
  assert.deepEqual(splitMessage(birds, 11).map((p) => [...p].length), [5, 5, 5]);
  assert.equal(splitMessage(birds, 11).join(''), birds);
});
