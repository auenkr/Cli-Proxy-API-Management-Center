import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { UsageCostReport } from '@/services/api/usageCost';
import { getTypeLabel } from '@/features/authFiles/constants';
import { formatCompactNumber } from '@/utils/format';
import { usageSeries, usd } from '../usageModel';
import { useProviderColor } from '../hooks/useProviderColor';
import styles from './QuotaCost.module.scss';

function curve(values: number[], max: number) {
  const dx = 1000 / (values.length - 1);
  const ys = values.map((v) => 250 * (1 - v / max));
  // Horizontal tangents at extrema keep usage non-negative between samples.
  const slopes = ys.map((y, i) => {
    const a = y - ys[i - 1],
      b = ys[i + 1] - y;
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });
  return ys
    .map((y, i) =>
      i === 0
        ? `M0 ${y}`
        : `C${(i - 2 / 3) * dx} ${ys[i - 1] + slopes[i - 1] / 3} ${(i - 1 / 3) * dx} ${y - slopes[i] / 3} ${i * dx} ${y}`
    )
    .join(' ');
}

export function UsageChart({
  report,
  days,
  tokens,
}: {
  report: UsageCostReport;
  days: number;
  tokens: boolean;
}) {
  const { t, i18n } = useTranslation();
  const providerColor = useProviderColor();
  const { times, lines, max, daily } = useMemo(
    () => usageSeries(report, days, tokens),
    [report, days, tokens]
  );
  const [hover, setHover] = useState<number | null>(null);
  const last = times.length - 1;
  const index = hover === null ? null : Math.min(last, hover);
  const fmt = tokens ? formatCompactNumber : usd;
  const title = t(`quota_cost.${daily ? 'daily' : 'hourly'}_${tokens ? 'tokens' : 'cost'}`);
  const label = (stamp: number, detail = false) =>
    new Date(stamp).toLocaleString(i18n.language, {
      ...((daily || days > 1 || detail) && { month: 'short', day: 'numeric' }),
      ...(!daily && { hour: 'numeric', minute: '2-digit' }),
    });
  return (
    <section className={styles.chart}>
      <h2>{title}</h2>
      <div
        className={styles.plot}
        role="slider"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index ?? last}
        aria-valuetext={
          label(times[index ?? last], true) +
          ' ' +
          lines
            .map((l) => getTypeLabel(t, l.provider) + ' ' + fmt(l.values[index ?? last]))
            .join(', ')
        }
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            setHover(
              Math.min(last, Math.max(0, (index ?? last) + (e.key === 'ArrowLeft' ? -1 : 1)))
            );
          }
        }}
        onFocus={() => setHover(last)}
        onBlur={() => setHover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.max(0, Math.round(((e.clientX - r.left) / r.width) * last)));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {[0, 1, 2, 3, 4].map((n) => (
          <div key={n} className={styles.grid} style={{ bottom: n * 25 + '%' }}>
            <span>{n ? fmt((max * n) / 4) : 0}</span>
          </div>
        ))}
        <svg viewBox="0 0 1000 250" preserveAspectRatio="none" aria-hidden="true">
          {lines.map(({ provider, values }) => {
            const path = curve(values, max);
            return (
              <g key={provider} color={providerColor(provider)}>
                <path d={path + ' L1000 250 H0 Z'} fill="currentColor" opacity=".11" />
                <path
                  d={path}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </svg>
        {index !== null && (
          <div className={styles.cursor} style={{ left: (100 * index) / last + '%' }}>
            <div className={styles.tip} style={index > last / 2 ? { right: 8 } : { left: 8 }}>
              {label(times[index], true)}
              {lines.map((l) => (
                <div key={l.provider}>
                  <i style={{ background: providerColor(l.provider) }} />
                  {getTypeLabel(t, l.provider)} <b>{fmt(l.values[index])}</b>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className={styles.axis}>
        {[0, Math.floor(last / 2), last].map((i) => (
          <span key={i}>{label(times[i])}</span>
        ))}
      </div>
    </section>
  );
}
