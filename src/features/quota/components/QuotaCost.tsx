import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Select } from '@/components/ui/Select';
import { IconRefreshCw } from '@/components/ui/icons';
import { getTypeLabel } from '@/features/authFiles/constants';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { useQuotaStore } from '@/stores';
import { usageCostApi, type UsageCostReport } from '@/services/api';
import { formatCompactNumber as compact } from '@/utils/format';
import { share, tokenCount, usd } from '../usageModel';
import { UsageChart } from './UsageChart';
import { ProviderIcon } from './UsageProviderIcon';
import { useProviderColor } from '../hooks/useProviderColor';
import { UsageLimits } from './UsageLimits';
import header from './QuotaHeader.module.scss';
import tones from './TokenCostDistribution.module.scss';
import styles from './QuotaCost.module.scss';

type Mode = 'cost' | 'tokens' | 'limits';
type View = 'model' | 'key' | 'hour';

function Switch<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label: (v: T) => string;
}) {
  return (
    <div className={styles.switch}>
      {options.map((v) => (
        <button type="button" key={v} aria-pressed={value === v} onClick={() => onChange(v)}>
          {label(v)}
        </button>
      ))}
    </div>
  );
}

export function QuotaCost() {
  const generation = useQuotaStore((s) => s.cacheGeneration);
  return <Usage key={generation} />;
}

