import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconRefreshCw } from '@/components/ui/icons';
import { getTypeLabel } from '@/features/authFiles/constants';
import { useNow } from '@/hooks/useNow';
import { authFilesApi } from '@/services/api';
import { useQuotaStore } from '@/stores';
import { isDisabledAuthFile } from '@/utils/quota';
import { getQuotaCacheKey, getQuotaDisplayName } from '@/utils/quota/identity';
import { useQuotaBatchLoader } from '../hooks/useQuotaBatchLoader';
import { classifyQuotaFiles, type QuotaFileEntry } from '../logic';
import { maskEmails } from '../maskEmail';
import { QUOTA_ADAPTERS } from '../providers';
import { buildLedgerLimits, formatCountdown, ledgerColumns } from '../quotaLedgerModel';
import { poolSummary } from '../usageModel';
import { ProviderIcon } from './UsageProviderIcon';
import { useProviderColor } from '../hooks/useProviderColor';
import styles from './QuotaCost.module.scss';

type Props = {
  provider: string;
  refresh: number;
  onProviders: (providers: string[]) => void;
  onBusy: (busy: boolean) => void;
};

export function UsageLimits({ provider, refresh, onProviders, onBusy }: Props) {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<QuotaFileEntry[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const { loadQuota } = useQuotaBatchLoader();
  useEffect(() => {
    let active = true;
    const generation = useQuotaStore.getState().cacheGeneration;
    const current = () => active && generation === useQuotaStore.getState().cacheGeneration;
    const load = async () => {
      onBusy(true);
      setStatus('loading');
      try {
        const { files } = await authFilesApi.list();
        if (!current()) return;
        const list = classifyQuotaFiles(files.filter((file) => !isDisabledAuthFile(file)));
        setEntries(list);
        onProviders([...new Set(list.map((e) => e.type))]);
        for (let i = 0; i < list.length && current(); i += 6)
          await loadQuota(list.slice(i, i + 6), refresh > 0);
        if (current()) setStatus('ready');
      } catch {
        if (current()) setStatus('error');
      } finally {
        if (current()) onBusy(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [loadQuota, refresh, onBusy, onProviders]);
  const types = [...new Set(entries.map((e) => e.type))].filter(
    (type) => !provider || type === provider
  );
  return (
    <>
      {status === 'loading' && <div role="status">{t('common.loading')}</div>}
      {status === 'error' && (
        <div className={styles.warning} role="alert">
          {t('notification.refresh_failed')}
        </div>
      )}
      {types.map((type) => (
        <LimitGroup
          key={type}
          type={type}
          entries={entries.filter((e) => e.type === type)}
          ready={status === 'ready'}
        />
      ))}
      {status === 'ready' && types.length === 0 && <div>{t('quota_cost.no_limits')}</div>}
      <Link className={styles.manage} to="/quota">
        {t('nav.quota_management')} ↗
      </Link>
    </>
  );
}

function LimitGroup({
  type,
  entries,
  ready,
}: {
  type: QuotaFileEntry['type'];
  entries: QuotaFileEntry[];
  ready: boolean;
}) {
  const { t } = useTranslation();
  const providerColor = useProviderColor();
  const now = useNow();
  const quota = useQuotaStore(QUOTA_ADAPTERS[type].storeSelector);
  const rows = entries.map(({ file }) => {
    const id = getQuotaCacheKey(file);
    const name = maskEmails(getQuotaDisplayName(file));
    return { name, id, limits: buildLedgerLimits(type, quota[id]) };
  });
  const columns = ledgerColumns(
    rows.map((r) => r.limits),
    Infinity
  );
  const missing = rows.filter((r) => !r.limits.length);
  return (
    <section className={styles.group}>
      <h2>
        <ProviderIcon provider={type} />
        {getTypeLabel(t, type)}
      </h2>
      {columns.map((col) => {
        const items = rows.flatMap((r) => {
          const limit = r.limits.find((l) => l.id === col.id);
          return limit ? [{ ...limit, name: r.name, key: r.id }] : [];
        });
        const { gain, next, remaining } = poolSummary(items, now);
        const label = col.labelKey ? String(t(col.labelKey, col.labelParams ?? {})) : col.label;
        return (
          <div key={col.id} className={styles.limit}>
            <div>
              <strong>{label}</strong>
              <div className={styles.percent}>{t('quota_ledger.left', { value: remaining })}</div>
              {gain > 0 && (
                <small>
                  {t('quota_ledger.next_reset', { gain, when: formatCountdown(next, now) })}
                </small>
              )}
            </div>
            <div className={styles.accounts}>
              {items.map((item) => {
                const reset = item.resetAtMs;
                const color = providerColor(type);
                return (
                  <div
                    key={item.key}
                    className={styles.account}
                    style={{ color }}
                    title={item.name + (reset ? ' · ' + new Date(reset).toLocaleString() : '')}
                  >
                    <div className={styles.fill} style={{ width: item.remaining + '%' }} />
                    <div className={styles.accountLabel}>
                      <span>{item.name}</span>
                      <b>{Math.round(item.remaining)}%</b>
                      {reset && reset > now && (
                        <time dateTime={new Date(reset).toISOString()}>
                          <IconRefreshCw size={12} />
                          {formatCountdown(reset, now)}
                        </time>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {ready && missing.length > 0 && (
        <div className={styles.warning}>
          {t('quota_cost.no_limits')} · {missing.map((r) => r.name).join(', ')}
        </div>
      )}
    </section>
  );
}
