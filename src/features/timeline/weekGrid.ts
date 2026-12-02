import type { WeeklyWindow } from '@/services/api/routingTimeline';
import { WEEK, carriesIntoDay } from './weeklyWindow';

/** The week map draws one cell per half hour. */
export const SLOT_MINUTES = 30;
export const SLOTS = 1440 / SLOT_MINUTES;

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export const slotTime = (slot: number) => {
  const minute = (slot * SLOT_MINUTES) % 1440;
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
};

const rangesOn = (weekly: WeeklyWindow, day: number) => {
  const start = minutes(weekly.start);
  const end = minutes(weekly.end);
  return [
    ...(weekly.days.includes(day) ? [{ from: start, to: end > start ? end : 1440 }] : []),
    ...(carriesIntoDay(weekly, day) ? [{ from: 0, to: end }] : []),
  ];
};

/** Two recurring windows intersect at the same local time in the same zone. */
export function windowsOverlap(a: WeeklyWindow, b: WeeklyWindow): boolean {
  return (
    a.timeZone === b.timeZone &&
    WEEK.some((day) =>
      rangesOn(a, day).some((left) =>
        rangesOn(b, day).some((right) => left.from < right.to && right.from < left.to)
      )
    )
  );
}

const MINUTES_PER_DAY = 1440;
const MINUTES_PER_WEEK = WEEK.length * MINUTES_PER_DAY;
const EPOCH_MONDAY = 4 * MINUTES_PER_DAY;
const MINUTE_MS = 60_000;

type OffsetPeriod = { from: number; to: number; offset: number };
const periodsByZoneAndYear = new Map<string, OffsetPeriod[]>();

function zoneOffsetPeriods(timeZone: string, year: number): OffsetPeriod[] {
  const key = `${timeZone}:${year}`;
  const cached = periodsByZoneAndYear.get(key);
  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' });
  const offsetAt = (minute: number) => {
    const name = formatter
      .formatToParts(minute * MINUTE_MS)
      .find((part) => part.type === 'timeZoneName')?.value;
    const offset = name?.match(/^GMT([+-])(\d{2}):(\d{2})$/);
    return offset ? (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) : 0;
  };
  const periods: OffsetPeriod[] = [];
  const end = Date.UTC(year + 2, 0, 1) / MINUTE_MS;
  let from = Date.UTC(year, 0, 1) / MINUTE_MS;
  let offset = offsetAt(from);
  let previous = from;
  // Find offset changes in the current and next calendar years, then refine to the minute.
  for (let sample = from + MINUTES_PER_DAY / 2; sample <= end; sample += MINUTES_PER_DAY / 2) {
    const nextOffset = offsetAt(sample);
    if (nextOffset !== offset) {
      let start = previous;
      let finish = sample;
      while (finish - start > 1) {
        const middle = Math.floor((start + finish) / 2);
        if (offsetAt(middle) === offset) start = middle;
        else finish = middle;
      }
      periods.push({ from, to: finish, offset });
      from = finish;
      offset = nextOffset;
    }
    previous = sample;
  }
  if (from < end) periods.push({ from, to: end, offset });
  periodsByZoneAndYear.set(key, periods);
  return periods;
}

const weekRanges = (weekly: WeeklyWindow) =>
  WEEK.flatMap((day, row) =>
    rangesOn(weekly, day).map(({ from, to }) => ({
      from: row * MINUTES_PER_DAY + from,
      to: row * MINUTES_PER_DAY + to,
    }))
  );

/** Compare weekly windows while both zones are using the offsets in effect at the same instant. */
export function possibleRoutingConflict(
  a: WeeklyWindow,
  b: WeeklyWindow,
  year = new Date().getUTCFullYear()
): boolean {
  if (a.timeZone === b.timeZone) return windowsOverlap(a, b);

  const rangesA = weekRanges(a);
  const rangesB = weekRanges(b);
  for (const periodA of zoneOffsetPeriods(a.timeZone, year)) {
    for (const periodB of zoneOffsetPeriods(b.timeZone, year)) {
      const from = Math.max(periodA.from, periodB.from);
      const to = Math.min(periodA.to, periodB.to);
      if (from >= to) continue;
      const shift = periodA.offset - periodB.offset;
      const overlaps = rangesA.some((left) =>
        rangesB.some((right) =>
          [-MINUTES_PER_WEEK, 0, MINUTES_PER_WEEK].some((week) => {
            const start = Math.max(left.from, right.from + shift + week);
            const end = Math.min(left.to, right.to + shift + week);
            if (start >= end) return false;
            // Find the first occurrence whose end is after this shared offset period starts.
            const utcBase = EPOCH_MONDAY - periodA.offset;
            const occurrence = Math.floor((from - utcBase - end) / MINUTES_PER_WEEK) + 1;
            return utcBase + start + occurrence * MINUTES_PER_WEEK < to;
          })
        )
      );
      if (overlaps) return true;
    }
  }
  return false;
}

/** The part of a half-hour slot covered by the window, in minutes from the slot start. */
export function slotCoverage(weekly: WeeklyWindow, day: number, slot: number) {
  const slotStart = slot * SLOT_MINUTES;
  return rangesOn(weekly, day)
    .map(({ from, to }) => ({
      from: Math.max(0, from - slotStart),
      to: Math.min(SLOT_MINUTES, to - slotStart),
    }))
    .filter(({ from, to }) => from < to);
}

/** Blocks intersecting a slot, in priority order. */
export function slotBlocks<T extends { weekly?: WeeklyWindow }>(
  blocks: readonly T[],
  day: number,
  slot: number
): T[] {
  return blocks.filter((block) => block.weekly && slotCoverage(block.weekly, day, slot).length > 0);
}

/** Builds the weekly window for a dragged rectangle of rows (WEEK order) and slots. */
export function windowFromSelection(
  rowA: number,
  rowB: number,
  slotA: number,
  slotB: number,
  timeZone: string
): WeeklyWindow {
  const [rowFrom, rowTo] = rowA <= rowB ? [rowA, rowB] : [rowB, rowA];
  const [slotFrom, slotTo] = slotA <= slotB ? [slotA, slotB] : [slotB, slotA];
  return {
    days: WEEK.slice(rowFrom, rowTo + 1),
    start: slotTime(slotFrom),
    // The last slot ends at midnight, which the backend writes as 00:00 (next day).
    end: slotTime(slotTo + 1),
    timeZone,
  };
}

/** Weekday (Sunday = 0) and minute of an instant in a time zone. */
export function zonedPosition(at: number, timeZone: string): { day: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return {
    day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')),
    minute: Number(get('hour')) * 60 + Number(get('minute')),
  };
}
