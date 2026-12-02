import { describe, expect, test } from 'bun:test';
import {
  possibleRoutingConflict,
  slotBlocks,
  slotCoverage,
  windowFromSelection,
  windowsOverlap,
  zonedPosition,
} from './weekGrid';

const zone = 'Asia/Kolkata';

describe('week map', () => {
  test('overnight windows carry into the next day', () => {
    const weekly = { days: [2, 3], start: '18:00', end: '10:00', timeZone: zone };
    expect(slotCoverage(weekly, 2, 36)).toEqual([{ from: 0, to: 30 }]);
    expect(slotCoverage(weekly, 3, 19)).toEqual([{ from: 0, to: 30 }]);
    expect(slotCoverage(weekly, 4, 19)).toEqual([{ from: 0, to: 30 }]);
    expect(slotCoverage(weekly, 4, 20)).toEqual([]);
    expect(slotCoverage(weekly, 2, 18)).toEqual([]);
  });

  test('first covering block wins per slot', () => {
    const work = { weekly: { days: [1], start: '10:00', end: '18:00', timeZone: zone } };
    const night = { weekly: { days: [1], start: '00:00', end: '23:59', timeZone: zone } };
    expect(slotBlocks([work, night], 1, 20)).toEqual([work, night]);
    expect(slotBlocks([work, night], 1, 47)).toEqual([night]);
    expect(slotBlocks([work, night], 2, 20)).toEqual([]);
  });

  test('short and adjacent windows retain their exact coverage in one slot', () => {
    const morning = { weekly: { days: [1], start: '10:00', end: '10:10', timeZone: zone } };
    const next = { weekly: { days: [1], start: '10:20', end: '10:30', timeZone: zone } };
    expect(slotBlocks([morning, next], 1, 20)).toEqual([morning, next]);
    expect(slotBlocks([morning, next], 1, 21)).toEqual([]);
    expect(slotCoverage(morning.weekly, 1, 20)).toEqual([{ from: 0, to: 10 }]);
    expect(slotCoverage(next.weekly, 1, 20)).toEqual([{ from: 20, to: 30 }]);
  });

  test('overlap detects overnight spill and allows touching windows', () => {
    const evening = { days: [1], start: '18:00', end: '09:10', timeZone: zone };
    const morning = { days: [2], start: '09:05', end: '10:00', timeZone: zone };
    expect(windowsOverlap(evening, morning)).toBe(true);
    expect(windowsOverlap(evening, { ...morning, start: '09:10' })).toBe(false);
    expect(windowsOverlap(evening, { ...morning, timeZone: 'America/New_York' })).toBe(false);
  });

  test('cross-zone overlap compares UTC times, including week boundaries', () => {
    const utcMonday = { days: [1], start: '03:30', end: '04:30', timeZone: 'UTC' };
    const indiaMonday = { days: [1], start: '09:00', end: '10:00', timeZone: zone };
    const fixedFriday = { days: [5], start: '09:00', end: '10:00', timeZone: 'Etc/GMT+1' };
    const utcSunday = { days: [0], start: '19:00', end: '20:00', timeZone: 'UTC' };
    const indiaMondayMidnight = { days: [1], start: '00:30', end: '01:30', timeZone: zone };
    expect(possibleRoutingConflict(utcMonday, indiaMonday, 2026)).toBe(true);
    expect(possibleRoutingConflict(utcMonday, fixedFriday, 2026)).toBe(false);
    expect(possibleRoutingConflict(utcSunday, indiaMondayMidnight, 2026)).toBe(true);
  });

  test('cross-zone overlap accounts for seasonal offsets', () => {
    const morning = { days: [1], start: '09:00', end: '10:00', timeZone: 'America/New_York' };
    const utc = { days: [1], start: '13:00', end: '14:00', timeZone: 'UTC' };
    expect(possibleRoutingConflict(morning, utc, 2026)).toBe(true);
  });

  test('simultaneous seasonal clock changes do not create artificial overlaps', () => {
    const later = { days: [1], start: '10:00', end: '11:00', timeZone: 'America/Detroit' };
    const earlier = { days: [1], start: '09:00', end: '10:00', timeZone: 'America/New_York' };
    expect(possibleRoutingConflict(earlier, later, 2026)).toBe(false);
    expect(possibleRoutingConflict({ ...earlier, end: '10:05' }, later, 2026)).toBe(true);
  });

  test('a dragged rectangle becomes one weekly window', () => {
    expect(windowFromSelection(4, 0, 47, 36, zone)).toEqual({
      days: [1, 2, 3, 4, 5],
      start: '18:00',
      end: '00:00',
      timeZone: zone,
    });
  });

  test('instants map to the zone weekday', () => {
    // 2026-12-02T05:44Z is Wednesday 11:14 in Kolkata.
    expect(zonedPosition(Date.UTC(2026, 11, 2, 5, 44), zone)).toEqual({ day: 3, minute: 674 });
  });
});