function Usage() {
  const { t } = useTranslation();
  const [days, setDays] = useState(1);
  const [mode, setMode] = useState<Mode>('cost');
  const [view, setView] = useState<View>('model');
  const [provider, setProvider] = useState('');
  const [keyId, setKeyId] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{ query: string; report: UsageCostReport }>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [limitProviders, setLimitProviders] = useState<string[]>([]);
  const limits = mode === 'limits';
  const query = JSON.stringify([days, provider, keyId]);
  const reload = useCallback(() => setRefresh((n) => n + 1), []);
  useHeaderRefresh(reload);
  useEffect(() => {
    if (limits) return;
    let active = true,
      pending = false;
    const load = async () => {
      if (pending) return;
      pending = true;
      setBusy(true);
      setFailed(false);
      try {
        const report = await usageCostApi.get(days, provider, keyId);
        if (active) setResult({ query, report });
      } catch {
        if (active) setFailed(true);
      } finally {
        pending = false;
        if (active) setBusy(false);
      }
    };
    void load();
    const timer = window.setInterval(load, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [query, days, provider, keyId, refresh, limits]);
  const report = result?.query === query ? result.report : undefined;
  const keyName = (id: string, name: string) =>
    name || (id && id !== 'none' ? t('quota_cost.unnamed_key', { id }) : t('quota_cost.no_key'));
  const providers = new Set([
    ...(limits ? limitProviders : (result?.report.provider_options ?? [])),
    provider,
  ]);
  const keys = { ...result?.report.key_options };
  if (keyId && !(keyId in keys)) keys[keyId] = '';
  return (
    <section className={styles.panel}>
      <header className={header.header}>
        <div className={header.copy}>
          <h1 className={header.title}>{t('nav.pricing')}</h1>
          <div className={header.meta + ' ' + styles.filters}>
            {!limits && (
              <>
                <Select
                  size="sm"
                  fullWidth={false}
                  dropdownMinWidth={232}
                  ariaLabel={t('quota_cost.api_key')}
                  value={keyId}
                  options={[
                    { value: '', label: t('quota_cost.all_keys') },
                    ...Object.entries(keys)
                      .sort(([a], [b]) => a.localeCompare(b))
                      .map(([id, name]) => ({ value: id, label: keyName(id, name) })),
                  ]}
                  onChange={setKeyId}
                />
                <span>·</span>
              </>
            )}
            <Select
              size="sm"
              fullWidth={false}
              dropdownMinWidth={180}
              ariaLabel={t('quota_cost.all_providers')}
              value={provider}
              options={[
                { value: '', label: t('quota_cost.all_providers') },
                ...Array.from(providers)
                  .filter(Boolean)
                  .map((p) => ({ value: p, label: getTypeLabel(t, p) })),
              ]}
              onChange={setProvider}
            />
          </div>
        </div>
        <div className={styles.actions}>
          {!limits && (
            <Switch
              options={[1, 7, 30, 90]}
              value={days}
              onChange={setDays}
              label={(n) =>
                n === 1 ? t('quota_cost.range_24h') : t('quota_cost.range_days', { count: n })
              }
            />
          )}
          <Switch<Mode>
            options={['cost', 'tokens', 'limits']}
            value={mode}
            onChange={setMode}
            label={(v) => t('quota_cost.' + v)}
          />
          <button
            className={header.primaryAction}
            aria-label={t('common.refresh')}
            title={t('common.refresh')}
            onClick={reload}
            disabled={busy}
          >
            <IconRefreshCw size={15} className={busy ? header.spinning : undefined} />
            {t('common.refresh')}
          </button>
        </div>
      </header>
      <div className={styles.content}>
        {limits ? (
          <UsageLimits
            provider={provider}
            refresh={refresh}
            onProviders={setLimitProviders}
            onBusy={setBusy}
          />
        ) : (
          <>
            {failed && (
              <p role="alert" className={styles.warning}>
                {t('notification.refresh_failed')}
              </p>
            )}
            {!report ? (
              !failed && <p role="status">{t('common.loading')}</p>
            ) : report.requests === 0 ? (
              <p role="status">{t('quota_cost.empty')}</p>
            ) : (
              <Report
                report={report}
                tokens={mode === 'tokens'}
                view={view}
                setView={setView}
                days={days}
                keyName={keyName}
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Report({
  report,
  tokens,
  view,
  setView,
  days,
  keyName,
}: {
  report: UsageCostReport;
  tokens: boolean;
  view: View;
  setView: (v: View) => void;
  days: number;
  keyName: (id: string, name: string) => string;
}) {
  const { t, i18n } = useTranslation();
  const providerColor = useProviderColor();
  const { tokens: counts, costs } = report;
  const total = tokenCount(counts);
  const primary = tokens ? total : costs.total;
  const fmt = tokens ? compact : usd;
  const metric = (row: { costs: { total: number }; tokens: typeof counts }) =>
    tokens ? tokenCount(row.tokens) : row.costs.total;
  const types = [
    [t('quota_tokens.input'), tokens ? counts.input : costs.input, tones.toneInput],
    [
      t('quota_tokens.cache_read'),
      tokens ? counts.cache_read : costs.cache_read,
      tones.toneCacheRead,
    ],
    [
      t('quota_tokens.cache_write'),
      tokens ? counts.cache_write : costs.cache_write,
      tones.toneCacheWrite,
    ],
    ...(tokens
      ? [[t('quota_tokens.thinking'), counts.reasoning, tones.toneThinking] as const]
      : []),
    [
      t(tokens ? 'quota_cost.other_output' : 'quota_tokens.output'),
      tokens ? counts.output : costs.output,
      tones.toneOutput,
    ],
  ] as const;
  const rows =
    view === 'hour'
      ? [...report.hourly].reverse().map((r) => ({
          id: String(r.hour),
          name: new Date(r.hour).toLocaleString(i18n.language, {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          }),
          provider: '',
          cost: r.total,
          count: Object.values(r.tokens_by_provider ?? {}).reduce((a, b) => a + b, 0),
          priced: true,
        }))
      : (view === 'model' ? report.models : (report.api_keys ?? []))
          .map((r) => ({
            id: 'model' in r ? r.provider + '/' + r.model : r.fingerprint,
            name: 'model' in r ? r.model : keyName(r.fingerprint, r.name),
            provider: 'model' in r ? r.provider : '',
            cost: r.costs.total,
            count: tokenCount(r.tokens),
            priced: !('priced' in r) || r.priced,
          }))
          .sort((a, b) => (tokens ? b.count - a.count : b.cost - a.cost));
  return (
    <>
      <div className={styles.top}>
        <section>
          <div className={styles.big}>{fmt(primary)}</div>
          <div className={styles.sub}>
            {t('quota_cost.requests', { count: report.requests })}
            {!tokens && ' · ' + t('quota_cost.estimate')}
          </div>
          {[...report.providers]
            .sort((a, b) => metric(b) - metric(a))
            .map((p) => (
              <div className={styles.provider} key={p.provider}>
                <div className={styles.line}>
                  <i style={{ background: providerColor(p.provider) }} />
                  <ProviderIcon provider={p.provider} />
                  <strong>{getTypeLabel(t, p.provider)}</strong>
                  <small>{t('quota_cost.requests', { count: p.requests })}</small>
                  <b>{fmt(metric(p))}</b>
                </div>
                <div className={styles.sub}>
                  {share(metric(p), primary)} ·{' '}
                  {tokens
                    ? usd(p.costs.total)
                    : compact(tokenCount(p.tokens)) + ' ' + t('quota_cost.tokens')}
                </div>
              </div>
            ))}
        </section>
        <UsageChart report={report} days={days} tokens={tokens} />
      </div>
      <section>
        <h2>{t('quota_cost.totals')}</h2>
        <dl className={styles.totals}>
          {[
            [t('quota_cost.processed'), compact(total)],
            [t('quota_cost.cached_input'), compact(counts.cache_read)],
            [t('quota_cost.uncached_input'), compact(counts.input)],
            [t('quota_tokens.output'), compact(counts.output + counts.reasoning)],
            [t('quota_cost.cache_savings'), usd(report.cache_savings)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className={styles.types}>
        <h2>{t(tokens ? 'quota_cost.tokens_by_type' : 'quota_cost.cost_by_type')}</h2>
        <div className={styles.bar}>
          {types.map(([name, value, tone]) =>
            value > 0 ? (
              <span key={name} className={tone} style={{ flex: value }} />
            ) : (
              <span hidden key={name} />
            )
          )}
        </div>
        <div className={styles.legend}>
          {types.map(([name, value, tone]) => (
            <span key={name}>
              <i className={tone} />
              {name} <b>{fmt(value)}</b>
            </span>
          ))}
        </div>
      </section>
      <section>
        <div className={styles.breakdown}>
          <h2>{t('quota_cost.breakdown')}</h2>
          <Switch<View>
            options={['model', 'key', 'hour']}
            value={view}
            onChange={setView}
            label={(v) => t('quota_cost.by_' + v)}
          />
        </div>
        <div className={styles.scroll}>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>{t('quota_cost.by_' + view)}</th>
                <th>{t('quota_cost.cost')}</th>
                <th>{t('quota_cost.share')}</th>
                <th>{t('quota_cost.tokens')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const n = tokens ? r.count : r.cost;
                return (
                  <tr key={r.id}>
                    <td>{i + 1}</td>
                    <td>
                      <div className={styles.name}>
                        {r.provider && <ProviderIcon provider={r.provider} />}
                        {r.name}
                      </div>
                      {primary > 0 && (
                        <div
                          className={styles.meter}
                          style={{
                            width: (100 * n) / primary + '%',
                            background: r.provider
                              ? providerColor(r.provider)
                              : 'var(--text-primary)',
                          }}
                        />
                      )}
                    </td>
                    <td>{r.priced ? usd(r.cost) : t('quota_cost.unpriced')}</td>
                    <td>{r.priced || tokens ? share(n, primary) : '—'}</td>
                    <td title={r.count.toLocaleString()}>{compact(r.count)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {report.unpriced_tokens > 0 && (
          <p className={styles.sub}>{t('quota_cost.unpriced_note')}</p>
        )}
      </section>
    </>
  );
}
