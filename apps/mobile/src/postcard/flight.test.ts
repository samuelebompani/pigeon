import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flightProgress, minutesLeft, postmarkDate, shortDuration } from './flight';

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 24, 12, minutes)).toISOString();
const card = { departsAt: at(0), arrivesAt: at(10), landed: false };

test('the flight goes from take-off to landing, and only the server lands it', () => {
  assert.equal(flightProgress(card, Date.parse(at(5))), 0.5);
  assert.equal(flightProgress(card, Date.parse(at(-5))), 0);
  assert.ok(flightProgress(card, Date.parse(at(60))) < 1);
  assert.equal(flightProgress({ ...card, landed: true }), 1);
  assert.equal(flightProgress({ ...card, arrivesAt: 'nonsense' }), 0);
});

test('time left is never zero while it flies', () => {
  assert.equal(minutesLeft(card, Date.parse(at(8))), 2);
  assert.equal(minutesLeft(card, Date.parse(at(30))), 1);
  assert.equal(minutesLeft({ ...card, landed: true }), 0);
});

test('durations and postmarks are short', () => {
  assert.equal(shortDuration(600), '10 min');
  assert.equal(shortDuration(5400), '1 h 30 min');
  assert.equal(shortDuration(86400), '24 h');
  assert.match(postmarkDate(at(0)), /^\d\d\.12\.26$/);
  assert.equal(postmarkDate('x'), '');
});
