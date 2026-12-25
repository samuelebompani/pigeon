import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDay, formatLastSeen, formatListTime } from './format';
import { translate } from './i18n/translate';

const at = (daysAgo: number, hour = 9, minute = 5) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, minute).toISOString();
};

test('the last access reads well in the middle of a sentence', () => {
  const midnight = at(0, 0, 0);
  // In the first minute of the day midnight is "now".
  if (Date.now() - Date.parse(midnight) > 60_000) {
    assert.equal(formatLastSeen(midnight, 'it'), 'alle 00:00');
    assert.equal(formatLastSeen(midnight, 'en'), 'at 00:00');
  }
  assert.equal(formatLastSeen(at(1), 'it'), 'ieri');
  assert.equal(formatLastSeen(at(1), 'en'), 'yesterday');
  assert.equal(formatLastSeen(new Date().toISOString(), 'it'), 'adesso');
});

test('dates of another year say which one', () => {
  const old = new Date(new Date().getFullYear() - 2, 11, 24, 12).toISOString();
  const year = new Date(old).getFullYear();
  assert.equal(formatListTime(old, 'it'), `24 dic ${year}`);
  assert.equal(formatLastSeen(old, 'en'), `24 Dec ${year}`);
  assert.equal(formatListTime(at(1), 'it'), 'Ieri');
});

test('the last week has names, then come dates', () => {
  const name = (n: number) => new Date(at(n)).toLocaleDateString('en', { weekday: 'long' });
  for (const n of [2, 4, 6]) assert.deepEqual([formatDay(at(n), 'en'), formatListTime(at(n), 'en')], [name(n), name(n)]);
  assert.match(formatDay(at(7), 'it'), /^\d+ [a-z]{3}/);
});

test('one vote is not many', () => {
  assert.equal(translate('it', 'chat.poll.option', { text: 'Tetto', count: 1 }), 'Tetto, 1 voto');
  assert.equal(translate('it', 'chat.poll.option', { text: 'Tetto', count: 2 }), 'Tetto, 2 voti');
  assert.equal(translate('en', 'chat.poll.option', { text: 'Roof', count: 1 }), 'Roof, 1 vote');
});
