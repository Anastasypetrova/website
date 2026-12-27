import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dayFor, isBroken, levelOf, markCircle, dayNumber, brokenOn } from '../worker/logic.ts';

const c = (o: Partial<any> = {}) => ({ id: 1, period: 7, start_day: '2026-12-20', done: 0, last_day: '', status: 'active', ...o });

test('days in the person\'s own time', () => {
  const ms = Date.UTC(2026, 11, 27, 22, 30);
  assert.equal(dayFor(0, ms), '2026-12-27');
  assert.equal(dayFor(180, ms), '2026-12-28');
  assert.equal(dayFor(-300, ms), '2026-12-27');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('a circle is fine on its first day and the day after a practice', () => {
  assert.equal(isBroken(c(), '2026-12-20'), false);
  assert.equal(isBroken(c({ done: 1, last_day: '2026-12-20' }), '2026-12-21'), false);
});

test('a missed day breaks the circle, but not one without a term', () => {
  assert.equal(isBroken(c(), '2026-12-21'), true);
  assert.equal(brokenOn(c()), '2026-12-20');
  assert.equal(isBroken(c({ done: 2, last_day: '2026-12-21' }), '2026-12-23'), true);
  assert.equal(brokenOn(c({ done: 2, last_day: '2026-12-21' })), '2026-12-22');
  assert.equal(isBroken(c({ period: 0 }), '2026-12-29'), false);
});

test('marking counts once a day and finishes the circle on the last day', () => {
  assert.deepEqual(markCircle(c(), '2026-12-20'), { done: 1, finished: false });
  assert.equal(markCircle(c({ done: 1, last_day: '2026-12-20' }), '2026-12-20'), null);
  assert.deepEqual(markCircle(c({ done: 6, last_day: '2026-12-25' }), '2026-12-26'), { done: 7, finished: true });
  assert.deepEqual(markCircle(c({ period: 0, done: 40, last_day: '2026-12-25' }), '2026-12-26'), { done: 41, finished: false });
  assert.equal(dayNumber(c(), '2026-12-26'), 7);
});

test('levels', () => {
  assert.equal(levelOf(0), 0);
  assert.equal(levelOf(4), 0);
  assert.equal(levelOf(5), 1);
  assert.equal(levelOf(29), 2);
  assert.equal(levelOf(30), 3);
  assert.equal(levelOf(100), 4);
});
