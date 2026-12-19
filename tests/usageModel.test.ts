import { expect, test } from 'bun:test';
import { poolSummary, share, tokenCount, usageSeries } from '@/features/quota/usageModel';
import { buildLedgerLimits } from '@/features/quota/quotaLedgerModel';

const hour = 3600000;
const until = Date.UTC(2026, 11, 1, 12);
const point = (offset: number) => ({
  hour: until - offset * hour,
  total: 1.5,
  by_provider: { claude: 1.5 },
  tokens_by_provider: { claude: 300, codex: 500 },
});
const report = {
  until: until + 123,
  providers: [{ provider: 'claude' }, { provider: 'codex' }],
  hourly: [point(24), point(23), point(0)],
};
test('usage series includes exactly 24 hours and zero fills missing samples', () => {
  const cost = usageSeries(report, 1, false);
  expect(cost.times).toHaveLength(24);
  expect(cost.times[0]).toBe(until - 23 * hour);
  expect(cost.lines[0].values[0]).toBe(1.5);
  expect(cost.lines[0].values[1]).toBe(0);
  expect(cost.lines[0].values[23]).toBe(1.5);
  expect(cost.lines[1].values[23]).toBe(0);
  expect(usageSeries(report, 1, true).lines[1].values[23]).toBe(500);
});
test('daily provider totals include every hourly sample and unpriced tokens', () => {
  const series = usageSeries(report, 90, true);
  expect(series.daily).toBe(true);
  expect(series.lines.map((l) => l.values.reduce((a, b) => a + b, 0))).toEqual([900, 1500]);
  expect(tokenCount({ input: 12, output: 3, reasoning: 2, cache_read: 70, cache_write: 8 })).toBe(
    95
  );
  expect(share(0, 0)).toBe('—');
});
test('limit pool shows simultaneous reset gains and ignores elapsed resets', () => {
  const limits = [
    { remaining: 80, resetAtMs: 30 },
    { remaining: 70, resetAtMs: 30 },
    { remaining: 90, resetAtMs: 10 },
    { remaining: 100, resetAtMs: 20 },
  ].map((l, i) => ({ ...l, id: String(i), label: 'weekly' }));
  expect(poolSummary(limits, 15)).toEqual({ remaining: 85, next: 30, gain: 13 });
});
test('Copilot and Google Ultra report remaining quota without double inversion', () => {
  const copilot = { status: 'success', data: { percentRemaining: 35 } };
  const ultra = {
    status: 'success',
    groups: [{ id: 'g', buckets: [{ id: 'month', remainingFraction: 0.7, resetAtMs: 42 }] }],
  };
  expect(buildLedgerLimits('copilot', copilot)[0].remaining).toBe(35);
  expect(buildLedgerLimits('google-ultra', ultra)[0]).toMatchObject({
    remaining: 70,
    resetAtMs: 42,
  });
});
