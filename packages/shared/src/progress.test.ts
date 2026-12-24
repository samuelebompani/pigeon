import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, diaryText, DIARY_MOMENTS, drawSouvenir, ERRAND_KINDS, gameXp, levelForXp, isChristmas, LOOK_LEVELS, lockedLook, lookKeys, lookLevel, PIGEON_COLORS, PIGEON_FOODS, seasonalStyle,
  normalisePigeonStyle, pickContextPhrase, pickErrand, PIGEON_ACCESSORY_ZONES, PIGEON_MAX_LEVEL, PIGEON_PERSONALITIES,
  pigeonAccessoryZones, romeDay, romeHour, sceneryLevel, seasonalScenery, SOUVENIRS, UNLOCKABLE_ACCESSORIES, unlocksAtLevel, weekStart,
  XP_DAILY_CAPS, xpForLevel,
} from './index';

test('levels and XP thresholds agree', () => {
  for (let level = 1; level <= PIGEON_MAX_LEVEL; level += 1) {
    assert.equal(levelForXp(xpForLevel(level)), level);
    if (level > 1) assert.equal(levelForXp(xpForLevel(level) - 1), level - 1);
  }
  assert.equal(levelForXp(1e9), PIGEON_MAX_LEVEL);
});

test('days and weeks follow Italian time, including daylight saving', () => {
  assert.equal(romeDay(Date.UTC(2026, 0, 1, 22, 59)), '2026-01-01');
  assert.equal(romeDay(Date.UTC(2026, 0, 1, 23, 0)), '2026-01-02');
  assert.equal(romeDay(Date.UTC(2026, 6, 1, 22, 0)), '2026-07-02');
  assert.equal(romeHour(Date.UTC(2026, 0, 1, 23, 30)), 0);
  assert.equal(weekStart('2026-12-24'), '2026-12-21');
  assert.equal(weekStart('2026-12-21'), '2026-12-21');
  assert.equal(weekStart('2026-12-27'), '2026-12-21');
  assert.equal(addDays('2026-03-28', 2), '2026-03-30');
});

test('errands are deterministic, varied and always possible', () => {
  const able = { members: 2, canSendPostcard: true };
  for (const chatId of [1, 2, 77]) {
    const week = Array.from({ length: 7 }, (_, i) => pickErrand(chatId, addDays('2026-12-21', i), able));
    assert.equal(new Set(week).size, ERRAND_KINDS.length);
    for (let i = 0; i < 7; i += 1) {
      const kind = pickErrand(chatId, addDays('2026-12-21', i), { members: 1, canSendPostcard: false });
      assert.ok(kind !== 'both_write' && kind !== 'send_postcard');
    }
  }
});

test('looks need their level, unless the pigeon already wore them', () => {
  const style = { color: 'rosa', eyes: null, food: 'pane', accessories: ['medal'] };
  assert.deepEqual(lockedLook(style, 1), [{ level: 10 }, { level: 4 }]);
  assert.deepEqual(lockedLook(style, 10), []);
  assert.deepEqual(lockedLook(style, 1, lookKeys(style)), []);
  // Every zone has something for a new pigeon, and every level in the tables is about something that exists.
  for (const [zone, ids] of Object.entries(PIGEON_ACCESSORY_ZONES)) assert.ok(ids.some((id) => lookLevel('accessories', id) === 1 && id !== 'santa_hat'), zone);
  for (const id of Object.keys(LOOK_LEVELS.accessories)) assert.ok(Object.values(PIGEON_ACCESSORY_ZONES).flat().includes(id), id);
  for (const id of Object.keys(LOOK_LEVELS.colors)) assert.ok((PIGEON_COLORS as readonly string[]).includes(id), id);
  for (const id of Object.keys(LOOK_LEVELS.foods)) assert.ok((PIGEON_FOODS as readonly string[]).includes(id), id);
  assert.deepEqual(normalisePigeonStyle({ accessories: ['crown', 'medal', 'nope'] }).accessories, ['crown', 'medal']);
  assert.deepEqual(normalisePigeonStyle({ accessory_head: 'wizard_hat' }).accessories, ['wizard_hat']);
  const all = Object.values(pigeonAccessoryZones()).flat();
  assert.equal(new Set(all).size, all.length);
  for (const id of Object.keys(UNLOCKABLE_ACCESSORIES)) assert.ok(all.includes(id));
  assert.deepEqual(unlocksAtLevel(25), { accessories: ['astronaut_helmet'], colors: [], foods: [], sceneries: ['space'] });
  assert.equal(sceneryLevel('constructor'), null);
  assert.equal(sceneryLevel('rooftop'), 1);
});

test('Christmas things come out on 1 December and go back in the box after 6 January', () => {
  const [before, first, last, after] = ['2026-11-30T22:59:00Z', '2026-11-30T23:00:00Z', '2027-01-06T22:59:00Z', '2027-01-06T23:00:00Z'].map((d) => Date.parse(d));
  assert.deepEqual([before, first, last, after].map(isChristmas), [false, true, true, false]);
  const style = { color: 'grigio', eyes: null, food: 'pandoro', accessories: ['santa_hat', 'scarf'] };
  assert.deepEqual(lockedLook(style, 1, [], first), []);
  assert.deepEqual(lockedLook(style, 30, lookKeys(style), after), ['christmas', 'christmas']);
  assert.deepEqual(seasonalStyle(style, first), style);
  assert.deepEqual(seasonalStyle(style, after), { ...style, food: 'mais', accessories: ['scarf'] });
  assert.deepEqual([sceneryLevel('snow', first), sceneryLevel('snow', after)], [1, 16]);
  assert.deepEqual([seasonalScenery('snow', 1, last), seasonalScenery('snow', 1, after), seasonalScenery('snow', 16, after)], ['snow', 'rooftop', 'snow']);
  assert.equal(seasonalScenery('space', 1, after), 'space');
});

test('long trips bring home something new', () => {
  const owned = SOUVENIRS.filter((s) => s !== 'key');
  assert.equal(drawSouvenir(owned, 86400, () => 0.9), 'key');
  assert.equal(drawSouvenir([...SOUVENIRS], 86400, () => 0), SOUVENIRS[0]);
});

test('game XP grows with score and stays within the daily cap', () => {
  assert.equal(gameXp(0, 400), 0);
  assert.ok(gameXp(400, 400) > gameXp(10, 400));
  assert.ok(gameXp(400, 400) <= XP_DAILY_CAPS.game);
});

test('every personality has context lines and a recap voice in both languages', () => {
  for (const personality of PIGEON_PERSONALITIES) {
    for (const context of ['first_today', 'long_silence', 'late_night', 'level_up'] as const) {
      assert.ok(pickContextPhrase(personality, context, () => 0.99).length > 2);
    }
    for (const locale of ['it', 'en']) {
      const data = { weekStart: '2026-12-14', pigeonName: 'Pip', personality, variant: 1, messages: 1, xp: 12, errands: 0, games: 3, postcards: 0, souvenirs: 0 };
      const text = diaryText({ kind: 'weekly_recap', data }, locale);
      assert.match(text, /12 XP/);
      assert.doesNotMatch(text, /\b0 /);
      assert.match(text, locale === 'it' ? /1 messaggio,/ : /1 message,/);
    }
  }
  for (const moment of DIARY_MOMENTS) {
    assert.match(diaryText({ kind: 'moment', data: { pigeonName: '$& Pip', moment } }, 'en'), /\$& Pip/);
  }
  assert.equal(diaryText({ kind: 'from_the_future', data: {} }, 'it'), '');
});
