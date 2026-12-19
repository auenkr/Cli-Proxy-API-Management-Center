import type { UsageCostReport, UsageCostTokens } from '@/services/api/usageCost';
import type { LedgerLimit } from './quotaLedgerModel';

export const tokenCount = (tokens: UsageCostTokens) =>
  tokens.input + tokens.cache_read + tokens.cache_write + tokens.output + tokens.reasoning;

export const usd = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : '$' + n.toFixed(2));
export const share = (n: number, total: number) =>
  total > 0 ? ((100 * n) / total).toFixed(1) + '%' : '—';
export function usageSeries(
  report: Pick<UsageCostReport, 'until' | 'hourly'> & { providers: { provider: string }[] },
  days: number,
  tokens: boolean
) {
  const hour = 3600000;
  const end = Math.floor(report.until / hour) * hour;
  const start = end - (days * 24 - 1) * hour;
  const daily = days > 7;
  const times: number[] = [];
  const slots = new Map<number, number>();
  // Group by local date, including partial days and DST changes.
  for (let h = start; h <= end; h += hour) {
    const date = new Date(h);
    const stamp = daily ? date.setHours(0, 0, 0, 0) : h;
    if (times[times.length - 1] !== stamp) times.push(stamp);
    slots.set(h, times.length - 1);
  }
  const lines = report.providers.map(({ provider }) => {
    const values = times.map(() => 0);
    for (const point of report.hourly) {
      const slot = slots.get(point.hour);
      if (slot !== undefined)
        values[slot] += (tokens ? point.tokens_by_provider : point.by_provider)?.[provider] ?? 0;
    }
    return { provider, values };
  });
  const peak = Math.max(tokens ? 4 : 0.04, ...lines.flatMap((l) => l.values));
  const unit = 10 ** Math.floor(Math.log10(peak / 4));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * unit * 4 >= peak) ?? 10;
  return { times, lines, max: step * unit * 4, daily };
}

export function poolSummary(limits: LedgerLimit[], now: number) {
  const remaining = limits.reduce((sum, l) => sum + l.remaining, 0) / limits.length;
  const next = Math.min(
    ...limits
      .filter((l) => l.remaining < 100 && l.resetAtMs && l.resetAtMs > now)
      .map((l) => l.resetAtMs!)
  );
  const gain =
    limits.reduce((sum, l) => sum + (l.resetAtMs === next ? 100 - l.remaining : 0), 0) /
    limits.length;
  return { remaining: Math.round(remaining), next, gain: Math.round(gain) };
}
